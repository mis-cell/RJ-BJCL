import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { 
  X, 
  Scale, 
  CheckCircle2, 
  AlertTriangle, 
  TrendingDown, 
  TrendingUp, 
  Calculator, 
  Save, 
  Printer, 
  ShieldCheck,
  Lock,
  Unlock,
  Layers,
  FileSpreadsheet,
  Check,
  Calendar,
  DollarSign,
  ArrowRight,
  Info,
  RefreshCw
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { dbModule } from '../services/dbModule';
import { arePoNumbersExactMatch, buildExactPoQueryVariants } from '../lib/contractRelationshipEngine';
import { calculateWeightTolerance, WeightToleranceResult } from '../lib/weightTolerance';
import { 
  TolerancePolicyItem,
  DEFAULT_TOLERANCE_POLICY,
  getTolerancePoliciesSync,
  fetchTolerancePolicies
} from '../services/tolerancePolicyService';

type TolerancePolicy = TolerancePolicyItem;
import { cn } from '../lib/utils';
import { logChange } from '../services/auditLogService';
import {
  isManualLockedDeduction,
  saveDeductionRowRealtime
} from '../services/excessShortAutoSyncService';
import { extractFinalArrivalMrNo, extractInspectionMrNo, getCanonicalMrCompareKey } from '../lib/mrNumberUtils';

interface ExcessShortSettlementModalProps {
  po: any;
  onClose: () => void;
  onSaveSuccess?: () => void;
  allFinalArrivals?: any[];
  allTempArrivals?: any[];
  allScpDetails?: any[];
  allInspections?: any[];
  sattaCalculatedRates?: any[];
  sattaBaseRates?: any[];
}

import { normalizeToYMD, formatDisplayDate } from './excess-short/excessShortUtils';

const EMPTY_ARRAY: any[] = [];

export const ExcessShortSettlementModal: React.FC<ExcessShortSettlementModalProps> = ({
  po,
  onClose,
  onSaveSuccess,
  allFinalArrivals = EMPTY_ARRAY,
  allTempArrivals = EMPTY_ARRAY,
  allScpDetails = EMPTY_ARRAY,
  allInspections = EMPTY_ARRAY,
  sattaCalculatedRates = EMPTY_ARRAY,
  sattaBaseRates = EMPTY_ARRAY
}) => {
  if (!po) return null;

  const poNo = String(po.po_no || po.contract_po_no || '').trim();
  const saudaNo = String(po.sauda_no || po.sauda_ref || po.po_no || '').trim();
  const supplierName = String(po.supplier || po.supplier_name || po.supp_name || 'SOHANLALL CHANDANMULL AND CO.').trim();
  const brokerName = String(po.broker || po.broker_name || 'SOHANLALL CHANDANMULL & CO.').trim();
  const unit = String(po.purchase_unit_name || po.unit_type || po.unit || 'BALES').toUpperCase();
  
  // 1. Sauda / Deal Quantity from PostgreSQL Sauda Check Point / Purchase Master: Total Contract (M.Ton)
  const [livePoContractMt, setLivePoContractMt] = useState<number | null>(null);
  const [contractMtOverride, setContractMtOverride] = useState<number | null>(null);

  const basePoContractMt =
    livePoContractMt !== null && livePoContractMt > 0
      ? livePoContractMt
      : Math.max(
          0,
          parseFloat(
            po.total_contract_mt ||
              po.total_wt_in_ton ||
              po.contract_weight_mt ||
              po.weight_mt ||
              po.contract_mt ||
              (po.weight_qtl ? po.weight_qtl / 10 : 0) ||
              0
          )
        );
  const contractMt = contractMtOverride !== null ? contractMtOverride : basePoContractMt;
  const saudaQtyQtl = contractMt * 10;
  const contractRate = Math.max(0, parseFloat(po.rate || po.purchase_rate || po.rate_per_qtl || po.base_rate || 0));

  const cleanPoVal = (s: any) => String(s || '').trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const cleanKey = cleanPoVal(poNo);
  const cleanSaudaKey = cleanPoVal(saudaNo);

  // State variables for fetched data (only populated if parent props are empty)
  const [liveBaseRates, setLiveBaseRates] = useState<any[]>(EMPTY_ARRAY);
  const [liveInspections, setLiveInspections] = useState<any[]>(EMPTY_ARRAY);
  const [liveInspectionDetails, setLiveInspectionDetails] = useState<any[]>(EMPTY_ARRAY);
  const [liveFinalArrivals, setLiveFinalArrivals] = useState<any[]>(EMPTY_ARRAY);
  
  // Sauda Date state (Defaults to PO date or today)
  const [saudaDate, setSaudaDate] = useState<string>(() => {
    return normalizeToYMD(po.sauda_date || po.s_date || po.po_date || po.contract_date || po.voucher_date || po.date || new Date().toISOString());
  });

  // Existing Sauda Total Amount
  const [existingSaudaAmount, setExistingSaudaAmount] = useState<number>(() => {
    if (po.total_amount || po.contract_amount || po.sauda_amount) {
      return parseFloat(po.total_amount || po.contract_amount || po.sauda_amount || 0);
    }
    return Math.round(contractMt * 10 * (contractRate > 0 ? contractRate : 12000) * 100) / 100;
  });

  // Existing record detection & state (Authoritative PostgreSQL sauda_check_point_deductions only)
  const [existingRecordId, setExistingRecordId] = useState<string | null>(null);
  const [isSettled, setIsSettled] = useState<boolean>(false);
  const [isAutoSaved, setIsAutoSaved] = useState<boolean>(false);
  const [isAutoSaving, setIsAutoSaving] = useState<boolean>(false);
  const [dataLoaded, setDataLoaded] = useState<boolean>(false);
  const [settledAt, setSettledAt] = useState<string | null>(null);
  const [settledBy, setSettledBy] = useState<string | null>('Operator');
  const [approvalLevel, setApprovalLevel] = useState<string>('ADMIN');
  const lastAutoSavedFingerprintRef = useRef<string>('');
  const hasAutoSyncedRef = useRef<boolean>(false);

  // Applicable Rate Selection Mode
  type RateMode = 'rate_difference' | 'last_mr_satta' | 'sauda_satta' | 'custom';
  const [selectedRateMode, setSelectedRateMode] = useState<RateMode>('rate_difference');
  const [customRateInput, setCustomRateInput] = useState<number>(0);

  const [remarks, setRemarks] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [activePolicy, setActivePolicy] = useState<TolerancePolicy>(() => {
    try {
      const list = getTolerancePoliciesSync();
      return (list && list.find((p: any) => p.is_active)) || (list && list[0]) || DEFAULT_TOLERANCE_POLICY;
    } catch {
      return DEFAULT_TOLERANCE_POLICY;
    }
  });

  // Fetch live active policy from Tolerance Policy Master
  useEffect(() => {
    let cancelled = false;
    fetchTolerancePolicies().then(list => {
      if (!cancelled && Array.isArray(list) && list.length > 0) {
        const found = list.find((p: any) => p.is_active) || list[0];
        if (found) setActivePolicy(found);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Close modal safely on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Load lightweight targeted records for this PO/Sauda without full-table dumps
  useEffect(() => {
    let cancelled = false;
    setDataLoaded(false);
    lastAutoSavedFingerprintRef.current = '';
    const fetchData = async () => {
      try {
        const clean = (s: any) => String(s || '').trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const targetPo = clean(poNo);
        const targetSauda = clean(saudaNo);

        const isAutoGeneratedRemark = (rem: any): boolean => {
          const s = String(rem || '').trim();
          if (!s) return true;
          return (
            s.includes('Beyond Tol.') ||
            s.includes('Penalty:') ||
            s.includes('TOLERABLE') ||
            s.includes('Within 3% Exemption') ||
            s.includes('Applicable for Sauda') ||
            s.startsWith('Short Weight Deduction') ||
            s.startsWith('Excess Addition') ||
            s.startsWith('Excess Weight Deduction') ||
            s.startsWith('Final MR Rate') ||
            s.startsWith('Exact Weight')
          );
        };

        // Clear any legacy localStorage cache keys so deleted PostgreSQL rows never resurrect from browser cache
        try {
          localStorage.removeItem(`sauda_settled_${targetPo}`);
          localStorage.removeItem(`sauda_settlement_${targetPo}`);
          if (targetSauda) {
            localStorage.removeItem(`sauda_settled_${targetSauda}`);
            localStorage.removeItem(`sauda_settlement_${targetSauda}`);
          }
        } catch (_e) {}

        if (!supabase) return;

        // Fetch authoritative PO / Sauda contract quantity & existing deduction record directly from PostgreSQL (exact PO match only)
        const exactPoVariants = Array.from(new Set([
          ...(poNo ? buildExactPoQueryVariants(poNo) : []),
          ...(saudaNo ? buildExactPoQueryVariants(saudaNo) : []),
        ]));

        const scpQuery = exactPoVariants.length > 0
          ? supabase
              .from('sauda_check_point')
              .select('po_no, sauda_no, total_contract_mt, contract_weight_mt, po_date, s_date, contract_date, date')
              .in('po_no', exactPoVariants)
              .limit(10)
          : Promise.resolve({ data: [] as any[] });

        const pmQuery = exactPoVariants.length > 0
          ? supabase
              .from('purchase_master')
              .select('po_no, sauda_no, total_contract_mt, contract_weight_mt, po_date, s_date, contract_date, date')
              .in('po_no', exactPoVariants)
              .limit(10)
          : Promise.resolve({ data: [] as any[] });

        const saudaQuery = exactPoVariants.length > 0
          ? supabase
              .from('sauda_master')
              .select('sauda_no, sauda_date, date, total_amount, total_wt_in_ton')
              .in('sauda_no', exactPoVariants)
              .limit(5)
          : Promise.resolve({ data: [] as any[] });

        const deductionQuery = exactPoVariants.length > 0
          ? supabase
              .from('sauda_check_point_deductions')
              .select('*')
              .in('po_no', exactPoVariants)
              .limit(10)
          : Promise.resolve({ data: [] as any[] });

        const [scpRes, pmRes, sMasterRes, deductionRes] = await Promise.all([
          scpQuery.then(r => r.data || [], () => []),
          pmQuery.then(r => r.data || [], () => []),
          saudaQuery.then(r => r.data || [], () => []),
          deductionQuery.then(r => r.data || [], () => [])
        ]);

        if (cancelled) return;

        // Exact PO match only — NEVER fall back to rows[0]
        const findBestPoMatch = (rows: any[]) =>
          (rows || []).find((item: any) => {
            return (
              (poNo && (arePoNumbersExactMatch(item.po_no, poNo) || arePoNumbersExactMatch(item.sauda_no, poNo))) ||
              (saudaNo && (arePoNumbersExactMatch(item.po_no, saudaNo) || arePoNumbersExactMatch(item.sauda_no, saudaNo)))
            );
          }) || null;

        const liveScp = findBestPoMatch(scpRes as any[]);
        const livePm = findBestPoMatch(pmRes as any[]);
        const sMaster = Array.isArray(sMasterRes)
          ? sMasterRes.find((s: any) => (saudaNo && arePoNumbersExactMatch(s.sauda_no, saudaNo)) || (poNo && arePoNumbersExactMatch(s.sauda_no, poNo))) || null
          : sMasterRes;

        const resolvedPoContractMt =
          Number(liveScp?.total_contract_mt || 0) > 0
            ? Number(liveScp.total_contract_mt)
            : Number(livePm?.total_contract_mt || 0) > 0
              ? Number(livePm.total_contract_mt)
              : Number(sMaster?.total_wt_in_ton || 0) > 0
                ? Number(sMaster.total_wt_in_ton)
                : 0;

        if (resolvedPoContractMt > 0) {
          setLivePoContractMt(resolvedPoContractMt);
        }

        if (sMaster?.sauda_date || sMaster?.date) {
          setSaudaDate(normalizeToYMD(sMaster.sauda_date || sMaster.date));
          if (sMaster.total_amount) {
            setExistingSaudaAmount(parseFloat(sMaster.total_amount));
          }
        }

        const matchedDeduction = Array.isArray(deductionRes) && deductionRes.length > 0
          ? deductionRes.find((item: any) => {
              const itemPoClean = clean(item.po_no);
              const itemSaudaClean = clean(item.sauda_no || item.po_contract);
              return (itemPoClean && itemPoClean === targetPo) ||
                     (targetSauda && itemPoClean === targetSauda) ||
                     (targetSauda && itemSaudaClean === targetSauda) ||
                     (item.po_no && String(item.po_no).trim().toUpperCase() === String(poNo).trim().toUpperCase()) ||
                     (item.sauda_no && targetSauda && String(item.sauda_no).trim().toUpperCase() === String(saudaNo).trim().toUpperCase());
            })
          : null;

        if (matchedDeduction) {
          setExistingRecordId(matchedDeduction.id);
          // Only fall back to matchedDeduction.contract_weight_mt if the PO itself has no total_contract_mt
          const poHasContractMt =
            resolvedPoContractMt > 0 ||
            Number(po.total_contract_mt || 0) > 0 ||
            Number(po.total_wt_in_ton || 0) > 0;
          if (!poHasContractMt && matchedDeduction.contract_weight_mt && Number(matchedDeduction.contract_weight_mt) > 0) {
            setContractMtOverride(Number(matchedDeduction.contract_weight_mt));
          } else {
            setContractMtOverride(null);
          }
          if (matchedDeduction.remarks && !isAutoGeneratedRemark(matchedDeduction.remarks)) {
            setRemarks(matchedDeduction.remarks);
          } else {
            setRemarks('');
          }
          if (matchedDeduction.rate_basis === 'custom' && matchedDeduction.applicable_rate != null) {
            setCustomRateInput(Number(matchedDeduction.applicable_rate));
          } else {
            setCustomRateInput(0);
          }
          if (matchedDeduction.rate_basis) {
            setSelectedRateMode(matchedDeduction.rate_basis as RateMode);
          }
          const manuallyLocked = isManualLockedDeduction(matchedDeduction);
          setIsSettled(manuallyLocked);
          setIsAutoSaved(true);
          setSettledAt(matchedDeduction.settled_at || matchedDeduction.updated_at || matchedDeduction.created_at);
          setSettledBy(matchedDeduction.approved_by || matchedDeduction.settled_by || 'System Auto-Sync');
          if (matchedDeduction.approval_level) setApprovalLevel(matchedDeduction.approval_level);

          // Record existing DB fingerprint so identical values don't trigger a redundant write immediately on open
          lastAutoSavedFingerprintRef.current = JSON.stringify([
            String(matchedDeduction.po_no || poNo).trim(),
            Number(Number(matchedDeduction.contract_weight_mt || 0).toFixed(3)),
            Number(Number(matchedDeduction.total_received_mt || 0).toFixed(3)),
            String(matchedDeduction.variation_type || ''),
            Number(Number(matchedDeduction.deduction_qty_mt || 0).toFixed(3)),
            Number(Number(matchedDeduction.deduction_qty_qtl || 0).toFixed(2)),
            Number(matchedDeduction.sauda_rate || 0),
            Number(matchedDeduction.satta_rate || 0),
            Number(matchedDeduction.rate_difference || 0),
            Number(matchedDeduction.applicable_rate || 0),
            Number(matchedDeduction.deduction_amount || 0),
            String(matchedDeduction.rate_basis || 'rate_difference'),
            String(matchedDeduction.arrival_numbers || ''),
            normalizeToYMD(matchedDeduction.last_arrival_date || ''),
            String(matchedDeduction.remarks || ''),
            String(matchedDeduction.approval_level || 'ADMIN'),
            manuallyLocked
          ]);
        } else {
          setExistingRecordId(null);
          setIsSettled(false);
          setIsAutoSaved(false);
          setSettledAt(null);
        }

        // 3. Only fetch base rates / inspections / final arrivals if parent didn't pass them (NEVER Temporary Arrival)
        const needBaseRates = !sattaBaseRates || sattaBaseRates.length === 0;
        const needInspections = !allInspections || allInspections.length === 0;
        const needFinalArrivals = !allFinalArrivals || allFinalArrivals.length === 0;

        let activeInsps = allInspections;
        let activeFinal = allFinalArrivals;

        if (needBaseRates || needInspections || needFinalArrivals) {
          const [sBases, matInspRes, inspMasterRes, fArrivals] = await Promise.all([
            needBaseRates
              ? supabase.from('satta_base_rates').select('*').order('start_date', { ascending: false }).order('created_at', { ascending: false }).then(r => r.data || [], () => [])
              : Promise.resolve(EMPTY_ARRAY),
            needInspections && exactPoVariants.length > 0
              ? supabase.from('material_inspection').select('*').in('po_no', exactPoVariants).then(r => r.data || [], () => [])
              : Promise.resolve(EMPTY_ARRAY),
            needInspections && exactPoVariants.length > 0
              ? supabase.from('mill_inspection_master').select('*').in('po_no', exactPoVariants).then(r => r.data || [], () => [])
              : Promise.resolve(EMPTY_ARRAY),
            needFinalArrivals && exactPoVariants.length > 0
              ? supabase.from('final_arrival').select('*').in('po_no', exactPoVariants).then(r => r.data || [], () => [])
              : Promise.resolve(EMPTY_ARRAY),
          ]);

          if (cancelled) return;
          if (needBaseRates && sBases.length > 0) setLiveBaseRates(sBases);
          if (needFinalArrivals && fArrivals.length > 0) {
            activeFinal = fArrivals;
            setLiveFinalArrivals(fArrivals);
          }

          // Also fetch Mill Inspection rows linked via Final Arrival M.R. No. -> material_inspection.mr_no
          // in case material_inspection.po_no was saved as NULL/blank (e.g. historical rows backfilled in Mill Inspection UI).
          if (needInspections) {
            const combined = [...matInspRes, ...inspMasterRes];
            const existingMrKeys = new Set<string>(
              combined
                .map((i: any) => {
                  const mr = extractInspectionMrNo(i);
                  return mr ? (getCanonicalMrCompareKey(mr) || mr) : '';
                })
                .filter(Boolean)
            );
            const missingFaMrs = Array.from(
              new Set(
                (activeFinal || [])
                  .filter((fa: any) =>
                    (poNo && arePoNumbersExactMatch(fa?.po_no, poNo)) ||
                    (saudaNo && arePoNumbersExactMatch(fa?.po_no, saudaNo))
                  )
                  .map((fa: any) => extractFinalArrivalMrNo(fa))
                  .filter((mr: string) => {
                    if (!mr) return false;
                    const key = getCanonicalMrCompareKey(mr) || mr;
                    return !existingMrKeys.has(key);
                  })
                  .flatMap((mr: string) => {
                    const digitsMatch = mr.match(/(\d+)$/);
                    const num = digitsMatch ? parseInt(digitsMatch[1], 10) : 0;
                    return num > 0
                      ? [mr, `MR${num}`, `MR${String(num).padStart(4, '0')}`, `MR${String(num).padStart(5, '0')}`]
                      : [mr];
                  })
              )
            );
            if (missingFaMrs.length > 0) {
              const [extraMat, extraMill] = await Promise.all([
                supabase.from('material_inspection').select('*').in('mr_no', missingFaMrs).then(r => r.data || [], () => []),
                supabase.from('mill_inspection_master').select('*').in('mr_no', missingFaMrs).then(r => r.data || [], () => []),
              ]);
              if (!cancelled) {
                const isBlankPo = (v: any) => {
                  const s = String(v || '').trim().toUpperCase();
                  return !s || s === 'NO' || s === 'N/A' || s === 'NONE' || s === 'NULL';
                };
                [...extraMat, ...extraMill].forEach((row: any) => {
                  // Only include when po_no is blank OR exact match (never override a conflicting non-blank PO)
                  if (
                    (isBlankPo(row?.po_no) && isBlankPo(row?.mill_po_no)) ||
                    (poNo && arePoNumbersExactMatch(row?.po_no || row?.mill_po_no, poNo))
                  ) {
                    combined.push({ ...row, po_no: isBlankPo(row?.po_no) ? poNo : row.po_no });
                  }
                });
              }
            }
            activeInsps = combined;
            if (combined.length > 0) setLiveInspections(combined);
          }
        }

        // 4. Identify matched MR numbers for this PO first (strictly Mill Inspection & Final Arrival M.R. No.), then fetch ONLY their inspection details
        const matchedMrSet = new Set<string>();
        const isBlankPoVal = (v: any) => {
          const s = String(v || '').trim().toUpperCase();
          return !s || s === 'NO' || s === 'N/A' || s === 'NONE' || s === 'NULL';
        };
        const linkedFinalMrSet = new Set<string>(
          (activeFinal || [])
            .filter((fa: any) =>
              (poNo && arePoNumbersExactMatch(fa?.po_no, poNo)) ||
              (saudaNo && arePoNumbersExactMatch(fa?.po_no, saudaNo))
            )
            .map((fa: any) => {
              const mr = extractFinalArrivalMrNo(fa);
              return mr ? (getCanonicalMrCompareKey(mr) || mr) : '';
            })
            .filter(Boolean)
        );
        const matchesTarget = (rPo: any, rSauda: any) => {
          const cPo = clean(rPo);
          const cSauda = clean(rSauda);
          return Boolean(
            (cPo && (cPo === targetPo || cPo === targetSauda)) ||
            (cSauda && (cSauda === targetPo || cSauda === targetSauda))
          );
        };

        (activeInsps || []).forEach((insp: any) => {
          const num = extractInspectionMrNo(insp);
          const key = num ? (getCanonicalMrCompareKey(num) || num) : '';
          const directMatch = matchesTarget(insp.po_no || insp.mill_po_no, insp.sauda_no || insp.contract_po_no || insp.po_contract);
          const blankPoLinkedViaFinalArrival =
            Boolean(key) &&
            isBlankPoVal(insp.po_no) &&
            isBlankPoVal(insp.mill_po_no) &&
            linkedFinalMrSet.has(key);
          if ((directMatch || blankPoLinkedViaFinalArrival) && num) {
            matchedMrSet.add(num);
          }
        });

        const mrArray = Array.from(matchedMrSet).filter(Boolean);
        if (mrArray.length > 0) {
          const [matDetRes, inspDetRes] = await Promise.all([
            supabase.from('material_inspection_details').select('*').in('mr_no', mrArray).then(r => r.data || [], () => []),
            supabase.from('mill_inspection_detail').select('*').in('mr_no', mrArray).then(r => r.data || [], () => [])
          ]);
          if (!cancelled) {
            const combinedDetails = [...matDetRes, ...inspDetRes];
            if (combinedDetails.length > 0) setLiveInspectionDetails(combinedDetails);
          }
        }
      } catch (err) {
        console.error("Error fetching settlement data:", err);
      } finally {
        if (!cancelled) {
          setDataLoaded(true);
        }
      }
    };

    fetchData();
    return () => { cancelled = true; };
  }, [poNo, saudaNo]);

  // Pre-normalize and sort Satta Base Rates once so date lookups are fast O(N) scans
  const normalizedBaseRates = useMemo(() => {
    const baseList = liveBaseRates.length > 0 ? liveBaseRates : sattaBaseRates;
    if (!baseList || baseList.length === 0) return EMPTY_ARRAY;
    return baseList
      .map((b: any) => ({
        ymd: normalizeToYMD(b.start_date || b.effective_date || b.satta_date || b.date || b.base_date || b.start || ''),
        rate: Number(b.base_rate || b.rate || b.b_rate || b.baseRate || 0),
        ts: String(b.updated_at || b.created_at || b.id || '')
      }))
      .filter((item: { ymd: string; rate: number; ts: string }) => item.rate > 0)
      .sort((a: { ymd: string; rate: number; ts: string }, b: { ymd: string; rate: number; ts: string }) => {
        const dCmp = b.ymd.localeCompare(a.ymd);
        if (dCmp !== 0) return dCmp;
        return b.ts.localeCompare(a.ts);
      });
  }, [liveBaseRates, sattaBaseRates]);

  // Satta Base Rates lookup by date (sourced directly from Satta Chart Base Rate / satta_base_rates)
  const getSattaBaseRateOnDate = (dateStr: string, fallback = 12000): number => {
    if (normalizedBaseRates.length === 0) return fallback;
    const targetYmd = normalizeToYMD(dateStr);

    if (targetYmd) {
      // 1. Try exact date match first
      const exact = normalizedBaseRates.find((b) => b.ymd === targetYmd);
      if (exact) return exact.rate;

      // 2. Since normalizedBaseRates is sorted descending by ymd, first item <= targetYmd is the latest on-or-before rate
      const onOrBefore = normalizedBaseRates.find((b) => b.ymd && b.ymd <= targetYmd);
      if (onOrBefore) return onOrBefore.rate;
    }

    // 3. Fallback: First valid rate in list
    return normalizedBaseRates[0].rate || fallback;
  };

  // Sauda Date Satta Base Rate (sourced directly from Satta Chart Base Rate / satta_base_rates)
  const saudaDateSattaRate = useMemo(() => {
    const fromSatta = getSattaBaseRateOnDate(saudaDate, 0);
    if (fromSatta > 0) return fromSatta;

    // Fallback to P.O header B-Rate / Contract Rate only if satta_base_rates has no entries
    const fromBrate = parseFloat(po.b_rate || po.base_rate || po.b_rate_qtl || po.s_b_rate || po.sauda_b_rate || 0);
    if (fromBrate > 0) return fromBrate;

    const directContractRate = parseFloat(po.rate || po.purchase_rate || po.rate_per_qtl || po.sauda_rate || po.contract_rate || 0);
    if (directContractRate > 0) return directContractRate;

    return 12000;
  }, [saudaDate, normalizedBaseRates, po]);

  // 2. GET ACTUAL RECEIVED QUANTITY:
  // Sourced from Mill Inspection -> Inspection Details -> Final Receipt Wt. (Claim)
  // Summed across all MR numbers and grade-wise belonging to this Sauda/PO.
  const { 
    gradeWiseInspectionRows,
    totalFinalReceiptClaimMt,
    totalFinalReceiptClaimQtl,
    totalGrossClaimMt,
    totalNetClaimMt,
    isMultipleLorry,
    isClaimExcess,
    lastMrRecord,
    lastMrNo,
    lastMrDate,
    lastMrDateSattaRate,
    linkedMrNosList
  } = useMemo(() => {
    const clean = (s: any) => String(s || '').trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const targetPo = clean(poNo);
    const targetSauda = clean(saudaNo);

    // Build exact Final Arrival M.R. set for this PO so blank-PO Mill Inspections still resolve via final_arrival_no -> mr_no
    const isBlankPoVal = (v: any) => {
      const s = String(v || '').trim().toUpperCase();
      return !s || s === 'NO' || s === 'N/A' || s === 'NONE' || s === 'NULL';
    };
    const poolFinalArrivals = liveFinalArrivals.length > 0 ? liveFinalArrivals : allFinalArrivals;
    const linkedFinalMrSet = new Set<string>(
      (poolFinalArrivals || [])
        .filter((fa: any) =>
          (poNo && arePoNumbersExactMatch(fa?.po_no, poNo)) ||
          (saudaNo && arePoNumbersExactMatch(fa?.po_no, saudaNo))
        )
        .map((fa: any) => {
          const mr = extractFinalArrivalMrNo(fa);
          return mr ? (getCanonicalMrCompareKey(mr) || mr) : '';
        })
        .filter(Boolean)
    );

    // Find all matching inspections for this PO strictly from Mill Inspection Section
    const poolInspections = liveInspections.length > 0 ? liveInspections : allInspections;
    const matchingInsps = (poolInspections || []).filter((insp: any) => {
      const iPo = clean(insp.po_no || insp.mill_po_no);
      const iSauda = clean(insp.sauda_no || insp.contract_po_no || insp.po_contract);
      if (iPo && (iPo === targetPo || iPo === targetSauda)) return true;
      if (iSauda && (iSauda === targetPo || iSauda === targetSauda)) return true;
      if (isBlankPoVal(insp.po_no) && isBlankPoVal(insp.mill_po_no)) {
        const mr = extractInspectionMrNo(insp);
        const key = mr ? (getCanonicalMrCompareKey(mr) || mr) : '';
        if (key && linkedFinalMrSet.has(key)) return true;
      }
      return false;
    });

    const extractMrSeq = (mrStr: string): number => {
      const matches = String(mrStr || '').match(/\d+/g);
      if (!matches || matches.length === 0) return 0;
      return parseInt(matches[matches.length - 1], 10) || 0;
    };

    const canonicalMrKey = (mrStr: string): string => {
      const seq = extractMrSeq(mrStr);
      if (seq > 0) return `MR_${seq}`;
      return String(mrStr || '').trim().toUpperCase();
    };

    // Extract all unique MR numbers strictly from Mill Inspection Section using field "mr_no"
    // Each linked MR must be counted exactly once.
    const uniqueMrMap = new Map<string, { mrNo: string; date: string; rawDate: string; source: any }>();

    matchingInsps.forEach((insp: any) => {
      const num = extractInspectionMrNo(insp);
      if (num) {
        const rawD = normalizeToYMD(insp.arrival_date || insp.mr_date || insp.inspection_date || insp.date || insp.created_at || '');
        const key = canonicalMrKey(num);
        const existing = uniqueMrMap.get(key);
        const hasGrid = Boolean(insp.grid_details || insp.details);
        const existingHasGrid = Boolean(existing?.source?.grid_details || existing?.source?.details);
        const preferNew =
          !existing ||
          (!existingHasGrid && hasGrid) ||
          (!existing.rawDate && Boolean(rawD)) ||
          (num.length > existing.mrNo.length && hasGrid === existingHasGrid);
        if (preferNew) {
          uniqueMrMap.set(key, { mrNo: num, date: formatDisplayDate(rawD), rawDate: rawD, source: insp });
        }
      }
    });

    const mrEntries = Array.from(uniqueMrMap.values());

    // Sort MR entries by MR sequence to determine first, second, and last lorry reliably
    mrEntries.sort((a, b) => {
      const seqA = extractMrSeq(a.mrNo);
      const seqB = extractMrSeq(b.mrNo);
      if (seqA > 0 && seqB > 0 && seqA !== seqB) {
        return seqA - seqB;
      }
      const dateA = a.rawDate || '';
      const dateB = b.rawDate || '';
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      return a.mrNo.localeCompare(b.mrNo, undefined, { numeric: true });
    });

    const isMultipleLorry = mrEntries.length > 1;

    const latestMr = mrEntries.length > 0 ? mrEntries[mrEntries.length - 1] : {
      mrNo: String(po.last_arrival_mr_no || po.mr_no || 'MR-001').trim(),
      date: formatDisplayDate(po.arrival_date || po.last_arrival_date || po.mr_date || po.date),
      rawDate: normalizeToYMD(po.arrival_date || po.last_arrival_date || po.mr_date || po.date),
      source: null
    };

    const latestMrNo = latestMr.mrNo;
    const latestMrDate = latestMr.rawDate || normalizeToYMD(saudaDate);
    const latestMrSattaRate = getSattaBaseRateOnDate(latestMrDate, saudaDateSattaRate);

    // Helper to normalize raw weight (kg, Qtl, or MT) into MT
    const toMtFromRawWt = (val: any): number => {
      const n = Number(val || 0);
      if (!Number.isFinite(n) || n <= 0) return 0;
      if (n >= 500) return n / 1000; // kg -> MT (e.g., 12920 -> 12.920)
      if (n > 50 && n < 500) return n / 10; // Qtl -> MT
      return n; // already MT (e.g., 12.920)
    };

    // Build MR breakdown rows freshly from source rows each time (never accumulate onto previous state)
    const rows: any[] = [];
    let sumShortClaimMt = 0;
    let sumExcessClaimMt = 0;
    let sumGrossMt = 0;
    let sumNetMt = 0;

    // Process each MR in sequence order
    mrEntries.forEach((mrEntry, mrIdx) => {
      const mrKey = canonicalMrKey(mrEntry.mrNo);
      const isLastLorry = mrIdx === mrEntries.length - 1;
      const src = mrEntry.source;

      // 1. Parse embedded grid_details / details JSON array on material_inspection
      let embeddedGrid: any[] = [];
      if (src?.grid_details) {
        if (Array.isArray(src.grid_details)) {
          embeddedGrid = src.grid_details;
        } else if (typeof src.grid_details === 'string') {
          try {
            const parsed = JSON.parse(src.grid_details);
            if (Array.isArray(parsed)) embeddedGrid = parsed;
          } catch (_e) {}
        }
      }
      if (embeddedGrid.length === 0 && src?.details) {
        if (Array.isArray(src.details)) {
          embeddedGrid = src.details;
        } else if (typeof src.details === 'string') {
          try {
            const parsed = JSON.parse(src.details);
            if (Array.isArray(parsed)) embeddedGrid = parsed;
          } catch (_e) {}
        }
      }

      // 2. Also check material_inspection_details rows strictly matching this MR
      const matchingDetails = (liveInspectionDetails || []).filter((d: any) => {
        const dMr = String(d.mr_no || '').trim();
        return dMr && canonicalMrKey(dMr) === mrKey;
      });

      const rawDetailItems = embeddedGrid.length > 0 ? embeddedGrid : matchingDetails;

      // Filter out any cross-MR detail rows and deduplicate by srl_no / signature so each MR item is counted once
      const seenDetailKeys = new Set<string>();
      const detailItems: any[] = [];
      rawDetailItems.forEach((d: any, idx: number) => {
        if (!d || typeof d !== 'object') return;
        const itemMr = String(d.mr_no || '').trim();
        if (itemMr && canonicalMrKey(itemMr) !== mrKey) return;
        const gRaw = Number(d.challan_gross_wt ?? d.receipt_gross_wt ?? d.gross_weight_batch ?? d.gross_weight ?? 0);
        const nRaw = Number(d.final_receipt_wt ?? d.reduced_weight ?? d.netto_pnto ?? 0);
        if (gRaw <= 0 && nRaw <= 0) return;
        const srl = d.srl_no !== undefined && d.srl_no !== null && String(d.srl_no).trim() !== ''
          ? `SRL_${String(d.srl_no).trim()}`
          : `ROW_${String(d.arrival_grade || d.receipt_grade_name || d.challan_grade_name || idx).trim()}_${gRaw}_${nRaw}`;
        if (!seenDetailKeys.has(srl)) {
          seenDetailKeys.add(srl);
          detailItems.push(d);
        }
      });

      let mrGrossMt = 0;
      let mrNetMt = 0;
      let mrBags = 0;
      let mrGrade = 'TD6';
      let mrMarka = '39';
      let mrCrop = '2026-27';

      // Read top-level challan_gross_wt (Gross) and final_receipt_wt (Net) from material_inspection
      let topGross = 0;
      let topNet = 0;
      if (src) {
        topGross = toMtFromRawWt(src.challan_gross_wt ?? src.receipt_gross_wt ?? src.gross_weight);
        topNet = toMtFromRawWt(src.final_receipt_wt ?? src.total_final_receipt_wt ?? src.reduced_weight ?? src.weight_reduced);
        if (topGross > 0) mrGrossMt = topGross;
        if (topNet > 0) mrNetMt = topNet;
        mrBags = Number(src.total_packets || src.quantity || src.total_quantity || src.packets || src.bags || 0);
        mrGrade = src.receipt_grade_name || src.challan_grade_name || src.grading || src.grade || src.item_grade || 'TD6';
        mrMarka = src.challan_marka_name || src.marka || '39';
        mrCrop = src.crop_year || src.financial_year || '2026-27';
      }

      // Compute deduplicated per-MR detail sums and use them if top-level weights are missing or corrupted
      // (e.g., if topNet > topGross due to historical cumulative updates across MRs)
      if (detailItems.length > 0) {
        let sumDetailGrossMt = 0;
        let sumDetailNetMt = 0;
        let sumDetailBags = 0;
        const gradesSet: string[] = [];
        const markasSet: string[] = [];

        detailItems.forEach((d: any) => {
          const gWt = toMtFromRawWt(d.challan_gross_wt ?? d.receipt_gross_wt ?? d.gross_weight_batch ?? d.gross_weight ?? 0);
          let nWt = toMtFromRawWt(d.final_receipt_wt ?? d.reduced_weight ?? d.netto_pnto ?? 0);
          if (nWt <= 0 && d.quantity_rcpt) {
            nWt = toMtFromRawWt(d.quantity_rcpt);
          }
          if (nWt <= 0 && gWt > 0) nWt = gWt;
          const bCount = Number(d.quantity || d.packets || d.bales || d.bags || 0);

          sumDetailGrossMt += gWt;
          sumDetailNetMt += nWt;
          sumDetailBags += bCount;

          const gName = String(d.arrival_grade || d.receipt_grade_name || d.challan_grade_name || d.stock_grade_name || d.grade || '').trim();
          if (gName && !gradesSet.includes(gName)) gradesSet.push(gName);
          const mName = String(d.marka || d.marks || '').trim();
          if (mName && !markasSet.includes(mName)) markasSet.push(mName);
          if (d.crop_year) mrCrop = String(d.crop_year);
        });

        const roundedDetailGross = Math.round(sumDetailGrossMt * 1000) / 1000;
        const roundedDetailNet = Math.round(sumDetailNetMt * 1000) / 1000;

        if (
          roundedDetailGross > 0 &&
          (mrGrossMt <= 0 || Math.abs(mrGrossMt - roundedDetailGross) > 0.05)
        ) {
          mrGrossMt = roundedDetailGross;
        }
        if (
          roundedDetailNet > 0 &&
          (mrNetMt <= 0 ||
            (mrGrossMt > 0 && mrNetMt > mrGrossMt + 0.001) ||
            Math.abs(mrNetMt - roundedDetailNet) > 0.05)
        ) {
          mrNetMt = roundedDetailNet;
        }
        if (mrBags <= 0 && sumDetailBags > 0) {
          mrBags = sumDetailBags;
        }
        if (gradesSet.length > 0) mrGrade = gradesSet[0];
        if (markasSet.length > 0) mrMarka = markasSet[0];
      }

      // Guard: Net weight of a single MR can never exceed its Gross weight
      if (mrGrossMt > 0 && mrNetMt > mrGrossMt + 0.001) {
        mrNetMt = mrGrossMt;
      }

      if (mrNetMt <= 0 && src) {
        if (src.weight_qtl) mrNetMt = Number(src.weight_qtl) / 10;
        else if (src.weight) mrNetMt = toMtFromRawWt(src.weight);
      }

      if (mrNetMt <= 0) {
        mrNetMt = mrEntries.length === 1
          ? (parseFloat(po.received_weight_mt) || contractMt)
          : (parseFloat(po.received_weight_mt || contractMt) / mrEntries.length);
      }
      if (mrGrossMt <= 0) {
        mrGrossMt = mrNetMt;
      }

      mrGrossMt = Math.round(mrGrossMt * 1000) / 1000;
      mrNetMt = Math.round(mrNetMt * 1000) / 1000;

      // Short Basis:
      // - Single Lorry: MR Gross Weight (mrGrossMt)
      // - Multiple Lorry: Earlier lorries Net Weight (mrNetMt) + Last Lorry Gross Weight (mrGrossMt)
      const shortClaimMt = isMultipleLorry ? (isLastLorry ? mrGrossMt : mrNetMt) : mrGrossMt;

      const lorryCount = mrEntries.length;
      const isFirstLorry = mrIdx === 0;

      // Excess Basis:
      // - 1 Lorry: MR Gross Weight (mrGrossMt)
      // - 2 Lorries: First Lorry Gross Weight (mrGrossMt) + 2nd Lorry Net Weight (mrNetMt)
      // - 3+ Lorries: First/Earlier Lorries (1..N-1) Net Weight (mrNetMt) + Last Lorry Gross Weight (mrGrossMt)
      const excessUsesGross =
        lorryCount === 1 ? true : lorryCount === 2 ? isFirstLorry : lorryCount >= 3 ? isLastLorry : false;
      const excessClaimMt = excessUsesGross ? mrGrossMt : mrNetMt;

      sumGrossMt += mrGrossMt;
      sumNetMt += mrNetMt;
      sumShortClaimMt += shortClaimMt;
      sumExcessClaimMt += excessClaimMt;

      const mrSattaRate = getSattaBaseRateOnDate(mrEntry.rawDate, saudaDateSattaRate);
      const rateDiff = mrSattaRate > saudaDateSattaRate ? (mrSattaRate - saudaDateSattaRate) : 0;

      rows.push({
        mrNo: mrEntry.mrNo,
        mrDate: mrEntry.date,
        rawDate: mrEntry.rawDate,
        grade: mrGrade,
        marka: mrMarka,
        cropYear: mrCrop,
        totalBags: mrBags,
        grossWtMt: mrGrossMt,
        grossWtKg: Math.round(mrGrossMt * 1000),
        netWtMt: mrNetMt,
        netWtKg: Math.round(mrNetMt * 1000),
        finalReceiptWtMt: shortClaimMt,
        finalReceiptWtKg: Math.round(shortClaimMt * 1000),
        finalReceiptWtQtl: Math.round(shortClaimMt * 10 * 100) / 100,
        weightBasis: (isMultipleLorry && isLastLorry) ? 'Gross (Last Lorry)' : (isMultipleLorry ? 'Net' : 'Gross (Single)'),
        isFirstLorry,
        isLastLorry,
        saudaRateQtl: saudaDateSattaRate,
        mrSattaRateQtl: mrSattaRate,
        rateDiffQtl: rateDiff,
        sourceType: 'Mill Inspection'
      });
    });

    // If no MR records at all, produce single row from PO
    if (rows.length === 0) {
      const rcvdMt = parseFloat(po.received_weight_mt || po.total_received_mt || 0) || contractMt;
      const rcvdQtl = rcvdMt * 10;
      sumShortClaimMt = rcvdMt;
      sumExcessClaimMt = rcvdMt;
      sumGrossMt = rcvdMt;
      sumNetMt = rcvdMt;

      rows.push({
        mrNo: latestMrNo || 'MR-001',
        mrDate: formatDisplayDate(latestMrDate),
        rawDate: latestMrDate,
        grade: po.selected_grade || po.grade || 'TD6',
        marka: po.marka || '39',
        cropYear: po.crop_year || '2026-2027',
        totalBags: Math.round(rcvdQtl),
        grossWtMt: rcvdMt,
        grossWtKg: Math.round(rcvdMt * 1000),
        netWtMt: rcvdMt,
        netWtKg: Math.round(rcvdMt * 1000),
        finalReceiptWtMt: rcvdMt,
        finalReceiptWtKg: Math.round(rcvdMt * 1000),
        finalReceiptWtQtl: rcvdQtl,
        weightBasis: 'Net (Single)',
        isLastLorry: true,
        saudaRateQtl: saudaDateSattaRate,
        mrSattaRateQtl: latestMrSattaRate,
        rateDiffQtl: latestMrSattaRate > saudaDateSattaRate ? (latestMrSattaRate - saudaDateSattaRate) : 0,
        sourceType: 'Sauda Contract Baseline'
      });
    }

    const roundedShortClaimMt = Math.round(sumShortClaimMt * 1000) / 1000;
    const roundedExcessClaimMt = Math.round(sumExcessClaimMt * 1000) / 1000;
    const isClaimExcess =
      (contractMt - roundedExcessClaimMt) < -0.0001 &&
      (roundedShortClaimMt >= contractMt - 0.0001 || (roundedExcessClaimMt - contractMt) >= (contractMt - roundedShortClaimMt));

    const roundedSumClaimMt = isClaimExcess ? roundedExcessClaimMt : roundedShortClaimMt;
    const roundedSumClaimQtl = Math.round(roundedSumClaimMt * 10 * 100) / 100;

    // Adjust per-row Final Claim weight basis and rate diff for Excess vs Short
    const rowCount = rows.length;
    const adjustedRows = rows.map((r, rIdx) => {
      const excessUsesGross =
        rowCount === 1 ? true : rowCount === 2 ? (rIdx === 0) : rowCount >= 3 ? r.isLastLorry : false;
      const rowClaimMt = isClaimExcess
        ? (excessUsesGross ? r.grossWtMt : r.netWtMt)
        : (isMultipleLorry ? (r.isLastLorry ? r.grossWtMt : r.netWtMt) : r.grossWtMt);
      const rowWeightBasis = isClaimExcess
        ? (rowCount === 1
            ? 'Gross (Single)'
            : rowCount === 2
            ? (rIdx === 0 ? 'Gross (First Lorry)' : 'Net (Last Lorry)')
            : rowCount >= 3
            ? (r.isLastLorry ? 'Gross (Last Lorry)' : 'Net')
            : 'Gross (Single)')
        : (isMultipleLorry ? (r.isLastLorry ? 'Gross (Last Lorry)' : 'Net') : 'Gross (Single)');
      return {
        ...r,
        finalReceiptWtMt: rowClaimMt,
        finalReceiptWtKg: Math.round(rowClaimMt * 1000),
        finalReceiptWtQtl: Math.round(rowClaimMt * 10 * 100) / 100,
        weightBasis: rowWeightBasis,
        rateDiffQtl: isClaimExcess
          ? Math.max(0, Number(r.saudaRateQtl || 0) - Number(r.mrSattaRateQtl || 0))
          : (Number(r.mrSattaRateQtl || 0) > Number(r.saudaRateQtl || 0) ? (Number(r.mrSattaRateQtl || 0) - Number(r.saudaRateQtl || 0)) : 0)
      };
    });

    return {
      gradeWiseInspectionRows: adjustedRows,
      totalFinalReceiptClaimMt: roundedSumClaimMt,
      totalFinalReceiptClaimQtl: roundedSumClaimQtl,
      totalGrossClaimMt: Math.round(sumGrossMt * 1000) / 1000,
      totalNetClaimMt: Math.round(sumNetMt * 1000) / 1000,
      isMultipleLorry,
      isClaimExcess,
      lastMrRecord: latestMr,
      lastMrNo: latestMrNo,
      lastMrDate: latestMrDate,
      lastMrDateSattaRate: latestMrSattaRate,
      linkedMrNosList: mrEntries.map(e => e.mrNo)
    };
  }, [
    liveInspections, 
    allInspections, 
    liveInspectionDetails, 
    liveFinalArrivals, 
    allFinalArrivals, 
    poNo, 
    saudaNo, 
    po, 
    saudaDate, 
    saudaDateSattaRate, 
    contractMt,
    normalizedBaseRates
  ]);

  // 3. CALCULATE GROSS SHORT / EXCESS
  // Compare: Sauda Contract Quantity - Total Received Quantity
  const grossVarianceMt = Math.round((contractMt - totalFinalReceiptClaimMt) * 1000) / 1000;
  const isGrossShort = !isClaimExcess && grossVarianceMt > 0.0001;
  const isGrossExcess = isClaimExcess && grossVarianceMt < -0.0001;
  const shortageMt = isGrossShort ? grossVarianceMt : 0;
  const excessMt = isGrossExcess ? Math.abs(grossVarianceMt) : 0;

  // 4. SHORTAGE AND EXCESS TOLERANCE RULES:
  // - Tolerance of 3% of the Sauda/P.O. quantity applies to shortages under 1.5 MT.
  // - For Single Lorry EXCESS: if excess is less than 1.5 MT (1,500 kg), apply 3% tolerance.
  // - For Multi-Lorry EXCESS or Single Lorry EXCESS >= 1.5 MT: NO 3% tolerance applied.
  const tolerance3PctMt = Math.round((contractMt * 0.03) * 1000) / 1000;
  const tolerance3PctQtl = Math.round((tolerance3PctMt * 10) * 100) / 100;
  const tolerance3PctKg = Math.round(tolerance3PctMt * 1000);

  const isSingleLorryExcess3PctEligible = isGrossExcess && !isMultipleLorry && excessMt < 1.5;

  const exemptionPct = isGrossExcess ? (isSingleLorryExcess3PctEligible ? 3 : 0) : 3;
  const exemptionMt = isGrossExcess ? (isSingleLorryExcess3PctEligible ? tolerance3PctMt : 0) : tolerance3PctMt;
  const exemptionQtl = isGrossExcess ? (isSingleLorryExcess3PctEligible ? tolerance3PctQtl : 0) : tolerance3PctQtl;
  const exemptionKg = isGrossExcess ? (isSingleLorryExcess3PctEligible ? tolerance3PctKg : 0) : tolerance3PctKg;

  let finalDeductibleShortMt = 0;
  let finalDeductibleExcessMt = 0;
  let toleranceAppliedMt = 0;
  let isWithinTolerance = false;

  if (isGrossShort) {
    if (shortageMt >= 1.5) {
      toleranceAppliedMt = 0;
      finalDeductibleShortMt = shortageMt;
      isWithinTolerance = false;
    } else if (shortageMt <= tolerance3PctMt) {
      toleranceAppliedMt = shortageMt;
      finalDeductibleShortMt = 0;
      isWithinTolerance = true;
    } else {
      toleranceAppliedMt = tolerance3PctMt;
      finalDeductibleShortMt = Math.round((shortageMt - tolerance3PctMt) * 1000) / 1000;
      isWithinTolerance = false;
    }
  } else if (isGrossExcess) {
    if (!isMultipleLorry && excessMt < 1.5) {
      if (excessMt <= tolerance3PctMt) {
        toleranceAppliedMt = excessMt;
        finalDeductibleExcessMt = 0;
        isWithinTolerance = true;
      } else {
        toleranceAppliedMt = tolerance3PctMt;
        finalDeductibleExcessMt = Math.max(0, Math.round((excessMt - tolerance3PctMt) * 1000) / 1000);
        isWithinTolerance = false;
      }
    } else {
      toleranceAppliedMt = 0;
      finalDeductibleExcessMt = Math.max(0, Math.round(excessMt * 1000) / 1000);
      isWithinTolerance = false;
    }
  } else {
    isWithinTolerance = true;
    toleranceAppliedMt = 0;
  }

  const finalDeductibleShortQtl = Math.round(finalDeductibleShortMt * 10 * 100) / 100;
  const finalDeductibleExcessQtl = Math.round(finalDeductibleExcessMt * 10 * 100) / 100;
  const finalDeductibleExcessKg = Math.round(finalDeductibleExcessMt * 1000);

  const finalDeductibleQtyMt = isGrossExcess ? finalDeductibleExcessMt : finalDeductibleShortMt;
  const finalDeductibleQtyQtl = isGrossExcess ? finalDeductibleExcessQtl : finalDeductibleShortQtl;
  const finalDeductibleQtyKg = Math.round(finalDeductibleQtyMt * 1000);

  const isWithin3PctExemption = isWithinTolerance;

  // Rate rules:
  // Apply a monetary deduction only when the final MR-received-date Satta rate is higher than the Sauda-date Satta rate.
  // If the final rate is equal to or lower than the Sauda-date rate, do not deduct.
  const isShortRateLowerOrEqual = isGrossShort && (lastMrDateSattaRate <= saudaDateSattaRate);
  const isExcessApplicableForSauda = isGrossExcess && (lastMrDateSattaRate >= saudaDateSattaRate);

  // Rate difference:
  const rateDifference = isGrossShort
    ? (lastMrDateSattaRate > saudaDateSattaRate ? (lastMrDateSattaRate - saudaDateSattaRate) : 0)
    : Math.max(0, saudaDateSattaRate - lastMrDateSattaRate);

  // Policy Status Label
  let policyStatusText: string;
  if (isWithin3PctExemption) {
    policyStatusText = 'Within 3% Exemption – No Deduction';
  } else if (isGrossExcess) {
    if (isExcessApplicableForSauda) {
      policyStatusText = 'Applicable for Sauda – No Deduction';
    } else if (isSingleLorryExcess3PctEligible) {
      policyStatusText = 'Excess Weight Deduction (Exceeding 3% Tolerance)';
    } else if (!isMultipleLorry && excessMt >= 1.5) {
      policyStatusText = 'Excess Weight Deduction (Full Excess ≥ 1.5 MT Chargeable)';
    } else {
      policyStatusText = 'Excess Weight Deduction';
    }
  } else if (isGrossShort) {
    if (selectedRateMode === 'rate_difference' && isShortRateLowerOrEqual) {
      policyStatusText = 'Final MR Rate ≤ Sauda Rate – No Deduction';
    } else if (shortageMt >= 1.5) {
      policyStatusText = 'Short Weight Deduction (Full Shortage ≥ 1.5 MT Chargeable)';
    } else {
      policyStatusText = 'Short Weight Deduction (Exceeding 3% Tolerance)';
    }
  } else {
    policyStatusText = 'Exact Weight – No Deduction';
  }

  const applicableRate = useMemo(() => {
    let rate = 0;
    switch (selectedRateMode) {
      case 'last_mr_satta':
        rate = lastMrDateSattaRate;
        break;
      case 'sauda_satta':
        rate = saudaDateSattaRate;
        break;
      case 'custom':
        rate = customRateInput;
        break;
      case 'rate_difference':
      default:
        rate = rateDifference;
        break;
    }
    return isNaN(rate) || rate < 0 ? 0 : Math.round(rate * 100) / 100;
  }, [selectedRateMode, lastMrDateSattaRate, saudaDateSattaRate, rateDifference, customRateInput]);

  const applicableRateLabel = useMemo(() => {
    switch (selectedRateMode) {
      case 'last_mr_satta':
        return `Last MR Date Satta Rate (₹${applicableRate.toLocaleString()}/Qtl)`;
      case 'sauda_satta':
        return `Sauda Date Satta Rate (₹${applicableRate.toLocaleString()}/Qtl)`;
      case 'custom':
        return `Custom Rate Override (₹${applicableRate.toLocaleString()}/Qtl)`;
      case 'rate_difference':
      default:
        if (isGrossShort && isShortRateLowerOrEqual) {
          return `Final MR Rate ≤ Sauda Rate – No Deduction (₹0/Qtl)`;
        }
        if (isExcessApplicableForSauda) {
          return `Applicable for Sauda Rate – No Deduction (₹0/Qtl)`;
        }
        return isGrossShort
          ? `Rate Difference (Final MR Date − Sauda Date) (₹${applicableRate.toLocaleString()}/Qtl)`
          : `Rate Difference (Sauda Date − Last MR Date) (₹${applicableRate.toLocaleString()}/Qtl)`;
    }
  }, [selectedRateMode, applicableRate, isGrossShort, isShortRateLowerOrEqual, isExcessApplicableForSauda]);

  // Deduction formula:
  // Final Deductible Excess / Chargeable Shortage in Quintal (Qtl) × applicableRate (/Qtl)
  // e.g. 36.35 Qtl × ₹600/Qtl = ₹21,810.00
  const totalCalculatedAmount = useMemo(() => {
    if (isWithin3PctExemption || finalDeductibleQtyQtl <= 0) return 0;
    if (isGrossShort && selectedRateMode === 'rate_difference' && isShortRateLowerOrEqual) return 0;
    if (isGrossExcess && isExcessApplicableForSauda && selectedRateMode === 'rate_difference') return 0;
    const rate = isNaN(applicableRate) || applicableRate < 0 ? 0 : applicableRate;
    const calc = Math.round(finalDeductibleQtyQtl * rate * 100) / 100;
    return isNaN(calc) || calc < 0 ? 0 : calc;
  }, [isWithin3PctExemption, finalDeductibleQtyQtl, isGrossShort, isShortRateLowerOrEqual, isGrossExcess, isExcessApplicableForSauda, selectedRateMode, applicableRate]);

  // Total Final Payable
  const totalFinalPayable = useMemo(() => {
    const saudaAmt = isNaN(existingSaudaAmount) || existingSaudaAmount < 0 ? 0 : existingSaudaAmount;
    if (totalCalculatedAmount === 0) return saudaAmt;
    return Math.max(0, Math.round((saudaAmt - totalCalculatedAmount) * 100) / 100);
  }, [existingSaudaAmount, totalCalculatedAmount]);

  const arrivalNumbersString = useMemo(() => {
    return linkedMrNosList.length > 0 ? linkedMrNosList.join(', ') : (lastMrNo || 'MR-001');
  }, [linkedMrNosList, lastMrNo]);

  const handleCloseModal = useCallback(() => {
    if (hasAutoSyncedRef.current && onSaveSuccess) {
      onSaveSuccess();
    }
    onClose();
  }, [onClose, onSaveSuccess]);

  // Real-time auto-save to PostgreSQL sauda_check_point_deductions without requiring manual lock
  useEffect(() => {
    if (!dataLoaded || !poNo || contractMt <= 0 || isSaving) return;
    if (totalFinalReceiptClaimMt <= 0) return;
    if (selectedRateMode === 'custom' && (customRateInput <= 0 || isNaN(customRateInput)) && finalDeductibleQtyQtl > 0) {
      return;
    }

    const defaultRemark =
      isExcessApplicableForSauda && selectedRateMode === 'rate_difference'
        ? `Applicable for Sauda – No Deduction: Last MR Rate (₹${lastMrDateSattaRate}) >= Sauda Rate (₹${saudaDateSattaRate})`
        : isWithin3PctExemption
        ? `${policyStatusText} (Deductible: 0.00 Qtl)`
        : `${policyStatusText}: Deductible ${finalDeductibleQtyQtl.toFixed(2)} Qtl at ₹${applicableRate}/Qtl = ₹${totalCalculatedAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}.`;

    const resolvedRemark = remarks && remarks.trim() ? remarks.trim() : defaultRemark;
    const variationType = isWithin3PctExemption ? 'within_tolerance' : isGrossExcess ? 'excess' : 'short';
    const normalizedLastDate = normalizeToYMD(lastMrDate) || '';

    const fingerprint = JSON.stringify([
      poNo,
      Number(contractMt.toFixed(3)),
      Number(totalFinalReceiptClaimMt.toFixed(3)),
      variationType,
      Number(finalDeductibleQtyMt.toFixed(3)),
      Number(finalDeductibleQtyQtl.toFixed(2)),
      Number(saudaDateSattaRate),
      Number(lastMrDateSattaRate),
      Number(rateDifference),
      Number(applicableRate),
      Number(totalCalculatedAmount),
      selectedRateMode,
      arrivalNumbersString,
      normalizedLastDate,
      resolvedRemark,
      approvalLevel || 'ADMIN',
      Boolean(isSettled)
    ]);

    if (lastAutoSavedFingerprintRef.current === fingerprint) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled || !supabase) return;
      setIsAutoSaving(true);
      try {
        const nowIso = new Date().toISOString();
        const actorName = isSettled ? (settledBy || 'Operator') : 'System Auto-Sync';
        const autoPayload: Record<string, any> = {
          po_no: poNo,
          sauda_no: saudaNo || poNo,
          supplier: supplierName,
          broker: brokerName,
          contract_weight_mt: Number(contractMt.toFixed(3)),
          tolerance_pct: exemptionPct,
          tolerance_mt: Number(exemptionMt.toFixed(3)),
          tolerance_type: isGrossExcess
            ? (isSingleLorryExcess3PctEligible
                ? '3% Single Lorry Excess Execution Exemption'
                : (!isMultipleLorry && excessMt >= 1.5
                    ? 'Single Lorry Excess ≥ 1.5 MT (Full Chargeable)'
                    : 'No Tolerance on Excess Weight'))
            : '3% Sauda Total Contract Execution Exemption',
          min_acceptable_mt: Number(Math.max(0, contractMt - tolerance3PctMt).toFixed(3)),
          max_acceptable_mt: Number((isSingleLorryExcess3PctEligible ? contractMt + tolerance3PctMt : contractMt).toFixed(3)),
          total_received_mt: Number(totalFinalReceiptClaimMt.toFixed(3)),
          variation_type: variationType,
          variation_mt: Number(grossVarianceMt.toFixed(3)),
          selected_grade: po.selected_grade || po.grade || 'TD6',
          sauda_rate: Number(saudaDateSattaRate),
          satta_rate: Number(lastMrDateSattaRate),
          last_arrival_date: normalizedLastDate || null,
          last_mr_no: lastMrNo,
          applicable_rate: Number(applicableRate),
          rate_basis: selectedRateMode,
          rate_difference: Number(rateDifference),
          deduction_qty_mt: Number(finalDeductibleQtyMt.toFixed(3)),
          deduction_qty_qtl: Number(finalDeductibleQtyQtl.toFixed(2)),
          deduction_amount: Number(totalCalculatedAmount),
          status: isSettled ? 'approved' : 'auto_saved',
          is_locked: Boolean(isSettled),
          is_final: Boolean(isSettled),
          settled_at: settledAt || nowIso,
          settled_by: actorName,
          remarks: resolvedRemark,
          arrival_numbers: arrivalNumbersString,
          grade_breakdown: JSON.stringify(gradeWiseInspectionRows),
          approved_by: actorName,
          approval_level: approvalLevel || 'ADMIN',
          updated_at: nowIso
        };
        if (!existingRecordId) {
          autoPayload.created_at = nowIso;
        }

        const saved = await saveDeductionRowRealtime(autoPayload, existingRecordId);
        if (!cancelled && saved) {
          lastAutoSavedFingerprintRef.current = fingerprint;
          hasAutoSyncedRef.current = true;
          if (saved.id && saved.id !== existingRecordId) {
            setExistingRecordId(saved.id);
          }
          setIsAutoSaved(true);
        }
      } catch (err) {
        console.warn('Real-time auto-save to sauda_check_point_deductions failed:', err);
      } finally {
        if (!cancelled) setIsAutoSaving(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    dataLoaded,
    poNo,
    saudaNo,
    supplierName,
    brokerName,
    contractMt,
    exemptionPct,
    exemptionMt,
    tolerance3PctMt,
    totalFinalReceiptClaimMt,
    grossVarianceMt,
    saudaDateSattaRate,
    lastMrDateSattaRate,
    lastMrDate,
    lastMrNo,
    applicableRate,
    selectedRateMode,
    customRateInput,
    rateDifference,
    finalDeductibleQtyMt,
    finalDeductibleQtyQtl,
    totalCalculatedAmount,
    policyStatusText,
    remarks,
    arrivalNumbersString,
    gradeWiseInspectionRows,
    approvalLevel,
    isWithin3PctExemption,
    isExcessApplicableForSauda,
    isGrossExcess,
    isSingleLorryExcess3PctEligible,
    isMultipleLorry,
    excessMt,
    isSettled,
    settledBy,
    settledAt,
    existingRecordId,
    isSaving,
    po
  ]);

  // Handle Save & Lock Settlement into sauda_check_point_deductions
  const handleSaveSettlement = async () => {
    if (isSettled) return;

    if (selectedRateMode === 'custom' && (customRateInput <= 0 || isNaN(customRateInput)) && finalDeductibleQtyQtl > 0) {
      setSaveMessage("⚠️ Custom Rate Mode: Please enter a valid rate greater than 0 before saving.");
      return;
    }

    setIsSaving(true);
    setSaveMessage(null);

    const nowIso = new Date().toISOString();

    const payload = {
      po_no: poNo,
      sauda_no: saudaNo || poNo,
      supplier: supplierName,
      broker: brokerName,
      contract_weight_mt: Number(contractMt.toFixed(3)),
      tolerance_pct: exemptionPct,
      tolerance_mt: Number(exemptionMt.toFixed(3)),
      tolerance_type: isGrossExcess
        ? (isSingleLorryExcess3PctEligible
            ? '3% Single Lorry Excess Execution Exemption'
            : (!isMultipleLorry && excessMt >= 1.5
                ? 'Single Lorry Excess ≥ 1.5 MT (Full Chargeable)'
                : 'No Tolerance on Excess Weight'))
        : '3% Sauda Total Contract Execution Exemption',
      min_acceptable_mt: Number(Math.max(0, contractMt - tolerance3PctMt).toFixed(3)),
      max_acceptable_mt: Number((isSingleLorryExcess3PctEligible ? contractMt + tolerance3PctMt : contractMt).toFixed(3)),
      total_received_mt: Number(totalFinalReceiptClaimMt.toFixed(3)),
      variation_type: isWithin3PctExemption ? 'within_tolerance' : (isGrossExcess ? 'excess' : 'short'),
      variation_mt: Number(grossVarianceMt.toFixed(3)),
      selected_grade: po.selected_grade || po.grade || 'TD6',
      sauda_rate: Number(saudaDateSattaRate),
      satta_rate: Number(lastMrDateSattaRate),
      last_arrival_date: normalizeToYMD(lastMrDate) || null,
      last_mr_no: lastMrNo,
      applicable_rate: Number(applicableRate),
      rate_basis: selectedRateMode,
      rate_difference: Number(rateDifference),
      deduction_qty_mt: Number(finalDeductibleQtyMt.toFixed(3)),
      deduction_qty_qtl: Number(finalDeductibleQtyQtl.toFixed(2)),
      deduction_amount: Number(totalCalculatedAmount),
      status: 'approved',
      is_locked: true,
      is_final: true,
      settled_at: nowIso,
      settled_by: 'Operator',
      remarks: remarks || `${policyStatusText}: Deductible ${finalDeductibleQtyQtl.toFixed(2)} Qtl at ₹${applicableRate}/Qtl = ₹${totalCalculatedAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}.`,
      arrival_numbers: arrivalNumbersString,
      grade_breakdown: JSON.stringify(gradeWiseInspectionRows),
      approved_by: 'Operator',
      approval_level: approvalLevel || 'ADMIN',
      created_at: nowIso,
      updated_at: nowIso
    };

    try {
      if (supabase) {
        if (existingRecordId) {
          const updated = await dbModule.update('sauda_check_point_deductions', 'id', existingRecordId, payload);
          if (updated?.id) setExistingRecordId(updated.id);
        } else {
          const data = await dbModule.upsert('sauda_check_point_deductions', payload, 'po_no');
          if (data?.id) setExistingRecordId(data.id);
        }

        // Record in Universal Change Log
        await logChange({
          module: 'Sauda Check Point / Settlement',
          entity_name: 'Excess/Short Weight Settlement',
          record_id: poNo,
          action: 'UPDATE',
          field_name: 'deduction_amount',
          field_label: `${isGrossExcess ? 'Excess Addition' : 'Short Deduction'} (PO ${poNo})`,
          old_value: existingRecordId ? 'Previous Settlement' : 'None',
          new_value: `₹${Number(totalCalculatedAmount).toLocaleString('en-IN')}`,
          user_name: 'Operator',
          remarks: `${payload.variation_type.toUpperCase()}: ${finalDeductibleQtyQtl.toFixed(2)} Qtl @ ₹${applicableRate}/Qtl for Supplier ${supplierName}`
        });

        const masterSettleUpdate = {
          excess_short_deduction: totalCalculatedAmount,
          excess_short_status: isWithin3PctExemption ? 'within_bounds' : 'settled',
          final_payable_amount: totalFinalPayable,
          is_settled: true,
          total_contract_mt: Number(contractMt.toFixed(3))
        };

        await dbModule.update('purchase_master', 'po_no', poNo, masterSettleUpdate).catch(() => {});
        await dbModule.update('sauda_check_point', 'po_no', poNo, masterSettleUpdate).catch(() => {});
        if (saudaNo) {
          await dbModule.update('sauda_master', 'sauda_no', saudaNo, masterSettleUpdate).catch(() => {});
        }
      } else {
        await dbModule.upsert('sauda_check_point_deductions', payload, 'po_no');
      }

      // Ensure no stale localStorage keys remain; PostgreSQL is the sole source of truth
      try {
        localStorage.removeItem(`sauda_settled_${cleanKey}`);
        localStorage.removeItem(`sauda_settlement_${cleanKey}`);
        if (cleanSaudaKey) {
          localStorage.removeItem(`sauda_settled_${cleanSaudaKey}`);
          localStorage.removeItem(`sauda_settlement_${cleanSaudaKey}`);
        }
      } catch (_e) {}

      hasAutoSyncedRef.current = false;
      setIsSettled(true);
      setIsAutoSaved(true);
      setSettledAt(nowIso);
      setSettledBy('Operator');
      setApprovalLevel(approvalLevel || 'ADMIN');
      setSaveMessage("✓ Settlement record saved and locked into sauda_check_point_deductions!");

      if (onSaveSuccess) onSaveSuccess();
    } catch (err: any) {
      console.error("Error saving settlement:", err);
      setSaveMessage("Error saving record: " + (err.message || 'Database error'));
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div 
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleCloseModal();
        }
      }}
      className="fixed inset-0 z-[1000] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-in fade-in duration-150"
    >
      
      {/* Printable Slip Container */}
      <div className="hidden print:block fixed inset-0 bg-white text-black p-8 font-sans">
        <div className="border-b-2 border-black pb-3 mb-4 text-center">
          <h1 className="text-xl font-black uppercase tracking-wider">BIRLA JUTE MILLS - RAW JUTE DIVISION</h1>
          <h2 className="text-sm font-bold uppercase mt-1">EXTRA &amp; SHORT WEIGHT &amp; RATE SETTLEMENT VOUCHER</h2>
          <p className="text-xs text-gray-600">Table: sauda_check_point_deductions | Policy: 3% Sauda Contract Execution Exemption</p>
        </div>

        <div className="grid grid-cols-2 gap-4 text-xs border border-gray-300 p-3 rounded mb-4">
          <div>
            <p><strong>PO / Sauda No:</strong> {poNo}</p>
            <p><strong>Supplier:</strong> {supplierName}</p>
            <p><strong>Broker:</strong> {brokerName}</p>
            <p><strong>Sauda Date:</strong> {formatDisplayDate(saudaDate)}</p>
            <p><strong>Sauda Contract Quantity:</strong> {Math.round(contractMt * 1000).toLocaleString()} kg ({contractMt.toFixed(2)} MT / {saudaQtyQtl.toFixed(2)} Qtl)</p>
            <p><strong>Sauda Date Satta Rate:</strong> ₹{saudaDateSattaRate.toLocaleString()} / Quintal</p>
          </div>
          <div>
            <p><strong>Total Final Receipt Claim (Mill Inspection):</strong> {Math.round(totalFinalReceiptClaimMt * 1000).toLocaleString()} kg ({totalFinalReceiptClaimMt.toFixed(3)} MT / {totalFinalReceiptClaimQtl.toFixed(2)} Qtl) {isMultipleLorry ? (isGrossExcess ? (gradeWiseInspectionRows.length === 2 ? '(First Lorry Gross + 2nd Lorry Net)' : `(Lorries 1..${gradeWiseInspectionRows.length - 1} Net + Last Lorry Gross)`) : '(Lorries 1..N-1 Net + Last Lorry Gross)') : '(Single Lorry Gross Weight)'}</p>
            <p><strong>Last MR No:</strong> {lastMrNo}</p>
            <p><strong>Last MR Date:</strong> {formatDisplayDate(lastMrDate)}</p>
            <p><strong>Last MR Date Satta Rate:</strong> ₹{lastMrDateSattaRate.toLocaleString()} / Quintal</p>
            <p><strong>Rate Difference:</strong> ₹{rateDifference.toLocaleString()} {isGrossShort && isShortRateLowerOrEqual ? '(Final Rate ≤ Sauda Rate - No Deduction)' : ''}</p>
            <p><strong>3% Execution Exemption:</strong> {isGrossExcess ? (isSingleLorryExcess3PctEligible ? `${exemptionMt.toFixed(3)} MT (${exemptionQtl.toFixed(2)} Qtl / ${exemptionKg} KG)` : (!isMultipleLorry && excessMt >= 1.5 ? '0.00 MT (Not Applicable – Single Lorry Excess ≥ 1.5 MT)' : '0 kg (Not Applicable for Multi-Lorry Excess)')) : (isGrossShort && shortageMt >= 1.5 ? '0.00 MT (Not Applicable – Shortage ≥ 1.5 MT)' : `${exemptionMt.toFixed(2)} MT (${exemptionQtl.toFixed(2)} Qtl / ${exemptionKg} KG)`)}</p>
            <p><strong>Final Chargeable Short / Excess:</strong> {finalDeductibleQtyKg.toLocaleString()} kg ({finalDeductibleQtyMt.toFixed(3)} MT / {finalDeductibleQtyQtl.toFixed(2)} Qtl) {isGrossShort && shortageMt >= 1.5 ? '(Full Shortage Chargeable)' : (isGrossExcess && !isMultipleLorry && excessMt >= 1.5 ? '(Full Excess Chargeable)' : '')}</p>
          </div>
        </div>

        {/* Multi-MR Breakdown in Printable Slip */}
        <div className="mb-4">
          <h3 className="text-xs font-bold uppercase mb-1">Mill Inspection Final Receipt Claim Breakdown</h3>
          <table className="w-full text-xs border-collapse border border-gray-300">
            <thead>
              <tr className="bg-gray-100 font-bold">
                <th className="border p-1 text-left">MR No</th>
                <th className="border p-1 text-left">MR Date</th>
                <th className="border p-1 text-left">Grade</th>
                <th className="border p-1 text-left">Marka</th>
                <th className="border p-1 text-right">Bags</th>
                <th className="border p-1 text-right">Gross Wt</th>
                <th className="border p-1 text-right">Net Wt</th>
                <th className="border p-1 text-right">Final Claim</th>
                <th className="border p-1 text-right">Final Claim (Qtl)</th>
                <th className="border p-1 text-left">Basis</th>
              </tr>
            </thead>
            <tbody>
              {gradeWiseInspectionRows.map((r, idx) => (
                <tr key={idx}>
                  <td className="border p-1">{r.mrNo}</td>
                  <td className="border p-1">{r.mrDate}</td>
                  <td className="border p-1">{r.grade}</td>
                  <td className="border p-1">{r.marka}</td>
                  <td className="border p-1 text-right">{r.totalBags}</td>
                  <td className="border p-1 text-right">{Math.round(Number(r.grossWtMt || 0) * 1000).toLocaleString()} kg ({Number(r.grossWtMt || 0).toFixed(3)} MT)</td>
                  <td className="border p-1 text-right">{Math.round(Number(r.netWtMt || 0) * 1000).toLocaleString()} kg ({Number(r.netWtMt || 0).toFixed(3)} MT)</td>
                  <td className="border p-1 text-right font-bold">{Math.round(Number(r.finalReceiptWtMt || 0) * 1000).toLocaleString()} kg ({Number(r.finalReceiptWtMt).toFixed(3)} MT)</td>
                  <td className="border p-1 text-right">{Number(r.finalReceiptWtQtl).toFixed(2)} Qtl</td>
                  <td className="border p-1 text-xs">{r.weightBasis || 'Net'}</td>
                </tr>
              ))}
              <tr className="font-bold bg-gray-50">
                <td colSpan={4} className="border p-1 text-right uppercase">Total Final Receipt Claim:</td>
                <td className="border p-1 text-right">{gradeWiseInspectionRows.reduce((acc, r) => acc + (Number(r.totalBags) || 0), 0)}</td>
                <td className="border p-1 text-right">{Math.round(totalGrossClaimMt * 1000).toLocaleString()} kg ({totalGrossClaimMt.toFixed(3)} MT)</td>
                <td className="border p-1 text-right">{Math.round(totalNetClaimMt * 1000).toLocaleString()} kg ({totalNetClaimMt.toFixed(3)} MT)</td>
                <td className="border p-1 text-right font-bold">{Math.round(totalFinalReceiptClaimMt * 1000).toLocaleString()} kg ({totalFinalReceiptClaimMt.toFixed(3)} MT)</td>
                <td className="border p-1 text-right">{totalFinalReceiptClaimQtl.toFixed(2)} Qtl</td>
                <td className="border p-1"></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="border-2 border-black p-4 mb-4 bg-gray-50 text-center">
          <span className="text-xs font-bold uppercase text-gray-700 block">
            {policyStatusText.toUpperCase()} (CALCULATION FORMULA)
          </span>
          <span className="text-sm font-mono block my-1">
            {finalDeductibleQtyQtl.toFixed(2)} Quintal × ₹{applicableRate.toLocaleString()}/Quintal = 
          </span>
          <span className="text-2xl font-black block my-1">
            ₹{totalCalculatedAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </span>
          <p className="text-xs text-gray-700">
            Total Final Payable: <strong>₹{totalFinalPayable.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>
          </p>
        </div>

        <div className="text-xs text-gray-700 mb-6">
          <p><strong>Remarks:</strong> {remarks || `${policyStatusText} calculated.`}</p>
          <p><strong>Approved By:</strong> {settledBy || 'Operator'} | <strong>Approval Level:</strong> {approvalLevel}</p>
        </div>

        <div className="grid grid-cols-3 gap-4 text-center text-xs pt-8 border-t border-gray-300">
          <div><div className="border-t border-dashed border-gray-400 pt-1 font-bold">Prepared By</div></div>
          <div><div className="border-t border-dashed border-gray-400 pt-1 font-bold">Checked By</div></div>
          <div><div className="border-t border-dashed border-gray-400 pt-1 font-bold">Authorized Signatory</div></div>
        </div>
      </div>

      {/* Main Dialog Modal */}
      <div className="print:hidden bg-white w-full max-w-5xl rounded-xl shadow-2xl border border-slate-300 flex flex-col max-h-[92vh] overflow-hidden my-auto text-slate-900 font-sans">
        
        {/* Top Header */}
        <div className="px-4 py-2.5 bg-slate-950 text-white flex items-center justify-between border-b border-slate-800 select-none">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-md bg-amber-500/20 border border-amber-400/30 text-amber-300">
              <Scale className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xs sm:text-sm font-black uppercase tracking-wider text-white">
                  EXTRA &amp; SHORT WEIGHT &amp; RATE SETTLEMENT
                </h2>
                <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-amber-400 text-slate-950 uppercase tracking-tight">
                  sauda_check_point_deductions
                </span>
                {isSettled ? (
                  <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-emerald-500 text-white uppercase flex items-center gap-1">
                    <Check className="w-2.5 h-2.5" /> SAVED &amp; LOCKED
                  </span>
                ) : isAutoSaving ? (
                  <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-sky-500 text-white uppercase flex items-center gap-1">
                    <RefreshCw className="w-2.5 h-2.5 animate-spin" /> AUTO-SAVING...
                  </span>
                ) : isAutoSaved ? (
                  <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-emerald-500 text-white uppercase flex items-center gap-1">
                    <Check className="w-2.5 h-2.5" /> AUTO-SAVED REAL-TIME
                  </span>
                ) : null}
              </div>
              <p className="text-[10.5px] text-slate-300 flex flex-wrap items-center gap-x-2 mt-0.5 font-mono">
                <span>PO: <strong className="text-white">{poNo || saudaNo}</strong></span>
                <span className="text-slate-600">•</span>
                <span>Supplier: <strong className="text-slate-200">{supplierName}</strong></span>
                <span className="text-slate-600">•</span>
                <span>Broker: <strong className="text-slate-300">{brokerName}</strong></span>
                <span className="text-slate-600">•</span>
                <span className="text-emerald-300">
                  Policy: <strong>{isGrossExcess ? (isSingleLorryExcess3PctEligible ? '3% Single Lorry Excess Exemption (< 1.5 MT)' : (!isMultipleLorry && excessMt >= 1.5 ? 'Excess ≥ 1.5 MT (Full Chargeable)' : 'No 3% Tolerance on Excess')) : (isGrossShort && shortageMt >= 1.5 ? 'Shortage ≥ 1.5 MT (Full Chargeable)' : '3% Sauda Execution Exemption')}</strong>
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              title="Print Settlement Voucher"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <button
              onClick={handleCloseModal}
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
              title="Close popup"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5 bg-slate-50/70 text-xs">
          
          {/* Status Notice Banner when already settled */}
          {isSettled && (
            <div className="px-3.5 py-2 bg-emerald-950 text-emerald-100 border border-emerald-500/70 rounded-lg flex items-center justify-between gap-2 shadow-xs">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <span className="font-black uppercase text-[11px] text-emerald-300">
                    SETTLEMENT RECORD SAVED &amp; LOCKED
                  </span>
                  <span className="text-[10px] text-emerald-200/90 block">
                    Permanently stored in <code className="font-mono bg-emerald-900/60 px-1 py-0.2 rounded text-emerald-100">sauda_check_point_deductions</code>.
                  </span>
                </div>
              </div>
              <div className="text-right text-[10px] font-mono shrink-0 font-bold text-emerald-300">
                <span>Approved By: {settledBy || 'Operator'} ({approvalLevel})</span>
                {settledAt && <span className="block text-emerald-400/80">{formatDisplayDate(settledAt)}</span>}
              </div>
            </div>
          )}

          {/* Toast Notification */}
          {saveMessage && (
            <div className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-2 border shadow-xs ${
              saveMessage.startsWith('✓') 
                ? 'bg-emerald-50 text-emerald-900 border-emerald-300' 
                : 'bg-rose-50 text-rose-900 border-rose-300'
            }`}>
              {saveMessage.startsWith('✓') ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />}
              <span>{saveMessage}</span>
            </div>
          )}

          {/* SECTION 1: RECOMMENDED UI CALCULATION TRAIL & AUDIT DISPLAY */}
          <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-indigo-700" />
                <span className="font-black uppercase tracking-wider text-xs text-slate-800">
                  1. Extra &amp; Short Settlement Calculation Trail
                </span>
              </div>
              {isGrossShort ? (
                shortageMt >= 1.5 ? (
                  <span className="text-[9px] font-mono font-bold text-rose-900 bg-rose-50 border border-rose-300 px-2.5 py-0.5 rounded-full">
                    Shortage &ge; 1.5 MT – Full Shortage Chargeable (No 3% Tolerance)
                  </span>
                ) : isWithin3PctExemption ? (
                  <span className="text-[9px] font-mono font-bold text-emerald-900 bg-emerald-50 border border-emerald-300 px-2.5 py-0.5 rounded-full">
                    3% Sauda Execution Exemption Applied ({exemptionMt.toFixed(2)} MT / {exemptionKg} KG) – No Deduction
                  </span>
                ) : (
                  <span className="text-[9px] font-mono font-bold text-amber-900 bg-amber-50 border border-amber-300 px-2.5 py-0.5 rounded-full">
                    3% Sauda Execution Exemption ({exemptionMt.toFixed(2)} MT) Applied – Deducting Shortage Exceeding Tolerance
                  </span>
                )
              ) : isGrossExcess ? (
                isSingleLorryExcess3PctEligible ? (
                  isWithin3PctExemption ? (
                    <span className="text-[9px] font-mono font-bold text-emerald-900 bg-emerald-50 border border-emerald-300 px-2.5 py-0.5 rounded-full">
                      3% Single Lorry Excess Exemption Applied ({exemptionMt.toFixed(3)} MT / {exemptionKg} KG) – No Deduction
                    </span>
                  ) : (
                    <span className="text-[9px] font-mono font-bold text-purple-900 bg-purple-50 border border-purple-300 px-2.5 py-0.5 rounded-full">
                      3% Single Lorry Excess Exemption ({exemptionMt.toFixed(3)} MT / {exemptionKg} KG) Applied – Deducting Excess Over Tolerance ({finalDeductibleQtyKg.toLocaleString()} kg)
                    </span>
                  )
                ) : !isMultipleLorry && excessMt >= 1.5 ? (
                  <span className="text-[9px] font-mono font-bold text-rose-900 bg-rose-50 border border-rose-300 px-2.5 py-0.5 rounded-full">
                    Single Lorry Excess &ge; 1.5 MT – Full Excess Chargeable (No 3% Tolerance)
                  </span>
                ) : (
                  <span className="text-[9px] font-mono font-bold text-purple-900 bg-purple-50 border border-purple-300 px-2.5 py-0.5 rounded-full">
                    Excess Over Contract – No 3% Tolerance Applied ({finalDeductibleQtyKg.toLocaleString()} kg / {finalDeductibleQtyMt.toFixed(3)} MT)
                  </span>
                )
              ) : (
                <span className="text-[9px] font-mono font-bold text-emerald-900 bg-emerald-50 border border-emerald-300 px-2.5 py-0.5 rounded-full">
                  Exact Weight – No Deduction
                </span>
              )}
            </div>

            {/* Structured Table for the Recommended UI calculation display */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-[11px]">
              
              {/* Left Column: Contract, Claim, Short, Exemption */}
              <div className="bg-slate-50/80 rounded-lg p-2.5 border border-slate-200 space-y-1.5">
                <div className="flex justify-between items-center py-1 border-b border-slate-200/70">
                  <span className="text-slate-600 font-semibold">Sauda Contract Qty:</span>
                  {isSettled ? (
                    <span className="font-black text-slate-900">
                      {Math.round(contractMt * 1000).toLocaleString()} kg <span className="text-[9.5px] text-slate-600 font-semibold">({contractMt.toFixed(2)} MT / {saudaQtyQtl.toFixed(2)} Qtl)</span>
                    </span>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.01"
                        value={contractMtOverride !== null ? contractMtOverride : (contractMt > 0 ? contractMt : '')}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          setContractMtOverride(!isNaN(val) && val >= 0 ? val : 0);
                        }}
                        className="w-20 px-1.5 py-0.5 text-xs font-bold font-mono bg-white border border-indigo-300 rounded text-right focus:outline-none focus:ring-1 focus:ring-indigo-500 shadow-sm"
                        title="Edit Sauda Contract Quantity in MT"
                      />
                      <span className="font-black text-slate-900 text-xs">MT <span className="text-[9px] text-slate-500 font-normal">({Math.round(contractMt * 1000).toLocaleString()} kg / {saudaQtyQtl.toFixed(2)} Qtl)</span></span>
                    </div>
                  )}
                </div>

                <div className="flex justify-between items-start py-1 border-b border-slate-200/70">
                  <div>
                    <span className="text-indigo-900 font-semibold block">Total Final Receipt Claim:</span>
                    {isMultipleLorry ? (
                      <span className="text-[9px] text-indigo-700/80 font-sans block">
                        {isGrossExcess
                          ? (gradeWiseInspectionRows.length === 2
                              ? '(First Lorry Gross + 2nd Lorry Net)'
                              : `(Lorries 1..${gradeWiseInspectionRows.length - 1} Net + Last Lorry Gross)`)
                          : `(Lorries 1..${gradeWiseInspectionRows.length - 1} Net + Last Lorry Gross)`}
                      </span>
                    ) : (
                      <span className="text-[9px] text-slate-500 font-sans block">
                        (Single Lorry Gross Wt)
                      </span>
                    )}
                  </div>
                  <span className="font-black text-indigo-950 text-right">
                    {Math.round(totalFinalReceiptClaimMt * 1000).toLocaleString()} kg 
                    <span className="text-[9.5px] text-indigo-700 font-semibold block">({totalFinalReceiptClaimMt.toFixed(3)} MT / {totalFinalReceiptClaimQtl.toFixed(2)} Qtl)</span>
                  </span>
                </div>

                <div className="flex justify-between items-center py-1 border-b border-slate-200/70">
                  <span className={cn("font-semibold", isGrossShort ? "text-amber-800" : "text-purple-800")}>
                    {isGrossShort ? 'Gross Shortage:' : (isGrossExcess ? 'Excess Weight:' : 'Gross Variance:')}
                  </span>
                  <span className={cn("font-black", isGrossShort ? "text-amber-900" : "text-purple-900")}>
                    {Math.round(Math.abs(grossVarianceMt) * 1000).toLocaleString()} kg <span className="text-[9.5px] font-semibold">({Math.abs(grossVarianceMt).toFixed(3)} MT / {(Math.abs(grossVarianceMt) * 10).toFixed(2)} Qtl)</span>
                  </span>
                </div>

                <div className="flex justify-between items-center py-1 border-b border-slate-200/70 bg-emerald-50/60 px-1.5 rounded">
                  <span className="text-emerald-900 font-bold">3% Execution Exemption:</span>
                  {isGrossExcess ? (
                    isSingleLorryExcess3PctEligible ? (
                      <span className="font-black text-emerald-900">
                        {exemptionMt.toFixed(3)} MT <span className="text-[9px] text-emerald-700 font-normal">({exemptionQtl.toFixed(2)} Qtl / {exemptionKg} KG)</span>
                      </span>
                    ) : !isMultipleLorry && excessMt >= 1.5 ? (
                      <span className="font-black text-rose-800">
                        0.00 MT <span className="text-[9px] text-rose-700 font-normal">(Not Applied – Excess &ge; 1.5 MT)</span>
                      </span>
                    ) : (
                      <span className="font-black text-slate-700">
                        0 kg <span className="text-[9px] text-slate-600 font-normal">(Not Applied – Excess Policy)</span>
                      </span>
                    )
                  ) : isGrossShort && shortageMt >= 1.5 ? (
                    <span className="font-black text-rose-800">
                      0.00 MT <span className="text-[9px] text-rose-700 font-normal">(Not Applied – Shortage &ge; 1.5 MT)</span>
                    </span>
                  ) : (
                    <span className="font-black text-emerald-900">
                      {exemptionMt.toFixed(2)} MT <span className="text-[9px] text-emerald-700 font-normal">({exemptionQtl.toFixed(2)} Qtl / {exemptionKg} KG)</span>
                    </span>
                  )}
                </div>

                <div className={cn(
                  "flex justify-between items-center py-1.5 px-1.5 rounded font-black",
                  isWithin3PctExemption 
                    ? "bg-emerald-100 text-emerald-950 border border-emerald-300"
                    : isGrossExcess 
                      ? "bg-purple-100 text-purple-950 border border-purple-300" 
                      : (shortageMt >= 1.5 ? "bg-rose-100 text-rose-950 border border-rose-300" : "bg-amber-100 text-amber-950 border border-amber-300")
                )}>
                  <div>
                    <span>{isGrossExcess ? 'Final Deductible Excess:' : 'Chargeable Shortage:'}</span>
                    {isGrossShort && (
                      <span className="text-[9px] font-normal block">
                        {shortageMt >= 1.5 ? '(Full Shortage Chargeable)' : (finalDeductibleQtyMt > 0 ? '(Shortage Exceeding 3% Tolerance)' : '(Within 3% Tolerance)')}
                      </span>
                    )}
                    {isGrossExcess && !isMultipleLorry && (
                      <span className="text-[9px] font-normal block">
                        {excessMt >= 1.5 ? '(Full Excess Chargeable ≥ 1.5 MT)' : (finalDeductibleQtyMt > 0 ? '(Excess Exceeding 3% Tolerance)' : '(Within 3% Tolerance)')}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-right">
                    {finalDeductibleQtyKg.toLocaleString()} kg 
                    <span className="text-[9.5px] font-bold block">({finalDeductibleQtyMt.toFixed(3)} MT / {finalDeductibleQtyQtl.toFixed(2)} Qtl)</span>
                  </span>
                </div>
              </div>

              {/* Right Column: MRs, Satta Rates, Rate Difference, Final Deduction */}
              <div className="bg-slate-50/80 rounded-lg p-2.5 border border-slate-200 space-y-1.5">
                <div className="flex justify-between items-center py-1 border-b border-slate-200/70">
                  <span className="text-slate-600 font-semibold">Last MR No.:</span>
                  <span className="font-black text-indigo-900 bg-indigo-50 px-1.5 py-0.2 rounded border border-indigo-200">{lastMrNo || 'MR-001'}</span>
                </div>

                <div className="flex justify-between items-center py-1 border-b border-slate-200/70">
                  <span className="text-slate-600 font-semibold">Last MR Date:</span>
                  <span className="font-black text-slate-900">{formatDisplayDate(lastMrDate)}</span>
                </div>

                <div className="flex justify-between items-center py-1 border-b border-slate-200/70">
                  <span className="text-slate-600 font-semibold">Sauda Date Satta Rate ({formatDisplayDate(saudaDate)}):</span>
                  <span className="font-black text-slate-900">₹{saudaDateSattaRate.toLocaleString()} / Qtl</span>
                </div>

                <div className="flex justify-between items-center py-1 border-b border-slate-200/70">
                  <span className="text-slate-600 font-semibold">Last MR Date Satta Rate:</span>
                  <span className="font-black text-emerald-900">₹{lastMrDateSattaRate.toLocaleString()} / Qtl</span>
                </div>

                <div className="flex justify-between items-center py-1 border-b border-slate-200/70 bg-amber-50/60 px-1.5 rounded">
                  <div>
                    <span className="text-amber-900 font-bold block">
                      {isGrossShort
                        ? 'Rate Difference (Final MR − Sauda):'
                        : (isExcessApplicableForSauda ? 'Rate Difference (Applicable for Sauda):' : 'Rate Difference (|Sauda − Last MR|):')}
                    </span>
                    {isGrossShort && isShortRateLowerOrEqual && (
                      <span className="text-[9px] text-emerald-800 font-medium block">
                        (Final MR Rate ≤ Sauda Rate → ₹0 / Qtl)
                      </span>
                    )}
                  </div>
                  <span className="font-black text-amber-900">₹{rateDifference.toLocaleString()} / Qtl</span>
                </div>

                <div className="flex justify-between items-center py-1.5 px-1.5 bg-slate-900 text-white rounded font-black">
                  <span className="text-amber-300">{isGrossExcess ? 'Total Excess Deduction:' : 'Total Short Deduction:'}</span>
                  <span className="text-xs text-white">₹ {totalCalculatedAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              </div>

            </div>

            {/* Formula Audit Box */}
            <div className="bg-gradient-to-r from-amber-50 via-indigo-50 to-emerald-50 p-2 rounded-lg border border-indigo-200/80 text-[10.5px] font-mono flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                <span>📐</span>
                <span>Formula: </span>
                <code className="bg-white px-2 py-0.5 rounded border border-indigo-300 font-mono text-[10px] text-slate-900">
                  {finalDeductibleQtyQtl.toFixed(2)} Qtl × ₹{applicableRate.toLocaleString()}/Qtl = ₹{totalCalculatedAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </code>
              </div>
              <div className="text-[10px] font-bold text-slate-700">
                Status: <span className="font-black text-indigo-900 uppercase">{policyStatusText}</span>
              </div>
            </div>
          </div>

          {/* SECTION 2: MILL INSPECTION MULTI-MR & GRADE-WISE CLAIM BREAKDOWN TABLE */}
          <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs space-y-2">
            <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                <span className="font-black uppercase tracking-wider text-xs text-slate-800">
                  2. Mill Inspection Final Receipt Claim (Grade-Wise Multi-MR Breakdown)
                </span>
              </div>
              <div className="flex items-center gap-1 font-mono text-[10px] text-slate-600">
                <span className="font-bold text-slate-700">MRs Linked:</span>
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-950 font-black border border-emerald-300">
                  {arrivalNumbersString}
                </span>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse font-mono text-[10.5px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-y border-slate-200 text-[9px] uppercase font-bold">
                    <th className="py-1.5 px-2">MR No</th>
                    <th className="py-1.5 px-2">MR Date</th>
                    <th className="py-1.5 px-2">Grade</th>
                    <th className="py-1.5 px-2">Marka</th>
                    <th className="py-1.5 px-2">Crop Year</th>
                    <th className="py-1.5 px-2 text-right">Bags</th>
                    <th className="py-1.5 px-2 text-right">Gross Weight</th>
                    <th className="py-1.5 px-2 text-right">Net Weight</th>
                    <th className="py-1.5 px-2 text-right text-indigo-950">Final Claim</th>
                    <th className="py-1.5 px-2 text-right">Final Claim (Qtl)</th>
                    <th className="py-1.5 px-2 text-right">Sauda Satta Rate</th>
                    <th className="py-1.5 px-2 text-right">MR Satta Rate</th>
                    <th className="py-1.5 px-2 text-right text-amber-800">Rate Diff</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gradeWiseInspectionRows.map((gRow, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/80">
                      <td className="py-1.5 px-2 font-bold text-indigo-900">{gRow.mrNo}</td>
                      <td className="py-1.5 px-2 font-bold text-emerald-900">{gRow.mrDate}</td>
                      <td className="py-1.5 px-2 font-bold text-slate-900">{gRow.grade}</td>
                      <td className="py-1.5 px-2 text-slate-600">{gRow.marka}</td>
                      <td className="py-1.5 px-2 text-slate-600">{gRow.cropYear}</td>
                      <td className="py-1.5 px-2 text-right text-slate-800">{gRow.totalBags}</td>
                      <td className="py-1.5 px-2 text-right text-slate-700">
                        <span className="font-bold text-slate-900">{Math.round(Number(gRow.grossWtMt || 0) * 1000).toLocaleString()} kg</span>
                        <span className="block text-[9px] text-slate-500">({Number(gRow.grossWtMt || 0).toFixed(3)} MT)</span>
                      </td>
                      <td className="py-1.5 px-2 text-right text-slate-700">
                        <span className="font-bold text-slate-900">{Math.round(Number(gRow.netWtMt || 0) * 1000).toLocaleString()} kg</span>
                        <span className="block text-[9px] text-slate-500">({Number(gRow.netWtMt || 0).toFixed(3)} MT)</span>
                      </td>
                      <td className="py-1.5 px-2 text-right font-black text-indigo-950 bg-indigo-50/50">
                        <span>{Math.round(Number(gRow.finalReceiptWtMt || 0) * 1000).toLocaleString()} kg</span>
                        <span className="block text-[9px] text-indigo-700 font-semibold">({Number(gRow.finalReceiptWtMt).toFixed(3)} MT)</span>
                        {isMultipleLorry ? (
                          isGrossExcess ? (
                            gradeWiseInspectionRows.length === 2 ? (
                              idx === 0 ? (
                                <span className="mt-0.5 inline-block text-[8px] bg-amber-200 text-amber-950 px-1 py-0.2 rounded font-bold">Gross (First Lorry)</span>
                              ) : (
                                <span className="mt-0.5 inline-block text-[8px] bg-slate-200 text-slate-800 px-1 py-0.2 rounded font-bold">Net (Last Lorry)</span>
                              )
                            ) : gRow.isLastLorry ? (
                              <span className="mt-0.5 inline-block text-[8px] bg-amber-200 text-amber-950 px-1 py-0.2 rounded font-bold">Gross (Last Lorry)</span>
                            ) : (
                              <span className="mt-0.5 inline-block text-[8px] bg-slate-200 text-slate-800 px-1 py-0.2 rounded font-bold">Net</span>
                            )
                          ) : (
                            gRow.isLastLorry ? (
                              <span className="mt-0.5 inline-block text-[8px] bg-amber-200 text-amber-950 px-1 py-0.2 rounded font-bold">Gross (Last Lorry)</span>
                            ) : (
                              <span className="mt-0.5 inline-block text-[8px] bg-slate-200 text-slate-800 px-1 py-0.2 rounded font-bold">Net</span>
                            )
                          )
                        ) : (
                          <span className="mt-0.5 inline-block text-[8px] bg-amber-200 text-amber-950 px-1 py-0.2 rounded font-bold">
                            Gross (Single Lorry)
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-right font-bold text-slate-900">{Number(gRow.finalReceiptWtQtl).toFixed(2)} Qtl</td>
                      <td className="py-1.5 px-2 text-right text-slate-700">₹{Number(gRow.saudaRateQtl).toLocaleString()} / Qtl</td>
                      <td className="py-1.5 px-2 text-right text-slate-700">₹{Number(gRow.mrSattaRateQtl).toLocaleString()} / Qtl</td>
                      <td className="py-1.5 px-2 text-right font-bold text-amber-700">₹{Number(gRow.rateDiffQtl).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100/90 font-black border-t-2 border-slate-300 text-[10.5px]">
                    <td colSpan={5} className="py-1.5 px-2 text-right uppercase text-slate-700">Total Summed Final Receipt Claim:</td>
                    <td className="py-1.5 px-2 text-right">{gradeWiseInspectionRows.reduce((acc, r) => acc + (Number(r.totalBags) || 0), 0)}</td>
                    <td className="py-1.5 px-2 text-right text-slate-800">
                      {Math.round(totalGrossClaimMt * 1000).toLocaleString()} kg
                      <span className="block text-[9px] text-slate-500 font-normal">({totalGrossClaimMt.toFixed(3)} MT)</span>
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-800">
                      {Math.round(totalNetClaimMt * 1000).toLocaleString()} kg
                      <span className="block text-[9px] text-slate-500 font-normal">({totalNetClaimMt.toFixed(3)} MT)</span>
                    </td>
                    <td className="py-1.5 px-2 text-right text-indigo-950 font-black bg-indigo-100/60">
                      {Math.round(totalFinalReceiptClaimMt * 1000).toLocaleString()} kg
                      <span className="block text-[9px] text-indigo-800 font-semibold">({totalFinalReceiptClaimMt.toFixed(3)} MT)</span>
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-900 font-black">{totalFinalReceiptClaimQtl.toFixed(2)} Qtl</td>
                    <td colSpan={3} className="py-1.5 px-2 text-right text-[9.5px] text-slate-500 font-semibold italic">Sum of all MR Final Claims</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* SECTION 3: DEDUCTION RATE BASIS OPTIONS */}
          <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-indigo-700" />
                <h3 className="font-black uppercase tracking-wider text-xs text-slate-800">
                  3. Deduction Rate Basis Configuration
                </h3>
              </div>
              <div className="text-[10px] font-mono text-slate-500">
                Active Basis: <strong className="text-indigo-950 font-black uppercase">{applicableRateLabel}</strong>
              </div>
            </div>

            {/* Rate Basis Mode Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 font-mono">
              
              {/* 1. Rate Difference (Policy Default) */}
              <div
                onClick={() => !isSettled && setSelectedRateMode('rate_difference')}
                className={cn(
                  "p-2.5 rounded-lg border text-left transition-all relative",
                  isSettled ? "cursor-default" : "cursor-pointer hover:border-indigo-400 hover:shadow-xs",
                  selectedRateMode === 'rate_difference'
                    ? "bg-indigo-50/90 border-indigo-500 ring-2 ring-indigo-500/20"
                    : "bg-slate-50 border-slate-200"
                )}
              >
                <div className="flex items-start justify-between">
                  <span className="text-[8.5px] font-black uppercase text-indigo-900">
                    1. Rate Difference
                  </span>
                  <span className="text-[7.5px] font-bold bg-indigo-200/70 text-indigo-950 px-1 rounded">
                    POLICY DEFAULT
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className="text-sm font-black text-indigo-950">₹{rateDifference.toLocaleString()}</span>
                  <span className="text-[8.5px] text-slate-500">/ Qtl</span>
                </div>
                <p className="text-[8px] text-slate-600 mt-1 leading-tight">
                  {isGrossShort
                    ? (isShortRateLowerOrEqual
                        ? `Final MR (₹${lastMrDateSattaRate}) ≤ Sauda (₹${saudaDateSattaRate}) → No Deduction`
                        : `Final MR Date (₹${lastMrDateSattaRate}) − Sauda Date (₹${saudaDateSattaRate}) = ₹${rateDifference}/Qtl`)
                    : (isExcessApplicableForSauda
                        ? `Last MR (₹${lastMrDateSattaRate}) ≥ Sauda (₹${saudaDateSattaRate}) → Applicable for Sauda`
                        : `|Sauda Date (₹${saudaDateSattaRate}) − Last MR Date (₹${lastMrDateSattaRate})|`)}
                </p>
              </div>

              {/* 2. Last MR Date Satta Rate */}
              <div
                onClick={() => !isSettled && setSelectedRateMode('last_mr_satta')}
                className={cn(
                  "p-2.5 rounded-lg border text-left transition-all relative",
                  isSettled ? "cursor-default" : "cursor-pointer hover:border-indigo-400 hover:shadow-xs",
                  selectedRateMode === 'last_mr_satta'
                    ? "bg-indigo-50/90 border-indigo-500 ring-2 ring-indigo-500/20"
                    : "bg-slate-50 border-slate-200"
                )}
              >
                <span className="text-[8.5px] font-black uppercase text-slate-700 block">
                  2. Last MR Date Satta Rate
                </span>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className="text-sm font-black text-emerald-900">₹{lastMrDateSattaRate.toLocaleString()}</span>
                  <span className="text-[8.5px] text-slate-500">/ Qtl</span>
                </div>
                <p className="text-[8px] text-slate-600 mt-1 leading-tight">
                  On {formatDisplayDate(lastMrDate)} ({lastMrNo})
                </p>
              </div>

              {/* 3. Sauda Date Satta Base Rate */}
              <div
                onClick={() => !isSettled && setSelectedRateMode('sauda_satta')}
                className={cn(
                  "p-2.5 rounded-lg border text-left transition-all relative",
                  isSettled ? "cursor-default" : "cursor-pointer hover:border-indigo-400 hover:shadow-xs",
                  selectedRateMode === 'sauda_satta'
                    ? "bg-indigo-50/90 border-indigo-500 ring-2 ring-indigo-500/20"
                    : "bg-slate-50 border-slate-200"
                )}
              >
                <span className="text-[8.5px] font-black uppercase text-slate-700 block">
                  3. Sauda Date Satta Rate
                </span>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className="text-sm font-black text-slate-900">₹{saudaDateSattaRate.toLocaleString()}</span>
                  <span className="text-[8.5px] text-slate-500">/ Qtl</span>
                </div>
                <p className="text-[8px] text-slate-600 mt-1 leading-tight">
                  On {formatDisplayDate(saudaDate)} (P.O Date)
                </p>
              </div>

              {/* 4. Custom Rate */}
              <div
                onClick={() => !isSettled && setSelectedRateMode('custom')}
                className={cn(
                  "p-2.5 rounded-lg border text-left transition-all relative",
                  isSettled ? "cursor-default" : "cursor-pointer hover:border-indigo-400 hover:shadow-xs",
                  selectedRateMode === 'custom'
                    ? "bg-indigo-50/90 border-indigo-500 ring-2 ring-indigo-500/20"
                    : "bg-slate-50 border-slate-200"
                )}
              >
                <span className="text-[8.5px] font-black uppercase text-slate-700 block">
                  4. Custom Rate Override
                </span>
                <div className="mt-1 flex items-center gap-1">
                  <span className="text-[11px] font-bold text-slate-600">₹</span>
                  <input
                    type="number"
                    step="1"
                    disabled={isSettled}
                    value={customRateInput || ''}
                    onChange={(e) => {
                      setSelectedRateMode('custom');
                      setCustomRateInput(parseFloat(e.target.value) || 0);
                    }}
                    placeholder="0"
                    className="w-full bg-white border border-slate-300 rounded px-1.5 py-0.5 text-xs font-black text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                  <span className="text-[8.5px] text-slate-500">{isGrossExcess ? '/kg' : '/Qtl'}</span>
                </div>
                <p className="text-[8px] text-slate-600 mt-1 leading-tight">
                  Manual rate override
                </p>
              </div>

            </div>

            {/* Remarks & Approval Level Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-xs pt-1">
              <div className="sm:col-span-2 flex flex-col">
                <label className="text-[9px] font-black uppercase text-slate-600 mb-0.5">
                  Settlement Remarks / Audit Notes
                </label>
                <input
                  type="text"
                  disabled={isSettled}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder={isGrossExcess
                    ? `${policyStatusText}: Excess ${finalDeductibleQtyKg.toLocaleString()} kg (${finalDeductibleQtyMt.toFixed(3)} MT) × ₹${applicableRate} = ₹${totalCalculatedAmount.toLocaleString()}.`
                    : `${policyStatusText}: Deductible ${finalDeductibleQtyQtl.toFixed(2)} Qtl at ₹${applicableRate}/Qtl.`}
                  className="bg-white border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-sans disabled:bg-slate-100 disabled:text-slate-500"
                />
              </div>

              <div className="flex flex-col">
                <label className="text-[9px] font-black uppercase text-slate-600 mb-0.5">
                  Approval Level
                </label>
                <select
                  disabled={isSettled}
                  value={approvalLevel}
                  onChange={(e) => setApprovalLevel(e.target.value)}
                  className="bg-white border border-slate-300 rounded px-2 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  <option value="ADMIN">ADMIN (System Administrator)</option>
                  <option value="L5_OFFICER">L5 OFFICER (Authorizer)</option>
                  <option value="MILL_MANAGER">MILL MANAGER</option>
                  <option value="GENERAL_MANAGER">GENERAL MANAGER</option>
                </select>
              </div>
            </div>

          </div>

          {/* TOTAL BANNER */}
          <div className="bg-slate-950 text-white p-3.5 rounded-xl border border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-md">
            <div>
              <span className="text-[9.5px] font-bold uppercase text-amber-400 block tracking-wider">
                {isWithin3PctExemption 
                  ? 'Within 3% Exemption – No Deduction (₹0.00)' 
                  : isExcessApplicableForSauda && totalCalculatedAmount === 0
                    ? 'Applicable for Sauda – No Deduction (₹0.00)'
                    : (isGrossExcess ? 'Total Excess Weight Deduction Amount' : 'Total Short Weight Deduction Amount')}
              </span>
              
              <div className="flex items-center gap-2.5 mt-0.5">
                <span className="text-xl sm:text-2xl font-black font-mono text-white">
                  ₹ {totalCalculatedAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className={cn(
                  "px-2.5 py-0.5 rounded text-[9px] font-black uppercase tracking-tight",
                  isWithin3PctExemption ? "bg-emerald-600 text-white" : (isGrossExcess ? "bg-purple-600 text-white" : "bg-amber-600 text-white")
                )}>
                  {policyStatusText}
                </span>
              </div>

              <div className="text-[10.5px] text-amber-200 font-mono mt-0.5">
                Calculation: <strong>{finalDeductibleQtyQtl.toFixed(2)} Quintal</strong> × <strong>₹{applicableRate.toLocaleString()} / Quintal</strong> = <strong>₹{totalCalculatedAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 px-4 py-2 rounded-lg text-right font-mono min-w-[220px]">
              <span className="text-[8.5px] font-bold uppercase text-slate-400 block">
                Total Final Payable
              </span>
              <span className="text-lg font-black text-emerald-400 block">
                ₹ {totalFinalPayable.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <span className="text-[9px] text-slate-400">
                Sauda Material Value: ₹{existingSaudaAmount.toLocaleString()}
              </span>
            </div>
          </div>

        </div>

        {/* Modal Footer */}
        <div className="px-4 py-2.5 bg-slate-100 border-t border-slate-200 flex items-center justify-between select-none">
          <div className="text-[10.5px] text-slate-600 font-mono flex items-center gap-1.5">
            <span
              className={cn(
                "w-2 h-2 rounded-full inline-block",
                isSettled || isAutoSaved ? "bg-emerald-600" : isAutoSaving ? "bg-sky-500 animate-pulse" : "bg-amber-500"
              )}
            ></span>
            <span>
              {isSettled
                ? 'Record finalized and locked in sauda_check_point_deductions table'
                : isAutoSaving
                ? 'Auto-saving calculation to sauda_check_point_deductions table...'
                : isAutoSaved
                ? 'Auto-saved in real time to sauda_check_point_deductions table'
                : 'Ready to auto-save calculation to sauda_check_point_deductions'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {isSettled ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const confirmUnlock = window.confirm(
                      `⚠️ Unlock Settlement for Revision?\n\nThis will allow adjusting the deduction rate basis, custom rate, or audit remarks for PO #${poNo}.\n\nDo you want to unlock?`
                    );
                    if (confirmUnlock) {
                      setIsSettled(false);
                      setSaveMessage("⚠️ Record unlocked. Changes will auto-save in real time to sauda_check_point_deductions.");
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  title="Unlock to revise rate mode, remarks, or calculation"
                >
                  <Unlock className="w-3.5 h-3.5 text-amber-700" /> Revise / Unlock
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-600" /> Print Voucher
                </button>
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold transition cursor-pointer shadow-xs"
                >
                  Close
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-600" /> Print Voucher
                </button>
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition cursor-pointer shadow-2xs"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleSaveSettlement}
                  disabled={isSaving}
                  className={cn(
                    "px-4 py-1.5 rounded-lg text-white text-xs font-black shadow-md transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50",
                    isWithin3PctExemption ? "bg-emerald-600 hover:bg-emerald-700" : (isGrossExcess ? "bg-purple-700 hover:bg-purple-800" : "bg-amber-600 hover:bg-amber-700")
                  )}
                >
                  <Save className="w-3.5 h-3.5" />
                  {isSaving ? 'Locking...' : 'Save & Lock Settlement'}
                </button>
              </>
            )}
          </div>
        </div>

      </div>
    </div>
  );
};

export default ExcessShortSettlementModal;
