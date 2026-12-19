import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { dbModule } from '../../services/dbModule';
import { useLiveAutoRefresh } from '../../hooks/useLiveAutoRefresh';
import { enforceEditOrDeletePermission, canEditSettledMr } from '../../lib/permissions';
import {
  SettledMrRegistry,
  fetchSettledMrRegistry,
  enforceSettledMrEditPermission
} from '../../lib/settledMrLock';
import {
  PremiumRemarksAckPayload,
  normalizePoKeyForAck,
  resolvePoPremiumRemarks
} from '../common/PremiumRemarksAckModal';
import { formatIndianCurrency, calculate93PctPaidAmount } from '../../lib/utils';
import { setCachedSattaDiffs, setActivePoItemsGlobal } from '../../services/sattaCalculation';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { 
  PaymentMaster, 
  PaymentDetailColumn, 
  emptyDetailColumn, 
  initialMaster 
} from '../../types/payment.types';
import { 
  getColAmount,
  getColDeduction,
  getColSettPct,
  getColSettRate,
  getColQtyQtl,
  parseGridOrItems, 
  findMatchedPoItem, 
  mapItemsToDetailCols, 
  isMrAlreadyProcessed, 
  isPoEligibleForPayment,
  annotatePosWithMaterialMismatchStatus,
  getLinkedMrsForPo,
  calculateNetPaidAmountAfterDeductions,
  resolvePaymentDeductionsForPoAndMr
} from '../../utils/paymentCalculations';
import {
  areMrNumbersEqual,
  extractFinalArrivalMrNo,
  extractInspectionMrNo,
  extractRecordMrNo,
  getCanonicalMrCompareKey,
  isValidFinalMrNo,
  normalizeFinalMrNo
} from '../../lib/mrNumberUtils';
import {
  arePoNumbersExactMatch,
  buildExactPoQueryVariants,
  evaluateMrMaterialMismatchStatus,
  evaluateMrPaymentEligibility,
  findExactMatchingPo,
  MATERIAL_MISMATCH_BLOCK_MESSAGE,
  MrContractualRelationship,
  MrMaterialMismatchEvaluation,
  MrPaymentEligibilityResult,
  normalizePoCanonical,
  normalizePoExact,
  resolveMrContractualRelationship
} from '../../lib/contractRelationshipEngine';

export function usePaymentData(onSaveSuccess?: () => void) {
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [showSuccessAnim, setShowSuccessAnim] = useState(false);

  const [paymentList, setPaymentList] = useState<PaymentMaster[]>([]);
  const [verifiedArrivals, setVerifiedArrivals] = useState<any[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [saudaCheckPoints, setSaudaCheckPoints] = useState<any[]>([]);
  const [materialMismatchRows, setMaterialMismatchRows] = useState<any[]>([]);
  const [rawFinalArrivals, setRawFinalArrivals] = useState<any[]>([]);
  const [rawMillInspections, setRawMillInspections] = useState<any[]>([]);
  const [scpDetailsList, setScpDetailsList] = useState<any[]>([]);
  const [miDetailsList, setMiDetailsList] = useState<any[]>([]);
  const [returnLorriesList, setReturnLorriesList] = useState<any[]>([]);
  
  const [selectedPoNo, setSelectedPoNo] = useState<string>('');
  const [selectedPoData, setSelectedPoData] = useState<any>(null);
  const [activePoItems, setActivePoItems] = useState<any[]>([]);
  const [selectedMrNo, setSelectedMrNo] = useState<string>('');
  const [isEdit, setIsEdit] = useState(false);
  const [originalVoucherNo, setOriginalVoucherNo] = useState<string>('');

  useEffect(() => {
    setActivePoItemsGlobal(activePoItems);
  }, [activePoItems]);

  // Async sequence guard to prevent stale API responses from overwriting newer PO/MR selections
  const selectionSeqRef = useRef<number>(0);

  // Settled MR lock registry + Premium Remarks acknowledgment popup state
  const [settledMrRegistry, setSettledMrRegistry] = useState<SettledMrRegistry>(() => ({
    settledMrSet: new Set<string>(),
    settledTempToMrMap: new Map<string, string>(),
    isSettled: () => ({ isSettled: false, settledMrNo: '' }),
  }));
  const [premiumAckInfo, setPremiumAckInfo] = useState<PremiumRemarksAckPayload | null>(null);
  const acknowledgedPremiumPoKeysRef = useRef<Set<string>>(new Set());
  const pendingSaveAfterAckRef = useRef<boolean>(false);

  const resetPremiumAckSession = useCallback(() => {
    acknowledgedPremiumPoKeysRef.current.clear();
    pendingSaveAfterAckRef.current = false;
    setPremiumAckInfo(null);
  }, []);

  const promptPremiumRemarksIfNeeded = useCallback(async (params: {
    poNo?: string;
    mrNo?: string;
    poData?: any;
    poItems?: any[];
    fromSave?: boolean;
  }): Promise<boolean> => {
    const cleanPo = String(params.poNo || '').trim();
    const poKey = normalizePoKeyForAck(cleanPo);
    if (!poKey) return false;
    if (acknowledgedPremiumPoKeysRef.current.has(poKey)) return false;

    const payload = await resolvePoPremiumRemarks({
      poNo: cleanPo,
      mrNo: params.mrNo,
      poData: params.poData,
      poItems: params.poItems,
      saudaCheckPoints,
      purchaseOrders,
    });
    if (!payload) return false;

    pendingSaveAfterAckRef.current = Boolean(params.fromSave);
    setPremiumAckInfo(payload);
    return true;
  }, [saudaCheckPoints, purchaseOrders]);

  const cancelPremiumAck = useCallback(() => {
    pendingSaveAfterAckRef.current = false;
    setPremiumAckInfo(null);
  }, []);

  const [masterData, setMasterData] = useState<PaymentMaster>(initialMaster());
  const [detailCols, setDetailCols] = useState<PaymentDetailColumn[]>([
    emptyDetailColumn(1), emptyDetailColumn(2), emptyDetailColumn(3), emptyDetailColumn(4)
  ]);

  const [gradeMasterList, setGradeMasterList] = useState<any[]>([]);
  const [agencyMasterList, setAgencyMasterList] = useState<any[]>([]);
  const [markaMasterList, setMarkaMasterList] = useState<any[]>([]);
  const [areaMasterList, setAreaMasterList] = useState<any[]>([]);
  const [sattaDiffsList, setSattaDiffsList] = useState<any[]>([]);

  // Pre-index paid MR numbers and paid PO numbers in O(N) using STRICT exact/canonical keys ONLY (no suffix collisions)
  const { paidMrSet, paidPoSet, arrivalsByExactPoMap } = useMemo(() => {
    const mrSet = new Set<string>();
    const poSet = new Set<string>();
    const currVoucher = isEdit && masterData.voucher_no ? String(masterData.voucher_no).trim().toUpperCase() : '';

    for (const p of paymentList) {
      if (currVoucher && String(p.voucher_no || '').trim().toUpperCase() === currVoucher) continue;
      const st = String(p.status || '').toLowerCase().trim();
      if (st === 'cancelled' || st === 'rejected' || st === 'reversed') continue;

      const pMr = extractRecordMrNo(p);
      if (pMr) {
        mrSet.add(pMr);
        const ck = getCanonicalMrCompareKey(pMr);
        if (ck) mrSet.add(ck);
      }

      const pPoExact = normalizePoExact(p.po_no);
      const pPoCanon = normalizePoCanonical(p.po_no);
      if (pPoExact) poSet.add(pPoExact);
      if (pPoCanon) poSet.add(pPoCanon);
    }

    // Pre-index verifiedArrivals strictly by exact/canonical PO keys (NO suffix-only indexing!)
    const byPoMap = new Map<string, any[]>();
    const addToMap = (key: string, arr: any) => {
      if (!key) return;
      let list = byPoMap.get(key);
      if (!list) {
        list = [];
        byPoMap.set(key, list);
      }
      if (!list.includes(arr)) list.push(arr);
    };

    for (const arr of verifiedArrivals) {
      const cands = [
        arr.po_no,
        arr.mill_po_no,
        arr.contract_po_no,
        arr.sauda_no,
        arr.po_contract,
        arr.return_po_no
      ];
      for (const raw of cands) {
        if (!raw) continue;
        const exact = normalizePoExact(raw);
        const canon = normalizePoCanonical(raw);
        if (exact) addToMap(exact, arr);
        if (canon && canon !== exact) addToMap(canon, arr);
      }
    }

    return { paidMrSet: mrSet, paidPoSet: poSet, arrivalsByExactPoMap: byPoMap };
  }, [paymentList, verifiedArrivals, isEdit, masterData.voucher_no]);

  // Layer 2: Precompute MR-level Material Mismatch status map (strictly per-MR, exact PO match)
  const mrMismatchMap = useMemo(() => {
    const map = new Map<string, MrMaterialMismatchEvaluation>();
    if (verifiedArrivals.length === 0) return map;

    const scpByPo = new Map<string, any>();
    for (const scp of saudaCheckPoints) {
      const k = normalizePoCanonical(scp?.po_no || scp?.contract_po_no || scp?.ptf_no);
      if (k && !scpByPo.has(k)) scpByPo.set(k, scp);
    }

    const scpDetailsByPo = new Map<string, any[]>();
    for (const d of scpDetailsList) {
      const k = normalizePoCanonical(d?.po_no);
      if (!k) continue;
      const list = scpDetailsByPo.get(k) || [];
      list.push(d);
      scpDetailsByPo.set(k, list);
    }

    const miByMr = new Map<string, any>();
    for (const mi of rawMillInspections) {
      const mr = getCanonicalMrCompareKey(extractInspectionMrNo(mi));
      if (mr && !miByMr.has(mr)) miByMr.set(mr, mi);
    }

    const miDetailsByMr = new Map<string, any[]>();
    for (const d of miDetailsList) {
      const mr = getCanonicalMrCompareKey(d?.mr_no);
      if (!mr) continue;
      const list = miDetailsByMr.get(mr) || [];
      list.push(d);
      miDetailsByMr.set(mr, list);
    }

    for (const arr of verifiedArrivals) {
      const mrNo = extractRecordMrNo(arr);
      const mrKey = getCanonicalMrCompareKey(mrNo);
      if (!mrNo || !mrKey) continue;

      const miRec = miByMr.get(mrKey) || (arr.source_module === 'material_inspection' ? arr : null);
      const poNo = normalizePoExact(miRec?.po_no || miRec?.mill_po_no || arr.po_no || arr.mill_po_no);
      const poCanon = normalizePoCanonical(poNo);
      if (!poCanon) continue;

      const scpRec = scpByPo.get(poCanon) || null;
      const evalRes = evaluateMrMaterialMismatchStatus({
        poNo,
        mrNo,
        materialMismatches: materialMismatchRows,
        saudaCheckPoint: scpRec,
        saudaDetails: scpDetailsByPo.get(poCanon) || [],
        millInspection: miRec,
        millInspectionDetails: miDetailsByMr.get(mrKey) || [],
      });
      map.set(mrKey, evalRes);
      map.set(mrNo, evalRes);
    }

    return map;
  }, [verifiedArrivals, saudaCheckPoints, scpDetailsList, rawMillInspections, miDetailsList, materialMismatchRows]);

  const isPoEligibleForPaymentLocal = useCallback((po: any): boolean => {
    if (!po) return false;
    const isReturnLorryPo = Boolean(po.is_return_lorry || po.source_table === 'return_lorry' || String(po.status || '').toUpperCase() === 'RETURN_LORRY');
    const isMaterialMismatchApprovedPo = Boolean(po.material_mismatch_approved === true);
    if (po.material_mismatch_pending === true && !isMaterialMismatchApprovedPo) return false;

    const statusStr = String(po.status || '').toLowerCase().trim();
    const passMismatchStr = String(po.pass_mismatch || po.pass_status || po.mismatch_status || po.quality_status || '').toUpperCase().trim();

    const isCompleted = isReturnLorryPo || isMaterialMismatchApprovedPo || (
      statusStr === 'completed' ||
      statusStr === 'closed' ||
      statusStr === 'final' ||
      statusStr === 'moved_to_final' ||
      statusStr === 'settled' ||
      statusStr === 'active' ||
      Boolean(po.ptf_no && String(po.ptf_no).trim() && String(po.ptf_no).trim() !== 'N/A')
    );

    let isPass = isReturnLorryPo || isMaterialMismatchApprovedPo;
    if (passMismatchStr === 'PASS') isPass = true;
    else if (po.mismatch_cleared === true || String(po.mismatch_cleared) === 'true') isPass = true;
    else if (po.satta_dispute_approved === true || String(po.satta_dispute_approved) === 'true') isPass = true;
    else if (statusStr === 'final' || statusStr === 'moved_to_final' || statusStr === 'completed' || statusStr === 'settled') isPass = true;
    else if (po.ptf_no && String(po.ptf_no).trim() && String(po.ptf_no).trim() !== 'N/A') isPass = true;
    else if (statusStr !== 'mismatch' && statusStr !== 'dispute' && po.mismatch_cleared !== false) isPass = true;

    if (!isCompleted || !isPass) return false;

    const exactPo = normalizePoExact(po.po_no || po.new_po_no || po.ptf_no || po.sauda_no || po.contract_po_no);
    const canonPo = normalizePoCanonical(exactPo);
    if (!canonPo) return false;

    const linkedMrs =
      arrivalsByExactPoMap.get(exactPo) ||
      arrivalsByExactPoMap.get(canonPo) ||
      [];

    if (linkedMrs.length > 0) {
      // Eligible if at least one unpaid MR exists on this PO
      return linkedMrs.some((mr: any) => {
        const mrKey = getCanonicalMrCompareKey(extractRecordMrNo(mr));
        return mrKey && !paidMrSet.has(mrKey);
      });
    }

    if (paidPoSet.has(exactPo) || paidPoSet.has(canonPo)) {
      return false;
    }

    return true;
  }, [arrivalsByExactPoMap, paidMrSet, paidPoSet]);

  const findMatchingPo = useCallback((targetPoNo: string, poArray: any[]) => {
    return findExactMatchingPo(targetPoNo, poArray) || null;
  }, []);

  const availableArrivals = useMemo(() => {
    return verifiedArrivals.filter(arr => {
      const mrKey = getCanonicalMrCompareKey(extractRecordMrNo(arr));
      if (!mrKey) return false;
      return !paidMrSet.has(mrKey);
    });
  }, [verifiedArrivals, paidMrSet]);

  const eligiblePos = useMemo(() => {
    return purchaseOrders.filter(po => isPoEligibleForPaymentLocal(po));
  }, [purchaseOrders, isPoEligibleForPaymentLocal]);

  // Layer 1 + 2 + 3: Live contractual relationship & payment eligibility for currently selected MR
  const activeMrRelationship: MrContractualRelationship | null = useMemo(() => {
    const activeMr = normalizeFinalMrNo(selectedMrNo || masterData.mr_no);
    if (!activeMr) return null;
    const explicitRec = verifiedArrivals.find(a => areMrNumbersEqual(extractRecordMrNo(a), activeMr));
    return resolveMrContractualRelationship({
      mrNo: activeMr,
      finalArrivals: rawFinalArrivals,
      millInspections: rawMillInspections,
      purchaseOrders,
      saudaCheckPoints,
      returnLorries: returnLorriesList,
      explicitRecord: explicitRec,
    });
  }, [selectedMrNo, masterData.mr_no, verifiedArrivals, rawFinalArrivals, rawMillInspections, purchaseOrders, saudaCheckPoints, returnLorriesList]);

  const activeMrEligibility: MrPaymentEligibilityResult | null = useMemo(() => {
    const activeMr = normalizeFinalMrNo(selectedMrNo || masterData.mr_no);
    if (!activeMr) return null;
    const activePo = normalizePoExact(
      activeMrRelationship?.authoritativePoNo || selectedPoNo || masterData.po_no
    );
    const mrKey = getCanonicalMrCompareKey(activeMr);
    const mismatchEvaluation: MrMaterialMismatchEvaluation =
      mrMismatchMap.get(mrKey) ||
      mrMismatchMap.get(activeMr) || {
        poNo: activePo,
        mrNo: activeMr,
        hasMismatch: false,
        isResolved: false,
        isUnresolved: false,
        status: 'none',
        mismatchId: activePo ? `MIS-${activePo}-${activeMr}` : '',
        mismatchReasons: [],
      };
    const paidCheck = isMrAlreadyProcessed(
      activeMr,
      paymentList,
      isEdit ? masterData.voucher_no : undefined,
      activePo
    );
    const isOriginalPoInEligibleList = Boolean(
      activePo && eligiblePos.some(p => arePoNumbersExactMatch(p.po_no || p.ptf_no || p.sauda_no, activePo))
    );
    return evaluateMrPaymentEligibility({
      poNo: activePo,
      mrNo: activeMr,
      relationship: activeMrRelationship,
      mismatchEvaluation,
      isAlreadyPaid: paidCheck.isPaid,
      paidVoucherNo: paidCheck.paidPayment?.voucher_no,
      isOriginalPoInEligibleList,
    });
  }, [selectedMrNo, masterData.mr_no, masterData.po_no, masterData.voucher_no, selectedPoNo, activeMrRelationship, mrMismatchMap, paymentList, isEdit, eligiblePos]);

  const initPage = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      let gData: any[] = [];
      let agData: any[] = [];
      let mDataList: any[] = [];
      let aData: any[] = [];
      let payData: any[] = [];
      let poList: any[] = [];
      let scpList: any[] = [];
      let arrList: any[] = [];
      let returnLorries: any[] = [];
      let materialMismatchList: any[] = [];

      if (supabase) {
        // Execute all queries in a single parallel batch for fast loading
        const [
          gRes,
          agRes,
          mRes,
          aRes,
          sattaRes,
          pRes,
          pdRes,
          poRes,
          scpRes,
          faRes,
          miRes,
          mimRes,
          rlRes,
          mmRes,
          scpDetailsRes,
          miDetailsRes
        ] = await Promise.all([
          supabase.from('grade_master').select('*').then(r => r.data || [], () => []),
          supabase.from('agency_master').select('*').then(r => r.data || [], () => []),
          supabase.from('marka_master').select('*').then(r => r.data || [], () => []),
          supabase.from('area_master').select('*').then(r => r.data || [], () => []),
          supabase.from('satta_differentials').select('*').then(r => r.data || [], () => []),
          supabase.from('payment_master').select('*').order('created_at', { ascending: false }).then(r => r.data || [], () => []),
          supabase.from('payment_details').select('*').then(r => r.data || [], () => []),
          supabase.from('purchase_master').select('*').order('created_at', { ascending: false }).then(r => r.data || [], () => []),
          supabase.from('sauda_check_point').select('*').then(r => r.data || [], () => []),
          supabase.from('final_arrival').select('*').order('created_at', { ascending: false }).then(r => r.data || [], () => []),
          supabase.from('material_inspection').select('*').order('created_at', { ascending: false }).then(r => r.data || [], () => []),
          supabase.from('mill_inspection_master').select('*').order('created_at', { ascending: false }).then(r => r.data || [], () => []),
          supabase.from('return_lorry').select('*').then(r => r.data || [], () => []),
          supabase.from('material_mismatch').select('*').then(r => r.data || [], () => []),
          supabase.from('sauda_check_point_details').select('*').then(r => r.data || [], () => []),
          supabase.from('material_inspection_details').select('*').then(r => r.data || [], () => [])
        ]);

        gData = gRes;
        agData = agRes;
        mDataList = mRes;
        aData = aRes;
        payData = pRes;
        poList = poRes;
        scpList = scpRes;
        returnLorries = rlRes;
        materialMismatchList = mmRes;

        setRawFinalArrivals(faRes || []);
        setRawMillInspections([...(miRes || []), ...(mimRes || [])]);
        setMaterialMismatchRows(mmRes || []);
        setScpDetailsList(scpDetailsRes || []);
        setMiDetailsList(miDetailsRes || []);
        setReturnLorriesList(rlRes || []);

        if (sattaRes && sattaRes.length > 0) {
          setSattaDiffsList(sattaRes);
          setCachedSattaDiffs(sattaRes);
        }

        if (pdRes && pdRes.length > 0) {
          const detailsMap = new Map<string, any[]>();
          pdRes.forEach((d: any) => {
            const keys = [
              d.voucher_no,
              d.payment_id,
              d.master_id,
              d.mr_no
            ]
              .map(k => String(k || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
              .filter(Boolean);

            keys.forEach(key => {
              const list = detailsMap.get(key) || [];
              if (!list.includes(d)) list.push(d);
              detailsMap.set(key, list);
            });
          });

          payData = payData.map((p: any) => {
            const vKey = String(p.voucher_no || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
            const idKey = String(p.payment_id || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
            const mrKey = String(p.mr_no || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

            let details: any[] = p.details || [];
            if (details.length === 0) {
              if (vKey && detailsMap.has(vKey)) {
                details = detailsMap.get(vKey)!;
              } else if (idKey && detailsMap.has(idKey)) {
                details = detailsMap.get(idKey)!;
              } else if (mrKey && detailsMap.has(mrKey)) {
                details = detailsMap.get(mrKey)!;
              }
            }
            return details.length > 0 ? { ...p, details } : p;
          });
        }

        const combinedMap = new Map<string, any>();

        // Strictly key verified arrivals by Final M.R. No. (final_arrival.final_arrival_no / material_inspection.mr_no — never AR...)
        (faRes || []).forEach((item: any) => {
          const key = extractFinalArrivalMrNo(item);
          if (key) {
            const existing = combinedMap.get(key) || {};
            combinedMap.set(key, {
              ...existing,
              ...item,
              mr_no: key,
              final_arrival_no: key,
              arrival_no: key,
              supplier: item.supplier || item.supplier_name || item.party_name || existing.supplier,
              broker: item.broker || item.broker_name || existing.broker,
              po_no: item.po_no || item.mill_po_no || existing.po_no,
              source_module: 'final_arrival'
            });
          }
        });

        (mimRes || []).forEach((item: any) => {
          const key = extractInspectionMrNo(item);
          if (key) {
            const existing = combinedMap.get(key) || {};
            combinedMap.set(key, {
              ...existing,
              ...item,
              mr_no: key,
              final_arrival_no: existing.final_arrival_no || key,
              arrival_no: key,
              supplier: item.supplier_name || item.supplier || existing.supplier,
              broker: item.broker_name || item.broker || existing.broker,
              po_no: item.po_no || item.mill_po_no || existing.po_no,
              source_module: 'mill_inspection_master'
            });
          }
        });

        (miRes || []).forEach((item: any) => {
          const key = extractInspectionMrNo(item);
          if (key) {
            const existing = combinedMap.get(key) || {};
            combinedMap.set(key, {
              ...existing,
              ...item,
              mr_no: key,
              final_arrival_no: existing.final_arrival_no || key,
              arrival_no: key,
              supplier: item.supplier_name || item.supplier || existing.supplier,
              broker: item.broker_name || item.broker || existing.broker,
              po_no: item.po_no || item.mill_po_no || existing.po_no,
              source_module: 'material_inspection'
            });
          }
        });

        arrList = Array.from(combinedMap.values());
      }

      const rlByMrMap = new Map<string, any>();
      (returnLorries || []).forEach((rl: any) => {
        const mrKey = extractRecordMrNo(rl);
        if (mrKey) rlByMrMap.set(mrKey, rl);
      });

      const combinedPoMap = new Map<string, any>();
      (poList || []).forEach((p: any) => {
        const k = normalizePoCanonical(p.po_no || p.contract_po_no || p.ptf_no) || String(p.po_no || p.contract_po_no || p.ptf_no || '').trim().toUpperCase();
        if (k) combinedPoMap.set(k, { ...p, source_table: 'purchase_master' });
      });
      (scpList || []).forEach((s: any) => {
        const k = normalizePoCanonical(s.po_no || s.contract_po_no || s.ptf_no || s.sauda_no) || String(s.po_no || s.contract_po_no || s.ptf_no || s.sauda_no || '').trim().toUpperCase();
        if (k) {
          const existing = combinedPoMap.get(k) || {};
          const existingStatus = String(existing.status || '').toLowerCase().trim();
          const scpStatus = String(s.status || '').toLowerCase().trim();
          const mergedStatus = existingStatus && existingStatus !== 'temp' && (!scpStatus || scpStatus === 'temp')
            ? existing.status
            : (s.status || existing.status);
          combinedPoMap.set(k, {
            ...existing,
            ...s,
            po_no: s.po_no || existing.po_no,
            ptf_no: s.ptf_no || existing.ptf_no,
            contract_po_no: s.contract_po_no || existing.contract_po_no || existing.po_no,
            remarks: (s.remarks && String(s.remarks).trim()) ? s.remarks : (existing.remarks || ''),
            status: mergedStatus,
            source_table: 'sauda_check_point'
          });
        }
      });
      (returnLorries || []).forEach((rl: any) => {
        const newPoKey = normalizePoCanonical(rl.new_po_no || rl.po_no) || String(rl.new_po_no || rl.po_no || '').trim().toUpperCase();
        if (newPoKey) {
          combinedPoMap.set(newPoKey, {
            ...rl,
            po_no: rl.new_po_no || rl.po_no,
            contract_po_no: rl.reference_po_no || rl.po_no,
            is_return_lorry: true,
            source_table: 'return_lorry'
          });
        }
      });
      annotatePosWithMaterialMismatchStatus(combinedPoMap, materialMismatchList, arrList);
      const combinedPos = Array.from(combinedPoMap.values());

      setPaymentList(payData);
      setPurchaseOrders(combinedPos);
      setSaudaCheckPoints([...scpList, ...(returnLorries || [])]);

      const verified = (arrList || [])
        .filter(item => {
          const status = String(item.status || '').toLowerCase();
          return status !== 'cancelled' && status !== 'rejected';
        })
        .map(item => {
          const mrKey = extractRecordMrNo(item);
          const matchedRl = mrKey ? rlByMrMap.get(mrKey) : null;
          if (matchedRl) {
            return {
              ...item,
              is_return_lorry: true,
              return_po_no: matchedRl.new_po_no || matchedRl.po_no,
              reference_po_no: matchedRl.reference_po_no || item.po_no,
              po_no: matchedRl.new_po_no || matchedRl.po_no
            };
          }
          if (item.return_po_no) {
            return {
              ...item,
              is_return_lorry: true,
              reference_po_no: item.reference_po_no || item.po_no,
              po_no: item.return_po_no
            };
          }
          return item;
        });
      setVerifiedArrivals(verified);

      setGradeMasterList(gData);
      setAgencyMasterList(agData);
      setMarkaMasterList(mDataList);
      setAreaMasterList(aData);

      const settledReg = await fetchSettledMrRegistry().catch(() => null);
      if (settledReg) setSettledMrRegistry(settledReg);
    } catch (e) {
      console.error("PaymentModule init error:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useLiveAutoRefresh(initPage, [], {
    tables: [
      'payment_master',
      'payment_details',
      'm_r_settlement',
      'final_arrival',
      'material_inspection',
      'material_inspection_details',
      'mill_inspection_master',
      'mill_inspection_detail',
      'mill_inspection_deduction',
      'temporary_material_received',
      'sauda_check_point',
      'sauda_check_point_deductions',
      'purchase_master',
      'purchase_detail_master',
      'return_lorry',
      'return_lorry_details',
      'material_mismatch',
      'satta_differentials'
    ]
  });

  const getPoItemDetails = async (po: any): Promise<any[]> => {
    if (!po) return [];
    const parsed = parseGridOrItems(po.items || po.grid_details);
    const hasParsedContent = parsed.some(it => it.grade || it.grade_name || it.grade_code || it.agency || it.agency_name || it.agency_code);
    const extractRawRate = (it: any) => Number(it?.rate_qntl || it?.rate_per_mt || it?.rate_mt || it?.rate || it?.rs || it?.b_rate || 0);
    const hasPositiveRates = (rows: any[]) => Array.isArray(rows) && rows.some(it => extractRawRate(it) > 0);

    const rawCandidates = [
      po.po_no,
      po.new_po_no,
      po.ptf_no,
      po.contract_po_no,
      po.reference_po_no,
      po.sauda_no
    ].filter(Boolean);

    const variantSet = new Set<string>();
    const canonicalSet = new Set<string>();
    for (const raw of rawCandidates) {
      buildExactPoQueryVariants(raw).forEach(v => variantSet.add(v));
      const c = normalizePoCanonical(raw);
      if (c) canonicalSet.add(c);
    }
    const candidateKeys = Array.from(variantSet);
    const canonicalTargets = Array.from(canonicalSet);

    const matchesPoRow = (rowPoNo: any) => {
      if (!rowPoNo) return false;
      const rowCanon = normalizePoCanonical(rowPoNo);
      if (rowCanon && canonicalTargets.includes(rowCanon)) return true;
      return candidateKeys.some(k => arePoNumbersExactMatch(rowPoNo, k));
    };

    const isReturnLorryPo = Boolean(
      po.is_return_lorry ||
      po.source_table === 'return_lorry' ||
      String(po.po_type || '').toLowerCase() === 'return lorry' ||
      String(po.status || '').toUpperCase() === 'RETURN_LORRY'
    );

    let itemsToEnrich: any[] = [];

    if (isReturnLorryPo) {
      if (hasParsedContent && hasPositiveRates(parsed)) {
        itemsToEnrich = parsed;
      } else if (supabase && candidateKeys.length > 0) {
        try {
          const { data: rld } = await supabase
            .from('return_lorry_details')
            .select('*')
            .in('return_po_no', candidateKeys)
            .order('srl_no', { ascending: true });
          if (rld && rld.length > 0) {
            itemsToEnrich = rld;
          }
        } catch (err) {
          console.warn("Failed to fetch return_lorry_details:", err);
        }
      }
      if (itemsToEnrich.length === 0 && hasParsedContent) {
        itemsToEnrich = parsed;
      }
    }

    if (itemsToEnrich.length === 0 && candidateKeys.length > 0) {
      let scpdRows: any[] = [];
      let pdmRows: any[] = [];

      // Seed from already-loaded scpDetailsList immediately
      if (scpDetailsList && scpDetailsList.length > 0) {
        scpdRows = scpDetailsList.filter((d: any) => matchesPoRow(d.po_no));
      }

      try {
        if (supabase) {
          const [pdmInRes, scpdInRes] = await Promise.all([
            supabase
              .from('purchase_detail_master')
              .select('*')
              .in('po_no', candidateKeys)
              .order('srl_no', { ascending: true })
              .then(r => r.data || [], () => []),
            scpdRows.length === 0
              ? supabase
                  .from('sauda_check_point_details')
                  .select('*')
                  .in('po_no', candidateKeys)
                  .order('srl_no', { ascending: true })
                  .then(r => r.data || [], () => [])
              : Promise.resolve(scpdRows)
          ]);

          if (pdmInRes.length > 0) pdmRows = pdmInRes;
          if (scpdRows.length === 0 && scpdInRes.length > 0) scpdRows = scpdInRes;

          // Case-insensitive fallback if exact .in() missed due to casing or (PTF) variation
          if (scpdRows.length === 0 && pdmRows.length === 0 && canonicalTargets.length > 0) {
            const targetBase = canonicalTargets[0];
            const [pdmIlike, scpdIlike] = await Promise.all([
              supabase.from('purchase_detail_master').select('*').ilike('po_no', targetBase).order('srl_no', { ascending: true }).then(r => r.data || [], () => []),
              supabase.from('sauda_check_point_details').select('*').ilike('po_no', targetBase).order('srl_no', { ascending: true }).then(r => r.data || [], () => [])
            ]);
            if (pdmIlike.length > 0) pdmRows = pdmIlike;
            if (scpdIlike.length > 0) scpdRows = scpdIlike;
          }
        }

        if (pdmRows.length === 0 && scpdRows.length === 0) {
          const [allScp, allPdm] = await Promise.all([
            dbModule.fetchAll('sauda_check_point_details').catch(() => []),
            dbModule.fetchAll('purchase_detail_master').catch(() => [])
          ]);
          scpdRows = (allScp || []).filter((d: any) => matchesPoRow(d.po_no));
          pdmRows = (allPdm || []).filter((d: any) => matchesPoRow(d.po_no));
        }

        const preferScp = Boolean(
          po.source_table === 'sauda_check_point' ||
          String(po.status || '').toLowerCase() === 'temp' ||
          String(po.po_no || '').toUpperCase().includes('(PTF)') ||
          (scpdRows.length > 0 && hasPositiveRates(scpdRows) && !hasPositiveRates(pdmRows))
        );

        if (preferScp && scpdRows.length > 0 && (hasPositiveRates(scpdRows) || !hasPositiveRates(pdmRows))) {
          itemsToEnrich = scpdRows;
        } else if (pdmRows.length > 0 && (hasPositiveRates(pdmRows) || !hasPositiveRates(scpdRows))) {
          itemsToEnrich = pdmRows;
        } else if (scpdRows.length > 0) {
          itemsToEnrich = scpdRows;
        }

        // Check sauda_quality_details via sauda_master only if neither detail table returned rows
        if (itemsToEnrich.length === 0 && supabase) {
          const saudaSearchKeys = Array.from(new Set([
            String(po.sauda_no || '').trim().replace(/^#/, ''),
            String(po.contract_po_no || po.reference_po_no || '').trim().replace(/^#/, ''),
            String(po.po_no || '').trim().replace(/^#/, '')
          ].filter(Boolean)));
          for (const sKey of saudaSearchKeys) {
            const { data: sMaster } = await supabase
              .from('sauda_master')
              .select('sauda_id')
              .or(`sauda_no.eq."${sKey}",session.eq."${sKey}"`)
              .limit(1)
              .maybeSingle();
            if (sMaster?.sauda_id) {
              const { data: sqd } = await supabase
                .from('sauda_quality_details')
                .select('*')
                .eq('sauda_id', sMaster.sauda_id);
              if (sqd && sqd.length > 0) {
                itemsToEnrich = sqd.map((it: any, idx: number) => ({
                  ...it,
                  srl_no: it.srl_no || idx + 1,
                  grade_code: it.quality || it.grade_code,
                  grade_name: it.quality || it.grade_name,
                  rate_qntl: Number(it.rs || it.rate || 0),
                  rate: Number(it.rs || it.rate || 0)
                }));
                break;
              }
            }
          }
        }
      } catch (e) {
        console.warn("Failed to fetch PO details:", e);
      }
    }

    if (itemsToEnrich.length === 0 && hasParsedContent) {
      itemsToEnrich = parsed;
    }

    itemsToEnrich = [...itemsToEnrich].sort((a: any, b: any) => (Number(a.srl_no || a.srl || 0) - Number(b.srl_no || b.srl || 0)));

    let gList = gradeMasterList;
    let agList = agencyMasterList;
    let mList = markaMasterList;
    if ((gList.length === 0 || agList.length === 0 || mList.length === 0) && supabase) {
      try {
        const [gData, agData, mData] = await Promise.all([
          supabase.from('grade_master').select('*').then(r => r.data || [], () => []),
          supabase.from('agency_master').select('*').then(r => r.data || [], () => []),
          supabase.from('marka_master').select('*').then(r => r.data || [], () => [])
        ]);
        if (gData.length > 0) { gList = gData; setGradeMasterList(gData); }
        if (agData.length > 0) { agList = agData; setAgencyMasterList(agData); }
        if (mData.length > 0) { mList = mData; setMarkaMasterList(mData); }
      } catch (err) {
        console.warn("Failed to load masters in getPoItemDetails:", err);
      }
    }

    return itemsToEnrich.map(item => {
      let gradeName = item.grade_name || item.grade || '';
      if (!gradeName && item.grade_code && gList.length > 0) {
        const match = gList.find(g => String(g.grade_code || g.code || g.id || '').trim().toUpperCase() === String(item.grade_code).trim().toUpperCase());
        if (match) gradeName = match.grade_name || match.name || '';
      }

      let agencyName = item.agency_name || item.agency || '';
      if (!agencyName && item.agency_code && agList.length > 0) {
        const match = agList.find(a => String(a.agency_code || a.code || a.id || '').trim().toUpperCase() === String(item.agency_code).trim().toUpperCase());
        if (match) agencyName = match.agency_name || match.name || '';
      }

      let markaName = item.marka_name || item.marka_crop || item.marka || '';
      if (!markaName && item.marka_code && mList.length > 0) {
        const match = mList.find(m => String(m.marka_code || m.code || m.id || '').trim().toUpperCase() === String(item.marka_code).trim().toUpperCase());
        if (match) markaName = match.marka_name || match.name || '';
      }

      const rateVal = Number(item.rate_qntl || item.rate_per_mt || item.rate_mt || item.rate || item.rs || item.b_rate || 0);

      return {
        ...item,
        grade_name: gradeName || item.grade_code,
        agency_name: agencyName || item.agency_code,
        marka_name: markaName || item.marka_code || '',
        rate_qntl: rateVal,
        rate_per_mt: rateVal,
        rate: rateVal
      };
    });
  };

  const handlePoSelection = async (poNo: string) => {
    const reqId = ++selectionSeqRef.current;
    setSelectedPoNo(poNo);
    setErrorMessage('');
    if (!poNo) {
      setSelectedPoData(null);
      return;
    }

    const po = findExactMatchingPo(poNo, purchaseOrders) || findExactMatchingPo(poNo, saudaCheckPoints);
    if (po) {
      setSelectedPoData(po);

      let gList = gradeMasterList;
      let agList = agencyMasterList;
      let aList = areaMasterList;
      let mList = markaMasterList;

      if (gList.length === 0 || agList.length === 0) {
        if (supabase) {
          const [gData, agData, mData, aData] = await Promise.all([
            supabase.from('grade_master').select('*').then(r => r.data || [], () => []),
            supabase.from('agency_master').select('*').then(r => r.data || [], () => []),
            supabase.from('marka_master').select('*').then(r => r.data || [], () => []),
            supabase.from('area_master').select('*').then(r => r.data || [], () => [])
          ]);
          if (reqId !== selectionSeqRef.current) return;
          if (gData.length > 0) { gList = gData; setGradeMasterList(gData); }
          if (agData.length > 0) { agList = agData; setAgencyMasterList(agData); }
          if (aData.length > 0) { aList = aData; setAreaMasterList(aData); }
          if (mData.length > 0) { mList = mData; setMarkaMasterList(mData); }
        }
      }

      const poItems = await getPoItemDetails(po);
      if (reqId !== selectionSeqRef.current) return;
      setActivePoItems(poItems);
      setActivePoItemsGlobal(poItems);

      let cols = mapItemsToDetailCols(poItems, Number(po.b_rate || po.rate_qntl || 0), po, {
        gradeMasters: gList,
        agencyMasters: agList,
        areaMasters: aList,
        markaMasters: mList
      });

      cols = cols.map(c => ({
        ...c,
        po_items: poItems,
        all_cols: cols
      }));

      const totalColAmt = cols.reduce((sum, c) => sum + getColAmount(c, sattaDiffsList, poItems), 0);
      const grossVal = Math.round(Number(po.total_amount || po.total_amt || po.contract_value || totalColAmt || 0));

      const deductions = await resolvePaymentDeductionsForPoAndMr({
        po,
        poNo: po.po_no || poNo,
        cols,
        saudaCheckPoints,
        purchaseOrders,
        verifiedArrivals
      });
      if (reqId !== selectionSeqRef.current) return;

      const defaultPaid = grossVal > 0
        ? calculateNetPaidAmountAfterDeductions(
            grossVal,
            deductions.deliveryClaim,
            deductions.totalDeductionsAndPenalties,
            deductions.extraAndShort
          )
        : 0;

      setMasterData(prev => ({
        ...prev,
        po_no: po.po_no || poNo,
        po_date: po.po_date || po.s_date || po.created_at || '',
        po_type: po.po_type || 'Standard',
        supplier: po.supplier || po.party_name || '',
        party_name: po.party_name || po.supplier || '',
        broker: po.broker || po.broker_name || '',
        rate_qntl: Number(po.b_rate || po.rate_qntl || 0),
        total_amount: grossVal > 0 ? grossVal : 0,
        payable_amt: grossVal > 0 ? grossVal : 0,
        summary_delivery_claim: deductions.deliveryClaim,
        summary_deduction_amount: deductions.totalDeductionsAndPenalties,
        summary_deduction_type: deductions.deductionSummaryText,
        val_ex_short: deductions.extraAndShort,
        paid_amount: grossVal > 0 ? defaultPaid : 0,
      }));

      setDetailCols(cols);

      // Automatically find matching unpaid (and preferably non-mismatched) M.R from strictly exact linked arrivals
      const linkedMrs = getLinkedMrsForPo(poNo, verifiedArrivals);
      const unpaidLinkedMrs = linkedMrs.filter(a => {
        const { isPaid } = isMrAlreadyProcessed(a, paymentList, isEdit ? masterData.voucher_no : undefined, poNo);
        return !isPaid;
      });
      const matchingArrival =
        unpaidLinkedMrs.find(a => {
          const mk = getCanonicalMrCompareKey(extractRecordMrNo(a));
          return !mrMismatchMap.get(mk)?.isUnresolved;
        }) ||
        unpaidLinkedMrs[0] ||
        linkedMrs[0];

      if (matchingArrival && !selectedMrNo) {
        const nextMr = extractRecordMrNo(matchingArrival);
        if (nextMr) handleMrSelection(nextMr, po);
      } else if (selectedMrNo) {
        const isCurrentPaid = isMrAlreadyProcessed(selectedMrNo, paymentList, isEdit ? masterData.voucher_no : undefined, poNo).isPaid;
        const isCurrentLinked = linkedMrs.some(a => areMrNumbersEqual(extractRecordMrNo(a), selectedMrNo));
        if (isCurrentPaid || !isCurrentLinked) {
          if (matchingArrival) {
            const nextMr = extractRecordMrNo(matchingArrival);
            if (nextMr) handleMrSelection(nextMr, po);
          } else {
            setSelectedMrNo('');
            setMasterData(prev => ({ ...prev, mr_no: '', arrival_no: '', lorry_number: '' }));
          }
        }
      } else if (matchingArrival) {
        const nextMr = extractRecordMrNo(matchingArrival);
        if (nextMr) handleMrSelection(nextMr, po);
      }

      if (!matchingArrival) {
        await promptPremiumRemarksIfNeeded({
          poNo: po.po_no || poNo,
          mrNo: selectedMrNo,
          poData: po,
          poItems: [...poItems, ...cols],
        });
      }
    }
  };

  const handleMrSelection = async (mrNo: string, overridePo?: any) => {
    const reqId = ++selectionSeqRef.current;
    setSelectedMrNo(mrNo);
    setErrorMessage('');
    if (!mrNo) {
      setMasterData(prev => ({ ...prev, mr_no: '', arrival_no: '', lorry_number: '' }));
      return;
    }

    const checkPaid = isMrAlreadyProcessed(mrNo, paymentList, isEdit ? masterData.voucher_no : undefined, selectedPoNo);
    if (checkPaid.isPaid && checkPaid.paidPayment) {
      const p = checkPaid.paidPayment;
      setErrorMessage(`Payment has already been processed for M.R. ${mrNo} against P.O. ${p.po_no || selectedPoNo || 'N/A'} (Voucher No: ${p.voucher_no}). This M.R. cannot be selected again.`);
      setSelectedMrNo('');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    let arrival = verifiedArrivals.find(a => areMrNumbersEqual(extractRecordMrNo(a), mrNo));

    // Fallback if not found in verifiedArrivals (strictly match mr_no, never arrival_no)
    if (!arrival && supabase) {
      try {
        const cleanMr = mrNo.trim().toUpperCase();
        const mrNum = cleanMr.startsWith('MR') ? cleanMr.replace(/^MR[-_ ]?/i, '') : '';
        const candidateKeys = Array.from(new Set([
          cleanMr,
          mrNum ? `MR${mrNum}` : '',
          mrNum ? `MR0${mrNum}` : '',
          mrNum ? `MR00${mrNum}` : ''
        ].filter(Boolean)));
        for (const k of candidateKeys) {
          const { data: miLive } = await supabase
            .from('material_inspection')
            .select('*')
            .eq('mr_no', k)
            .limit(1)
            .maybeSingle();
          if (miLive) {
            arrival = {
              ...miLive,
              mr_no: miLive.mr_no || k,
              arrival_no: miLive.arrival_no || '',
              supplier: miLive.supplier_name || miLive.supplier,
              broker: miLive.broker_name || miLive.broker,
              po_no: miLive.po_no || miLive.mill_po_no,
              source_module: 'material_inspection'
            };
            break;
          }
        }
      } catch (err) {
        console.warn("Live inspection lookup fallback error:", err);
      }
    }

    if (reqId !== selectionSeqRef.current) return;

    if (arrival) {
      // Layer 1: Resolve authoritative PO from relational records — NEVER substitute another PO via substring matching!
      const rel = resolveMrContractualRelationship({
        mrNo,
        finalArrivals: rawFinalArrivals,
        millInspections: rawMillInspections,
        purchaseOrders,
        saudaCheckPoints,
        returnLorries: returnLorriesList,
        explicitRecord: arrival,
      });

      const rawPoNo = normalizePoExact(rel.authoritativePoNo || arrival.po_no || arrival.mill_po_no);

      // Only accept overridePo if it matches the MR's authoritative PO exactly (preventing cross-PO contamination)
      const validOverridePo =
        overridePo && rawPoNo && arePoNumbersExactMatch(overridePo.po_no || overridePo.ptf_no || overridePo.contract_po_no, rawPoNo)
          ? overridePo
          : null;

      const matchedPo =
        validOverridePo ||
        (rawPoNo ? findExactMatchingPo(rawPoNo, purchaseOrders) : null) ||
        (rawPoNo ? findExactMatchingPo(rawPoNo, saudaCheckPoints) : null);

      const poNo = matchedPo ? (matchedPo.po_no || matchedPo.ptf_no || rawPoNo) : rawPoNo;

      // Always retain the MR's exact original PO — never clear or substitute a different PO
      setSelectedPoNo(poNo);
      setSelectedPoData(matchedPo || null);

      // Clear stale MR-specific fields immediately before async detail fetches complete
      setMasterData(prev => ({
        ...prev,
        mr_no: extractRecordMrNo(arrival) || normalizeFinalMrNo(mrNo),
        po_no: poNo,
        supplier: arrival.supplier || matchedPo?.supplier || '',
        party_name: arrival.supplier || matchedPo?.supplier || '',
        broker: arrival.broker || matchedPo?.broker || '',
        lorry_number: arrival.lorry_number || arrival.vehicle_no || '',
        arrival_no: extractRecordMrNo(arrival) || normalizeFinalMrNo(mrNo),
        arrival_date: arrival.date || '',
        total_amount: 0,
        payable_amt: 0,
        paid_amount: 0,
        net_amt: 0,
        summary_delivery_claim: 0,
        summary_deduction_amount: 0,
        summary_deduction_type: '',
        val_ex_short: 0,
      }));

      const po = matchedPo;

      let gList = gradeMasterList;
      let agList = agencyMasterList;
      let aList = areaMasterList;
      let mList = markaMasterList;

      if (gList.length === 0 || agList.length === 0) {
        if (supabase) {
          const [gData, agData, mData, aData] = await Promise.all([
            supabase.from('grade_master').select('*').then(r => r.data || [], () => []),
            supabase.from('agency_master').select('*').then(r => r.data || [], () => []),
            supabase.from('marka_master').select('*').then(r => r.data || [], () => []),
            supabase.from('area_master').select('*').then(r => r.data || [], () => [])
          ]);
          if (reqId !== selectionSeqRef.current) return;
          if (gData.length > 0) { gList = gData; setGradeMasterList(gData); }
          if (agData.length > 0) { agList = agData; setAgencyMasterList(agData); }
          if (aData.length > 0) { aList = aData; setAreaMasterList(aData); }
          if (mData.length > 0) { mList = mData; setMarkaMasterList(mData); }
        }
      }

      let rawArrItems: any[] = [];
      
      if (supabase) {
        try {
          const targetMr = extractRecordMrNo(arrival) || normalizeFinalMrNo(mrNo);
          const mrNum = /^MR/i.test(targetMr) ? targetMr.replace(/^MR[-_ ]?/i, '') : '';
          const candidateKeys = Array.from(new Set([
            targetMr,
            normalizeFinalMrNo(mrNo),
            extractRecordMrNo(arrival),
            mrNum ? `MR${mrNum}` : '',
            mrNum ? `MR-${mrNum}` : '',
            mrNum ? `MR0${mrNum}` : '',
            mrNum ? `MR00${mrNum}` : ''
          ].map(v => String(v || '').trim()).filter(v => isValidFinalMrNo(v))));

          for (const key of candidateKeys) {
            const midRes = await supabase
              .from('material_inspection_details')
              .select('*')
              .eq('mr_no', key)
              .order('srl_no', { ascending: true });
            if (midRes.data && midRes.data.length > 0) {
              rawArrItems = midRes.data;
              break;
            }
          }

          if (rawArrItems.length === 0) {
            for (const key of candidateKeys) {
              const miRes = await supabase
                .from('material_inspection')
                .select('*')
                .eq('mr_no', key)
                .limit(1)
                .maybeSingle();
              if (miRes.data) {
                const grid = miRes.data.grid_details || miRes.data.details;
                const parsed = parseGridOrItems(grid);
                if (parsed && parsed.length > 0) {
                  rawArrItems = parsed;
                  break;
                }
              }
            }
          }
        } catch (e) {
          console.warn("Failed to fetch inspection details:", e);
        }
      }
      if (reqId !== selectionSeqRef.current) return;

      if (rawArrItems.length === 0) {
        rawArrItems = parseGridOrItems(arrival.grid_details || arrival.items || arrival.details);
      }

      const poItems = po ? await getPoItemDetails(po) : [];
      if (reqId !== selectionSeqRef.current) return;
      setActivePoItems(poItems);
      setActivePoItemsGlobal(poItems);

      if (rawArrItems.length === 0 && poItems.length > 0) {
        rawArrItems = poItems;
      }

      let cols = mapItemsToDetailCols(rawArrItems, Number(po?.b_rate || po?.rate_qntl || 0), po || arrival, {
        gradeMasters: gList,
        agencyMasters: agList,
        areaMasters: aList,
        markaMasters: mList
      });

      if (poItems.length > 0) {
        const activeColsInPayment = cols.filter(c => c.grade || c.arr_qty_wt > 0 || c.quantity > 0).length;
        const anyPoItemHasPrem = poItems.some(pi => Number(pi.premium || pi.premium_amount || pi.prem || 0) > 0);
        const colsWithBaseRates = cols.map((col) => {
          if (!col.grade && !col.arr_qty_wt && !col.quantity) return col;
          
          let lineRate = col.rate_value;
          let linePremium = col.premium || 0;
          const matchedPoItem = findMatchedPoItem(col, poItems, { gradeMasters: gList, agencyMasters: agList, markaMasters: mList });
          const hasExplicitMatchedPrem = Boolean(
            matchedPoItem && (
              (matchedPoItem.premium !== undefined && matchedPoItem.premium !== null && String(matchedPoItem.premium).trim() !== '') ||
              (matchedPoItem.premium_amount !== undefined && matchedPoItem.premium_amount !== null && String(matchedPoItem.premium_amount).trim() !== '') ||
              (matchedPoItem.prem !== undefined && matchedPoItem.prem !== null && String(matchedPoItem.prem).trim() !== '')
            )
          );

          if (matchedPoItem) {
            const r = Number(
              matchedPoItem.rate_qntl || matchedPoItem.rate_per_mt || matchedPoItem.rate_mt || matchedPoItem.rate || matchedPoItem.rs || 0
            );
            if (r > 0) {
              lineRate = r;
            }
            if (hasExplicitMatchedPrem) {
              linePremium = Number(matchedPoItem.premium ?? matchedPoItem.premium_amount ?? matchedPoItem.prem ?? 0);
            }
          }
          if (!lineRate || lineRate === 0) {
            const fallbackRate = Number(po?.b_rate || po?.rate_qntl || 0);
            if (fallbackRate > 0) {
              lineRate = fallbackRate;
            }
          }
          if ((!linePremium || linePremium === 0) && !hasExplicitMatchedPrem && !anyPoItemHasPrem && activeColsInPayment <= 1 && poItems.length <= 1) {
            const fallbackPrem = Number(po?.premium || 0);
            if (fallbackPrem > 0) {
              linePremium = fallbackPrem;
            }
          }

          const settPct = getColSettPct(col);
          return {
            ...col,
            rate_value: lineRate,
            premium: linePremium,
            premium_category: col.premium_category || String(matchedPoItem?.premium_category || po?.premium_category || ''),
            sett_pct: settPct,
            deduction_rate: 0,
            po_items: poItems
          };
        });

        cols = colsWithBaseRates.map((col) => {
          if (!col.grade && !col.arr_qty_wt && !col.quantity) return { ...col, all_cols: colsWithBaseRates };
          const colWithRate = { ...col, deduction_rate: 0, all_cols: colsWithBaseRates };
          const ded = getColDeduction(colWithRate, sattaDiffsList, poItems);
          const sRate = Math.max(0, Number(((Number(col.rate_value) || 0) + (Number(col.premium) || 0) - ded).toFixed(2)));
          const qQtl = getColQtyQtl(col);
          const amt = Number((qQtl * sRate).toFixed(2));

          return {
            ...col,
            deduction_rate: ded,
            sett_rate: sRate,
            quantity_qtl: qQtl,
            amount: amt,
            all_cols: colsWithBaseRates
          };
        });
      } else {
        cols = cols.map(c => ({ ...c, po_items: poItems, all_cols: cols }));
      }

      const totalColAmt = cols.reduce((sum, c) => sum + getColAmount(c, sattaDiffsList, poItems), 0);
      const grossVal = Math.round(
        totalColAmt > 0
          ? totalColAmt
          : Number(arrival.payable_amt || arrival.net_amt || arrival.value_amt || arrival.total_amount || po?.total_amount || 0)
      );
      const mrWeight = Number(arrival.electronic_net_weight || arrival.weight_qtl || 0);

      const resolvedMrNo = extractRecordMrNo(arrival) || normalizeFinalMrNo(mrNo);
      const deductions = await resolvePaymentDeductionsForPoAndMr({
        po,
        poNo,
        arrival,
        mrNo: resolvedMrNo,
        cols,
        saudaCheckPoints,
        purchaseOrders,
        verifiedArrivals
      });
      if (reqId !== selectionSeqRef.current) return;

      const defaultPaid = grossVal > 0
        ? calculateNetPaidAmountAfterDeductions(
            grossVal,
            deductions.deliveryClaim,
            deductions.totalDeductionsAndPenalties,
            deductions.extraAndShort
          )
        : 0;

      setMasterData(prev => ({
        ...prev,
        mr_no: resolvedMrNo,
        po_no: poNo,
        po_date: po?.po_date || po?.s_date || arrival.po_date || arrival.date || '',
        supplier: arrival.supplier || po?.supplier || '',
        party_name: arrival.supplier || po?.supplier || '',
        broker: arrival.broker || po?.broker || '',
        po_type: po?.po_type || 'Standard',
        lorry_number: arrival.lorry_number || arrival.vehicle_no || '',
        arrival_no: resolvedMrNo,
        arrival_date: arrival.date || deductions.arrivalDate || '',
        total_amount: grossVal > 0 ? grossVal : 0,
        payable_amt: grossVal > 0 ? grossVal : 0,
        summary_delivery_claim: deductions.deliveryClaim,
        summary_deduction_amount: deductions.totalDeductionsAndPenalties,
        summary_deduction_type: deductions.deductionSummaryText,
        val_ex_short: deductions.extraAndShort,
        paid_amount: grossVal > 0 ? defaultPaid : 0,
        net_amt: grossVal > 0 ? grossVal : 0,
        electronic_scale_net: mrWeight,
        challan_weight: Number(arrival.challan_material_weight || 0)
      }));

      setDetailCols(cols);

      await promptPremiumRemarksIfNeeded({
        poNo,
        mrNo: resolvedMrNo,
        poData: po,
        poItems: [...poItems, ...cols],
      });
    }
  };

  const handleSavePayment = async () => {
    if (!masterData.voucher_no || masterData.voucher_no.trim() === '') {
      setErrorMessage("Voucher Number is required.");
      return;
    }

    const hasPo = Boolean((masterData.po_no && masterData.po_no.trim()) || (selectedPoNo && selectedPoNo.trim()));
    const hasMr = Boolean((masterData.mr_no && masterData.mr_no.trim()) || (selectedMrNo && selectedMrNo.trim()));

    if (!hasPo && !hasMr) {
      setErrorMessage("Validation Error: Both 'Final P.O' and 'Inspection' have no data. Please select at least one Final P.O or Inspection record before saving.");
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const checkMr = normalizeFinalMrNo(masterData.mr_no || selectedMrNo);
    const checkPo = normalizePoExact(masterData.po_no || selectedPoNo);

    // Layer 1 & 2 & 3 Frontend Financial Integrity Enforcement
    if (checkMr) {
      if (activeMrRelationship?.hasDataIntegrityConflict) {
        setErrorMessage(activeMrRelationship.conflictReason || `Data Integrity Conflict detected for MR ${checkMr}.`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      if (activeMrRelationship?.authoritativePoNo && checkPo && !arePoNumbersExactMatch(activeMrRelationship.authoritativePoNo, checkPo)) {
        setErrorMessage(`Invalid MR-to-PO Mapping: MR ${checkMr} belongs strictly to P.O ${activeMrRelationship.authoritativePoNo} and cannot be paid under P.O ${checkPo}.`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      if (activeMrEligibility?.isMismatchBlocked) {
        setErrorMessage(MATERIAL_MISMATCH_BLOCK_MESSAGE);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const localConflict = isMrAlreadyProcessed(checkMr, paymentList, isEdit ? masterData.voucher_no : undefined, checkPo);
      if (localConflict.isPaid && localConflict.paidPayment) {
        const p = localConflict.paidPayment;
        setErrorMessage(`Payment has already been processed for M.R. ${checkMr} against P.O. ${p.po_no || checkPo || 'N/A'} (Voucher No: ${p.voucher_no}). This M.R. cannot be selected again.`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }

    const payableVal = Number(masterData.payable_amt) || 0;
    const parsedPaid = (masterData.paid_amount !== undefined && masterData.paid_amount !== null && String(masterData.paid_amount).trim() !== '' && !isNaN(Number(masterData.paid_amount)))
      ? Number(masterData.paid_amount)
      : 0;
    if (parsedPaid < 0) {
      setErrorMessage("Validation Error: Paid amount cannot be negative.");
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Settled MR Lock Check: Only Admin or Admin-granted users may edit/save a settled MR
    const settledAllowed = await enforceSettledMrEditPermission(
      {
        mrNo: checkMr || masterData.mr_no,
        arrivalNo: masterData.arrival_no,
      },
      isEdit ? 'edit' : 'save'
    );
    if (!settledAllowed) {
      setErrorMessage('Locked: This M.R. has already been completed in Settlement. Only Admin or authorized users can modify it.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Mandatory Sauda Check Point Premium > 0 Remarks Acknowledgment
    if (checkPo) {
      const blockedForAck = await promptPremiumRemarksIfNeeded({
        poNo: checkPo,
        mrNo: checkMr,
        poData: selectedPoData,
        poItems: [...activePoItems, ...detailCols],
        fromSave: true,
      });
      if (blockedForAck) {
        return;
      }
    }

    setLoading(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      if (!supabase) throw new Error("Supabase client not connected.");

      if (checkMr) {
        // Live DB duplicate check
        try {
          const { data: liveConflicts } = await supabase
            .from('payment_master')
            .select('voucher_no, mr_no, arrival_no, po_no, supplier, party_name, status')
            .ilike('mr_no', checkMr);

          if (liveConflicts && liveConflicts.length > 0) {
            const conflict = liveConflicts.find((p: any) => {
              if (isEdit && String(p.voucher_no).trim().toUpperCase() === String(masterData.voucher_no).trim().toUpperCase()) {
                return false;
              }
              const pStatus = String(p.status || '').toLowerCase().trim();
              if (pStatus === 'cancelled' || pStatus === 'rejected' || pStatus === 'reversed') return false;

              return areMrNumbersEqual(extractRecordMrNo(p), checkMr);
            });

            if (conflict) {
              setErrorMessage(`Payment has already been processed for M.R. ${checkMr} against P.O. ${conflict.po_no || checkPo || 'N/A'} (Voucher No: ${conflict.voucher_no}). This M.R. cannot be selected again.`);
              setLoading(false);
              window.scrollTo({ top: 0, behavior: 'smooth' });
              return;
            }
          }
        } catch (dbErr) {
          console.warn("Live duplicate check notice:", dbErr);
        }

        // Layer 6: Authoritative Backend Transaction Validation + Concurrency Protection
        try {
          const apiRes = await fetch('/api/payments/validate-transaction', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mr_no: checkMr,
              po_no: checkPo,
              voucher_no: masterData.voucher_no,
              is_edit: isEdit,
              paid_amount: parsedPaid,
              payable_amt: payableVal
            })
          });
          if (apiRes.ok) {
            const apiData = await apiRes.json();
            if (!apiData.valid) {
              setErrorMessage(apiData.message || `Backend validation rejected payment for M.R. ${checkMr}.`);
              setLoading(false);
              window.scrollTo({ top: 0, behavior: 'smooth' });
              return;
            }
          } else if (apiRes.status === 400 || apiRes.status === 409 || apiRes.status === 422) {
            const errData = await apiRes.json().catch(() => ({}));
            setErrorMessage(errData.message || `Payment rejected by backend validation (HTTP ${apiRes.status}).`);
            setLoading(false);
            window.scrollTo({ top: 0, behavior: 'smooth' });
            return;
          }
        } catch (apiErr) {
          console.warn("Backend API transaction validation notice:", apiErr);
        }
      }

      const calcStatus = (payableVal > 0 && parsedPaid >= payableVal - 0.01)
        ? 'completed'
        : (parsedPaid > 0 ? 'partially_paid' : 'pending');

      const calcPaymentStatus = (payableVal > 0 && parsedPaid >= payableVal - 0.01)
        ? 'Paid'
        : (parsedPaid > 0 ? 'Partially Paid' : 'Pending');

      const initialPayload: Record<string, any> = {
        voucher_no: masterData.voucher_no,
        payment_date: masterData.payment_date || new Date().toISOString().split('T')[0],
        mr_no: masterData.mr_no || null,
        po_no: masterData.po_no || null,
        po_date: masterData.po_date || null,
        sett_date: masterData.sett_date || null,
        po_type: masterData.po_type || null,
        broker: masterData.broker || null,
        supplier: masterData.supplier || null,
        party_id: masterData.party_id || masterData.supplier || 'N/A',
        party_name: masterData.party_name || masterData.supplier || 'N/A',
        chn_supplier: masterData.chn_supplier || null,
        lorry_number: masterData.lorry_number || null,
        arrival_no: masterData.arrival_no || null,
        arrival_date: masterData.arrival_date || null,
        arival_apmc_fees: Number(masterData.arival_apmc_fees) || 0,
        payable_amt: payableVal,
        payable_bill_no: masterData.payable_bill_no || null,
        payable_bill_date: masterData.payable_bill_date || null,
        total_amount: (masterData.total_amount !== undefined && masterData.total_amount !== null && !isNaN(Number(masterData.total_amount))) ? Number(masterData.total_amount) : payableVal,
        paid_amount: parsedPaid,
        payment_mode: masterData.payment_mode || 'Bank Transfer (NEFT/RTGS)',
        bank_name: masterData.bank_name || '',
        reference_no: masterData.reference_no || '',
        remarks: masterData.remarks || '',
        status: calcStatus,
        payment_status: calcPaymentStatus,
        advance_payment_done: masterData.advance_payment_done || 'Yes',
        advance_payment_from: masterData.advance_payment_from || '1',
        advance_payment_financier : masterData.advance_payment_financier || '',
        payment_settlementdate: masterData.payment_settlementdate || null,
        tenor: masterData.tenor || '',
        repayment_date: masterData.repayment_date || null
      };

      if (isEdit && (masterData as any).payment_id) {
        initialPayload.payment_id = (masterData as any).payment_id;
      }

      const targetArrivalPaymentStatus = (payableVal > 0 && parsedPaid >= payableVal - 0.01)
        ? 'Paid'
        : (parsedPaid > 0 ? 'Partially Paid' : 'Pending');

      const rowsToWrite = detailCols
        .filter(c => c.grade && c.grade.trim() !== '')
        .map(c => {
          const colWithCtx = {
            ...c,
            po_items: (c.po_items && c.po_items.length > 0) ? c.po_items : activePoItems,
            all_cols: detailCols
          };
          return {
            voucher_no: masterData.voucher_no,
            mr_no: masterData.mr_no,
            col_index: c.col_index,
            grade: c.grade,
            area: c.area,
            agency: c.agency,
            marka_crop: c.marka_crop,
            quantity: Number(c.quantity) || 0,
            arr_qty_wt: Number(c.arr_qty_wt) || 0,
            min_qty_wt: Number(c.min_qty_wt) || 0,
            wt_phota: Number(c.wt_phota) || 0,
            wt_quantity: Number(c.wt_quantity) || 0,
            rate_value: Number(c.rate_value) || 0,
            premium: Number(c.premium) || 0,
            premium_category: String(c.premium_category || '').trim(),
            sett_pct: getColSettPct(colWithCtx),
            deduction_rate: getColDeduction(colWithCtx, sattaDiffsList, activePoItems),
            sett_rate: getColSettRate(colWithCtx, sattaDiffsList, activePoItems),
            quantity_qtl: getColQtyQtl(colWithCtx),
            amount: getColAmount(colWithCtx, sattaDiffsList, activePoItems),
            gd_claim: Number(c.gd_claim) || 0,
            gd_sett: Number(c.gd_sett) || 0,
            gd_rev: Number(c.gd_rev) || 0,
            gd_final: Number(c.gd_final) || 0,
            moist_claim: Number(c.moist_claim) || 0,
            moist_sett: Number(c.moist_sett) || 0,
            moist_rev: Number(c.moist_rev) || 0,
            moist_final: Number(c.moist_final) || 0,
            dust_claim: Number(c.dust_claim) || 0,
            dust_sett: Number(c.dust_sett) || 0,
            dust_rev: Number(c.dust_rev) || 0,
            dust_final: Number(c.dust_final) || 0,
            ncv_claim: Number(c.ncv_claim) || 0,
            ncv_sett: Number(c.ncv_sett) || 0,
            ncv_rev: Number(c.ncv_rev) || 0,
            ncv_final: Number(c.ncv_final) || 0,
            po_grade_claim: Number(c.po_grade_claim) || 0,
            po_grade_sett: Number(c.po_grade_sett) || 0,
            po_grade_rev: Number(c.po_grade_rev) || 0,
            po_grade_final: Number(c.po_grade_final) || 0,
            adjust_type: c.adjust_type,
            remark: c.remark,
            claim_settlement: Number(c.claim_settlement) || 0
          };
        });

      const sqlVal = (v: any) => {
        if (v === null || v === undefined) return 'NULL';
        if (typeof v === 'number') return isFinite(v) ? String(v) : '0';
        if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
        return `'${String(v).replace(/'/g, "''")}'`;
      };

      try {
        const masterCols = Object.keys(initialPayload);
        const masterVals = masterCols.map(k => sqlVal(initialPayload[k]));
        const hasEditPaymentId = Boolean(isEdit && initialPayload.payment_id);
        const conflictCol = hasEditPaymentId ? 'payment_id' : 'voucher_no';
        const updateSet = masterCols.filter(k => k !== conflictCol).map(k => `${k} = EXCLUDED.${k}`).join(', ');
        const detailDeleteConds = [
          `voucher_no = ${sqlVal(masterData.voucher_no)}`,
          originalVoucherNo ? `voucher_no = ${sqlVal(originalVoucherNo)}` : '',
          hasEditPaymentId ? `payment_id = ${sqlVal(initialPayload.payment_id)}` : ''
        ].filter(Boolean);

        const txQueries: string[] = [];
        if (isEdit && !hasEditPaymentId && originalVoucherNo && originalVoucherNo !== masterData.voucher_no) {
          const updatePairs = masterCols.map(k => `${k} = ${sqlVal(initialPayload[k])}`).join(', ');
          txQueries.push(`UPDATE payment_master SET ${updatePairs} WHERE voucher_no = ${sqlVal(originalVoucherNo)};`);
        } else {
          txQueries.push(`INSERT INTO payment_master (${masterCols.join(', ')}) VALUES (${masterVals.join(', ')}) ON CONFLICT (${conflictCol}) DO UPDATE SET ${updateSet};`);
        }
        txQueries.push(`DELETE FROM payment_details WHERE ${detailDeleteConds.join(' OR ')};`);
        for (const row of rowsToWrite) {
          const dCols = Object.keys(row);
          const dVals = dCols.map(k => sqlVal((row as any)[k]));
          txQueries.push(`INSERT INTO payment_details (${dCols.join(', ')}) VALUES (${dVals.join(', ')});`);
        }
        // Compute accurate PO-level payment status across ALL linked MRs (never mark multi-MR PO 'Paid' when sibling MRs remain unpaid)
        let targetPoPaymentStatus = targetArrivalPaymentStatus;
        if (masterData.po_no) {
          const linkedForPo = getLinkedMrsForPo(masterData.po_no, verifiedArrivals);
          if (linkedForPo.length > 1 && targetArrivalPaymentStatus === 'Paid') {
            const unpaidSiblings = linkedForPo.filter(a => {
              const aMr = extractRecordMrNo(a);
              if (!aMr || (checkMr && areMrNumbersEqual(aMr, checkMr))) return false;
              return !isMrAlreadyProcessed(aMr, paymentList, isEdit ? masterData.voucher_no : undefined, masterData.po_no).isPaid;
            });
            if (unpaidSiblings.length > 0) {
              targetPoPaymentStatus = 'Partially Paid';
            }
          }
        }

        if (masterData.mr_no) {
          txQueries.push(`UPDATE final_arrival SET payment_status = ${sqlVal(targetArrivalPaymentStatus)} WHERE final_arrival_no = ${sqlVal(masterData.mr_no)} OR mr_no = ${sqlVal(masterData.mr_no)};`);
        }
        if (masterData.po_no) {
          txQueries.push(`UPDATE purchase_master SET payment_status = ${sqlVal(targetPoPaymentStatus)} WHERE po_no = ${sqlVal(masterData.po_no)};`);
        }
        await dbModule.executeTransaction(txQueries);
      } catch (_txErr) {
        let savedMaster: any = null;
        if (isEdit && (masterData as any).payment_id) {
          savedMaster = await dbModule.upsert('payment_master', initialPayload, 'payment_id');
        } else if (isEdit && originalVoucherNo && originalVoucherNo !== masterData.voucher_no) {
          savedMaster = await dbModule.update('payment_master', 'voucher_no', originalVoucherNo, initialPayload);
        } else {
          savedMaster = await dbModule.upsert('payment_master', initialPayload, 'voucher_no');
        }
        const { error: delErr } = await supabase.from('payment_details').delete().eq('voucher_no', masterData.voucher_no);
        if (delErr) throw delErr;
        if (originalVoucherNo && originalVoucherNo !== masterData.voucher_no) {
          await supabase.from('payment_details').delete().eq('voucher_no', originalVoucherNo).catch(() => {});
        }
        if (rowsToWrite.length > 0) {
          const rowsWithId = rowsToWrite.map(r => ({ ...r, payment_id: savedMaster?.payment_id || (masterData as any).payment_id || null }));
          const { error: insErr } = await supabase.from('payment_details').insert(rowsWithId);
          if (insErr) {
            for (const r of rowsWithId) {
              await dbModule.insert('payment_details', r);
            }
          }
        }
        if (masterData.mr_no) {
          await supabase.from('final_arrival').update({ payment_status: targetArrivalPaymentStatus }).eq('final_arrival_no', masterData.mr_no);
          await supabase.from('final_arrival').update({ payment_status: targetArrivalPaymentStatus }).eq('mr_no', masterData.mr_no);
        }
        if (masterData.po_no) {
          let targetPoPaymentStatus = targetArrivalPaymentStatus;
          const linkedForPo = getLinkedMrsForPo(masterData.po_no, verifiedArrivals);
          if (linkedForPo.length > 1 && targetArrivalPaymentStatus === 'Paid') {
            const unpaidSiblings = linkedForPo.filter(a => {
              const aMr = extractRecordMrNo(a);
              if (!aMr || (checkMr && areMrNumbersEqual(aMr, checkMr))) return false;
              return !isMrAlreadyProcessed(aMr, paymentList, isEdit ? masterData.voucher_no : undefined, masterData.po_no).isPaid;
            });
            if (unpaidSiblings.length > 0) targetPoPaymentStatus = 'Partially Paid';
          }
          await supabase.from('purchase_master').update({ payment_status: targetPoPaymentStatus }).eq('po_no', masterData.po_no);
        }
      }

      setShowSuccessAnim(true);
      setTimeout(() => {
        setShowSuccessAnim(false);
        initPage();
        if (onSaveSuccess) onSaveSuccess();
      }, 1500);

    } catch (err: any) {
      console.error("Save error:", err);
      setErrorMessage(err.message || "Failed to save payment record.");
    } finally {
      setLoading(false);
    }
  };

  const handleDeletePayment = async (voucherNo: string) => {
    if (!enforceEditOrDeletePermission('Delete')) return;

    const targetVoucher = String(voucherNo || '').trim();
    const targetPayment = paymentList.find(
      (p) => String(p.voucher_no || '').trim().toUpperCase() === targetVoucher.toUpperCase()
    );

    const settledAllowed = await enforceSettledMrEditPermission(
      { mrNo: targetPayment?.mr_no, arrivalNo: targetPayment?.arrival_no },
      'delete'
    );
    if (!settledAllowed) return;

    if (!window.confirm(`Are you sure you want to delete Payment Voucher ${voucherNo}?`)) return;

    setLoading(true);
    try {
      const paymentId = targetPayment?.payment_id;
      const linkedMrNo = String(targetPayment?.mr_no || '').trim();
      const linkedPoNo = String(targetPayment?.po_no || '').trim();

      // 1. Invalidate caches upfront so queries don't return stale data
      dbModule.invalidateCache('payment_master');
      dbModule.invalidateCache('payment_details');

      // 2. Direct Supabase Deletion for payment_details & payment_master by payment_id & voucher_no
      if (supabase) {
        if (paymentId) {
          await supabase.from('payment_details').delete().eq('payment_id', paymentId);
          await supabase.from('payment_master').delete().eq('payment_id', paymentId);
        }
        await supabase
          .from('payment_details')
          .delete()
          .or(`voucher_no.eq.${targetVoucher},voucher_no.ilike.${targetVoucher}`);

        await supabase
          .from('payment_master')
          .delete()
          .or(`voucher_no.eq.${targetVoucher},voucher_no.ilike.${targetVoucher}`);
      }

      // 3. Fallback SQL Transaction via exec_sql RPC
      try {
        const esc = (v: string) => `'${v.replace(/'/g, "''")}'`;
        const sqls: string[] = [];
        if (paymentId) {
          sqls.push(`DELETE FROM payment_details WHERE payment_id = ${esc(paymentId)};`);
          sqls.push(`DELETE FROM payment_master WHERE payment_id = ${esc(paymentId)};`);
        }
        sqls.push(`DELETE FROM payment_details WHERE LOWER(TRIM(voucher_no)) = LOWER(TRIM(${esc(targetVoucher)}));`);
        sqls.push(`DELETE FROM payment_master WHERE LOWER(TRIM(voucher_no)) = LOWER(TRIM(${esc(targetVoucher)}));`);

        await dbModule.executeTransaction(sqls);
      } catch (e) {
        console.warn("SQL transaction fallback deletion notice:", e);
      }

      // 4. Invalidate caches again and clear dataCache
      dbModule.invalidateCache('payment_master');
      dbModule.invalidateCache('payment_details');
      dbModule.invalidateCache();

      // 5. Optimistically update local React state
      setPaymentList((prev) =>
        prev.filter((p) => {
          const vStr = String(p.voucher_no || '').trim().toUpperCase();
          const pId = p.payment_id;
          if (paymentId && pId && pId === paymentId) return false;
          return vStr !== targetVoucher.toUpperCase();
        })
      );

      // 6. Recompute linked MR & PO payment status from remaining active payments
      if (supabase && (linkedMrNo || linkedPoNo)) {
        const { data: remainingPayments } = await supabase
          .from('payment_master')
          .select('voucher_no, mr_no, arrival_no, po_no, paid_amount, payable_amt, total_amount, status');

        const activeRemaining = (remainingPayments || []).filter((p: any) => {
          const st = String(p.status || '').trim().toLowerCase();
          return (
            st !== 'cancelled' &&
            st !== 'rejected' &&
            String(p.voucher_no || '').trim().toUpperCase() !== targetVoucher.toUpperCase() &&
            (!paymentId || p.payment_id !== paymentId)
          );
        });

        if (linkedMrNo) {
          const mrPayments = activeRemaining.filter(
            (p: any) =>
              String(p.mr_no || '').trim().toUpperCase() === linkedMrNo.toUpperCase()
          );
          const mrPaidSum = mrPayments.reduce((s: number, p: any) => s + (Number(p.paid_amount) || 0), 0);
          const mrPayable = mrPayments.reduce((s: number, p: any) => Math.max(s, Number(p.payable_amt || p.total_amount) || 0), 0);
          const newMrStatus =
            mrPayments.length === 0 || mrPaidSum <= 0
              ? 'Pending'
              : mrPayable > 0 && mrPaidSum >= mrPayable
              ? 'Paid'
              : 'Partially Paid';
          await supabase.from('final_arrival').update({ payment_status: newMrStatus }).eq('mr_no', linkedMrNo);
        }

        if (linkedPoNo) {
          const poPayments = activeRemaining.filter(
            (p: any) => String(p.po_no || '').trim().toUpperCase() === linkedPoNo.toUpperCase()
          );
          const poPaidSum = poPayments.reduce((s: number, p: any) => s + (Number(p.paid_amount) || 0), 0);
          const poPayable = poPayments.reduce((s: number, p: any) => Math.max(s, Number(p.payable_amt || p.total_amount) || 0), 0);
          const newPoStatus =
            poPayments.length === 0 || poPaidSum <= 0
              ? 'Pending'
              : poPayable > 0 && poPaidSum >= poPayable
              ? 'Paid'
              : 'Partially Paid';
          await supabase.from('purchase_master').update({ payment_status: newPoStatus }).eq('po_no', linkedPoNo);
        }
      }

      setSuccessMessage(`Payment Voucher ${voucherNo} deleted from Database.`);
      await initPage();
    } catch (e: any) {
      setErrorMessage(e.message || "Failed to delete payment.");
    } finally {
      setLoading(false);
    }
  };

  const handleEditPayment = async (item: PaymentMaster): Promise<boolean> => {
    const settledAllowed = await enforceSettledMrEditPermission(
      { mrNo: item.mr_no, arrivalNo: item.arrival_no },
      'edit'
    );
    if (!settledAllowed) return false;

    resetPremiumAckSession();
    setMasterData(item);
    setOriginalVoucherNo(String(item.voucher_no || '').trim());
    setSelectedPoNo(item.po_no || '');
    setSelectedMrNo(item.mr_no || '');
    setIsEdit(true);

    const matchedPo =
      (item.po_no ? findExactMatchingPo(item.po_no, purchaseOrders) : null) ||
      (item.po_no ? findExactMatchingPo(item.po_no, saudaCheckPoints) : null) ||
      null;
    setSelectedPoData(matchedPo);

    const poItems = matchedPo ? await getPoItemDetails(matchedPo) : [];
    setActivePoItems(poItems);
    setActivePoItemsGlobal(poItems);

    let loadedCols = [emptyDetailColumn(1), emptyDetailColumn(2), emptyDetailColumn(3), emptyDetailColumn(4)];
    if (supabase && item.voucher_no) {
      const { data: details } = await supabase
        .from('payment_details')
        .select('*')
        .eq('voucher_no', item.voucher_no);

      if (details && details.length > 0) {
        details.forEach((d: any, idx: number) => {
          if (idx < 4) {
            const settPct =
              d.sett_pct !== undefined && d.sett_pct !== null && String(d.sett_pct).trim() !== '' && !isNaN(Number(d.sett_pct)) && Number(d.sett_pct) >= 0
                ? Number(d.sett_pct)
                : (Number(d.gd_claim) > 0 ? Number(d.gd_claim) : Number(d.gd_sett || 0));
            const origRate = Number(d.rate_value) || 0;
            const premium = Number(d.premium || 0);
            const qQtl = d.quantity_qtl !== undefined && d.quantity_qtl !== null && !isNaN(Number(d.quantity_qtl))
              ? Number(d.quantity_qtl)
              : Number((Number(d.arr_qty_wt || d.wt_quantity || 0) * 10).toFixed(3));

            loadedCols[idx] = {
              ...emptyDetailColumn(idx + 1),
              ...d,
              rate_value: origRate,
              premium: premium,
              premium_category: String(d.premium_category || ''),
              sett_pct: settPct,
              quantity_qtl: qQtl,
              po_items: poItems
            };
          }
        });

        loadedCols = loadedCols.map(c => {
          if (!c.grade && !c.arr_qty_wt && !c.quantity) {
            return { ...c, po_items: poItems, all_cols: loadedCols };
          }
          const colWithCtx = { ...c, po_items: poItems, all_cols: loadedCols };
          const sattaDed = getColDeduction(colWithCtx, sattaDiffsList, poItems);
          const settPct = Number(c.sett_pct || 0);
          const dedRate = (settPct > 0 || sattaDed > 0)
            ? sattaDed
            : (c.deduction_rate !== undefined && c.deduction_rate !== null && !isNaN(Number(c.deduction_rate))
              ? Number(c.deduction_rate)
              : 0);
          const origRate = Number(c.rate_value) || 0;
          const premium = Number(c.premium || 0);
          const sRate = Math.max(0, Number((origRate + premium - dedRate).toFixed(2)));
          const qQtl = Number(c.quantity_qtl || 0);
          const amt = c.amount !== undefined && c.amount !== null && !isNaN(Number(c.amount)) && Number(c.deduction_rate || 0) === dedRate
            ? Number(c.amount)
            : Number((qQtl * sRate).toFixed(2));
          return {
            ...c,
            deduction_rate: dedRate,
            sett_rate: sRate,
            amount: amt,
            po_items: poItems,
            all_cols: loadedCols
          };
        });

        setDetailCols(loadedCols);
      }
    }

    const deductions = await resolvePaymentDeductionsForPoAndMr({
      po: matchedPo,
      poNo: item.po_no,
      mrNo: item.mr_no,
      cols: loadedCols,
      saudaCheckPoints,
      purchaseOrders,
      verifiedArrivals
    });

    setMasterData(prev => {
      const grossVal = Math.round(Number(prev.payable_amt || prev.total_amount || 0));
      const prevExShort = Number(prev.val_ex_short || 0);
      const nextPaid = (grossVal > 0 && prevExShort !== deductions.extraAndShort)
        ? calculateNetPaidAmountAfterDeductions(
            grossVal,
            deductions.deliveryClaim,
            deductions.totalDeductionsAndPenalties,
            deductions.extraAndShort
          )
        : prev.paid_amount;
      return {
        ...prev,
        summary_delivery_claim: deductions.deliveryClaim,
        summary_deduction_amount: deductions.totalDeductionsAndPenalties,
        summary_deduction_type: deductions.deductionSummaryText,
        val_ex_short: deductions.extraAndShort,
        paid_amount: nextPaid
      };
    });

    await promptPremiumRemarksIfNeeded({
      poNo: item.po_no || matchedPo?.po_no,
      mrNo: item.mr_no,
      poData: matchedPo,
      poItems: [...poItems, ...loadedCols],
    });
    return true;
  };

  const confirmPremiumAck = () => {
    if (!premiumAckInfo) return;
    const poKey = normalizePoKeyForAck(premiumAckInfo.poNo);
    if (poKey) {
      acknowledgedPremiumPoKeysRef.current.add(poKey);
    }
    const shouldResumeSave = pendingSaveAfterAckRef.current;
    pendingSaveAfterAckRef.current = false;
    setPremiumAckInfo(null);
    if (shouldResumeSave) {
      void handleSavePayment();
    }
  };

  const handleExportPdf = (filteredPayments: PaymentMaster[]) => {
    if (filteredPayments.length === 0) {
      alert("No payment records to export.");
      return;
    }
    const doc = new jsPDF();
    doc.setFontSize(14);
    doc.text("PAYMENT MASTER RECORDS", 14, 15);
    doc.setFontSize(10);
    doc.text(`Generated on: ${new Date().toLocaleString()}`, 14, 22);

    const tableData = filteredPayments.map(p => [
      p.voucher_no,
      p.payment_date ? new Date(p.payment_date).toLocaleDateString('en-IN') : '',
      p.party_name || p.supplier || '',
      p.mr_no || '',
      p.po_no || '',
      formatIndianCurrency(Number(p.paid_amount || 0)),
      p.payment_mode || 'Bank Transfer',
      p.status || 'completed'
    ]);

    autoTable(doc, {
      startY: 28,
      head: [['Voucher No', 'Date', 'Party Name', 'M.R No', 'P.O No', 'Paid Amount', 'Mode', 'Status']],
      body: tableData,
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [79, 70, 229] }
    });

    doc.save('Payment_Records.pdf');
  };

  const handleExportPartyLedgerPdf = (selectedParty: string, records: PaymentMaster[]) => {
    if (records.length === 0) {
      alert("No records to export for Party Ledger.");
      return;
    }
    const doc = new jsPDF();
    const partyTitle = selectedParty ? `PARTY LEDGER STATEMENT - ${selectedParty.toUpperCase()}` : "ALL PARTIES LEDGER STATEMENT";
    const totalPayable = records.reduce((sum, p) => sum + Number(p.payable_amt || p.total_amount || 0), 0);
    const totalPaid = records.reduce((sum, p) => sum + Number(p.paid_amount || 0), 0);
    const totalPending = totalPayable - totalPaid;

    doc.setFontSize(14);
    doc.text(partyTitle, 14, 15);
    doc.setFontSize(10);
    doc.text(`Statement Date: ${new Date().toLocaleDateString('en-IN')}`, 14, 22);
    doc.text(`Total Payable Value: ${formatIndianCurrency(totalPayable)}  |  Total Paid: ${formatIndianCurrency(totalPaid)}  |  Net Pending Balance: ${formatIndianCurrency(totalPending)}`, 14, 28);

    const tableData = records.map(p => {
      const payable = Number(p.payable_amt || p.total_amount || 0);
      const paid = Number(p.paid_amount || 0);
      const pending = payable - paid;
      return [
        p.voucher_no,
        p.payment_date ? new Date(p.payment_date).toLocaleDateString('en-IN') : '',
        p.party_name || p.supplier || '',
        p.po_no || p.mr_no || '',
        formatIndianCurrency(payable),
        formatIndianCurrency(paid),
        formatIndianCurrency(pending),
        p.payment_mode || 'Bank Transfer'
      ];
    });

    autoTable(doc, {
      startY: 34,
      head: [['Voucher No', 'Date', 'Party Name', 'P.O / M.R No', 'Payable Amt', 'Paid Amt', 'Pending Bal', 'Payment Mode']],
      body: tableData,
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [109, 40, 217] }
    });

    doc.save(`Party_Ledger_${(selectedParty || 'All_Parties').replace(/\s+/g, '_')}.pdf`);
  };

  return {
    loading,
    errorMessage,
    setErrorMessage,
    successMessage,
    setSuccessMessage,
    showSuccessAnim,
    paymentList,
    verifiedArrivals,
    purchaseOrders,
    saudaCheckPoints,
    selectedPoNo,
    setSelectedPoNo,
    selectedPoData,
    setSelectedPoData,
    selectedMrNo,
    setSelectedMrNo,
    isEdit,
    setIsEdit,
    masterData,
    setMasterData,
    detailCols,
    setDetailCols,
    activePoItems,
    setActivePoItems,
    gradeMasterList,
    agencyMasterList,
    markaMasterList,
    areaMasterList,
    sattaDiffsList,
    availableArrivals,
    eligiblePos,
    mrMismatchMap,
    activeMrRelationship,
    activeMrEligibility,
    isPoEligibleForPaymentLocal,
    findMatchingPo,
    initPage,
    handlePoSelection,
    handleMrSelection,
    handleSavePayment,
    handleDeletePayment,
    handleEditPayment,
    handleExportPdf,
    handleExportPartyLedgerPdf,
    settledMrRegistry,
    canOverrideSettledLock: canEditSettledMr(),
    premiumAckInfo,
    confirmPremiumAck,
    cancelPremiumAck,
    resetPremiumAckSession
  };
}
