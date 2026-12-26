import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Download,
  FileText,
  Printer,
  Maximize2,
  Minimize2,
  X,
  RotateCcw
} from 'lucide-react';
import {
  AdvanceEligibleMrRecord,
  ApmcDetailRecord,
  AuditExceptionItem,
  DeliveryClaimRecord,
  FinalArrivalMrRef,
  FinancialUnit,
  MasterBrokerContributionRow,
  MillInspectionQualityRecord,
  MillInspectionRankingRow,
  PaymentOperationsVoucher,
  ReportTransactionLine,
  SettlementRegisterRecord,
  ShortExcessSummaryItem,
  SystemReportDataset,
  TemporaryArrivalRecord,
  formatCount,
  formatCurrencyINR,
  formatDisplayDate,
  formatPercent,
  formatQuantityMT,
  formatRateINR,
  formatScore,
  resolveBusinessDimensionBroker,
  exportReportToExcel,
  exportReportToPDF,
  printReportTable
} from '../../services/systemReportEngine';
import { EnterpriseDataTable, EnterpriseTableColumn } from './EnterpriseDataTable';

export type DrillDownNode =
  | {
      type: 'broker_contribution';
      title: string;
      reportingPeriod?: string;
      row: MasterBrokerContributionRow;
      selectedMetricLabel?: string;
    }
  | {
      type: 'broker_performance';
      title: string;
      reportingPeriod?: string;
      rankingRow: MillInspectionRankingRow;
      initialTab?: 'mr_wise' | 'associated' | 'po_register' | 'grade_down' | 'moisture' | 'deductions';
    }
  | {
      type: 'moisture_detail';
      title: string;
      reportingPeriod?: string;
      records: MillInspectionQualityRecord[];
      initialMode?: 'all' | 'excess' | 'deduction';
    }
  | {
      type: 'grade_down_detail';
      title: string;
      reportingPeriod?: string;
      records: MillInspectionQualityRecord[];
      initialMode?: 'all' | 'affected';
    }
  | {
      type: 'quality_param_detail';
      title: string;
      reportingPeriod?: string;
      param: 'dust' | 'ncv' | 'habijabi' | 'chatta' | 'rope' | 'ct' | 'consolidated';
      records: MillInspectionQualityRecord[];
    }
  | {
      type: 'payment_vouchers';
      title: string;
      reportingPeriod?: string;
      vouchers: PaymentOperationsVoucher[];
      filterMode?: 'all' | 'paid' | 'outstanding' | 'premium' | 'advance' | 'grade_down';
    }
  | {
      type: 'advance_mrs';
      title: string;
      reportingPeriod?: string;
      records: AdvanceEligibleMrRecord[];
    }
  | {
      type: 'settlement_mrs';
      title: string;
      reportingPeriod?: string;
      records: SettlementRegisterRecord[];
      filterMode?: 'all' | 'delivery_claim';
    }
  | {
      type: 'delivery_claims';
      title: string;
      reportingPeriod?: string;
      records: DeliveryClaimRecord[];
    }
  | {
      type: 'short_excess';
      title: string;
      reportingPeriod?: string;
      records: ShortExcessSummaryItem[];
      filterMode?: 'all' | 'weight' | 'excess';
    }
  | {
      type: 'apmc_details';
      title: string;
      reportingPeriod?: string;
      records: ApmcDetailRecord[];
    }
  | {
      type: 'final_arrivals';
      title: string;
      reportingPeriod?: string;
      records: FinalArrivalMrRef[];
    }
  | {
      type: 'temp_arrivals';
      title: string;
      reportingPeriod?: string;
      records: TemporaryArrivalRecord[];
    }
  | {
      type: 'audit_exceptions';
      title: string;
      reportingPeriod?: string;
      records: AuditExceptionItem[];
    }
  | {
      type: 'transactions';
      title: string;
      reportingPeriod?: string;
      records: ReportTransactionLine[];
      badgeLabel?: string;
      viewMode?: 'default' | 'pending_po';
    }
  | {
      type: 'po_detail';
      title: string;
      poNo: string;
      reportingPeriod?: string;
    }
  | {
      type: 'mr_lifecycle';
      title: string;
      mrNo: string;
      poNo?: string;
      reportingPeriod?: string;
    };

interface EnterpriseDrillDownModalProps {
  stack: DrillDownNode[];
  dataset: SystemReportDataset;
  financialUnit: FinancialUnit;
  appliedFiltersText?: string;
  onPushNode: (node: DrillDownNode) => void;
  onPopToIndex: (index: number) => void;
  onBack: () => void;
  onClose: () => void;
}

const norm = (s?: string): string => String(s || '').trim().toUpperCase();

const ratingBadgeClass = (tier: string): string => {
  if (tier === 'Excellent') return 'bg-[#DCFCE7] text-[#166534] border border-[#86EFAC]';
  if (tier === 'Good') return 'bg-[#FDE7E6] text-[#D94B5A] border border-[#FBCFCB]';
  if (tier === 'Watch') return 'bg-[#FFF2CC] text-[#92400E] border border-[#F5B942]';
  return 'bg-[#FEE2E2] text-[#991B1B] border border-[#FECACA]';
};

export const EnterpriseDrillDownModal: React.FC<EnterpriseDrillDownModalProps> = ({
  stack,
  dataset,
  financialUnit,
  appliedFiltersText,
  onPushNode,
  onPopToIndex,
  onBack,
  onClose
}) => {
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [perfTab, setPerfTab] = useState<'mr_wise' | 'associated' | 'po_register' | 'grade_down' | 'moisture' | 'deductions'>('mr_wise');
  const [moistureSubMode, setMoistureSubMode] = useState<'all' | 'excess' | 'deduction'>('all');
  const [gdSubMode, setGdSubMode] = useState<'all' | 'affected'>('all');
  const [subSupplierFilter, setSubSupplierFilter] = useState('');
  const [subGradeFilter, setSubGradeFilter] = useState('');

  const current = stack[stack.length - 1];

  useEffect(() => {
    if (!current) return;
    setSubSupplierFilter('');
    setSubGradeFilter('');
    if (current.type === 'broker_performance') {
      setPerfTab(current.initialTab || 'mr_wise');
    } else if (current.type === 'moisture_detail') {
      setMoistureSubMode(current.initialMode || 'all');
    } else if (current.type === 'grade_down_detail') {
      setGdSubMode(current.initialMode || 'all');
    }
  }, [current]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (stack.length > 1) onBack();
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stack.length, onBack, onClose]);

  const pushPo = (poNo: string, reportingPeriod?: string) => {
    const clean = String(poNo || '').trim();
    if (!clean || clean === '-' || clean === 'Pending P.O.') return;
    onPushNode({ type: 'po_detail', title: `PO ${clean} — COMPLETE TRACEABILITY`, poNo: clean, reportingPeriod });
  };

  const pushMr = (mrNo: string, poNo?: string, reportingPeriod?: string) => {
    const clean = String(mrNo || '').trim();
    if (!clean || clean === '-') return;
    onPushNode({ type: 'mr_lifecycle', title: `MR ${clean} — LIFECYCLE DETAILS`, mrNo: clean, poNo, reportingPeriod });
  };

  // Build active popup view model: summaryCards, columns, rows, exportFileName
  const viewModel = useMemo((): {
    summaryCards: Array<{ label: string; value: string; active?: boolean; onClick?: () => void }>;
    columns: EnterpriseTableColumn<any>[];
    rows: any[];
    supplierOptions: string[];
    gradeOptions: string[];
    exportFileName: string;
    extraContent?: React.ReactNode;
  } => {
    if (!current) {
      return { summaryCards: [], columns: [], rows: [], supplierOptions: [], gradeOptions: [], exportFileName: 'popup' };
    }

    const filterBySubSelects = <R extends { supplier?: string; grade?: string }>(list: R[]): R[] => {
      return list.filter(item => {
        if (subSupplierFilter && norm(item.supplier) !== norm(subSupplierFilter)) return false;
        if (subGradeFilter && norm(item.grade) !== norm(subGradeFilter)) return false;
        return true;
      });
    };

    const collectOptions = (list: Array<{ supplier?: string; grade?: string }>) => {
      const supps = Array.from(new Set(list.map(r => (r.supplier || '').trim()).filter(s => s && s !== '-'))).sort();
      const grades = Array.from(new Set(list.map(r => (r.grade || '').trim()).filter(g => g && g !== '-'))).sort();
      return { supps, grades };
    };

    // 1. MASTER BROKER PURCHASE CONTRIBUTION POPUP (Section 20)
    if (current.type === 'broker_contribution') {
      const r = current.row;
      const allTxns = r.transactions;
      const filtered = filterBySubSelects(allTxns);
      const { supps, grades } = collectOptions(allTxns);
      const totalAllQty = filtered.reduce((s, t) => s + t.quantityMT, 0);
      const totalAllVal = filtered.reduce((s, t) => s + t.grossPurchaseValue, 0);
      const totalArr = filtered.reduce((s, t) => s + t.arrivedWeightMT, 0);
      const avgRate = totalAllQty > 0 ? totalAllVal / (totalAllQty * 10) : 0;

      const columns: EnterpriseTableColumn<ReportTransactionLine>[] = [
        { key: 'sl', label: '#', align: 'center', widthClass: 'w-12', getValue: (_, i) => i + 1, totalMode: 'none' },
        {
          key: 'poNo',
          label: 'PO No',
          clickable: true,
          onClick: (row) => pushPo(row.poNo, current.reportingPeriod),
          getValue: (row) => row.poNo
        },
        { key: 'date', label: 'PO Date', type: 'date', getValue: (row) => row.date },
        { key: 'saudaNo', label: 'Sauda No', getValue: (row) => row.saudaNo },
        { key: 'broker', label: 'Master Broker', getValue: (row) => row.broker },
        {
          key: 'individualBroker',
          label: 'Associated Broker',
          clickable: true,
          onClick: (row) => {
            const ib = row.individualBroker || row.broker;
            onPushNode({
              type: 'transactions',
              title: `${ib} — ASSOCIATED BROKER TRANSACTIONS`,
              reportingPeriod: current.reportingPeriod,
              records: allTxns.filter(t => norm(t.individualBroker || t.broker) === norm(ib))
            });
          },
          getValue: (row) => row.individualBroker || row.broker
        },
        { key: 'supplier', label: 'Supplier', getValue: (row) => row.supplier },
        { key: 'area', label: 'Area', getValue: (row) => row.area },
        { key: 'agency', label: 'Agency', getValue: (row) => row.agency },
        { key: 'grade', label: 'Grade', getValue: (row) => row.grade },
        {
          key: 'quantityMT',
          label: 'Contract MT',
          type: 'mt',
          totalMode: 'sum',
          getValue: (row) => row.quantityMT
        },
        {
          key: 'purchaseRate',
          label: 'Purchase Rate',
          type: 'rate',
          totalMode: 'none',
          grandTotalValue: avgRate,
          getValue: (row) => row.purchaseRate
        },
        {
          key: 'grossPurchaseValue',
          label: 'Purchase Value',
          type: 'currency',
          totalMode: 'sum',
          getValue: (row) => row.grossPurchaseValue
        },
        {
          key: 'arrivedWeightMT',
          label: 'Received MT',
          type: 'mt',
          totalMode: 'sum',
          getValue: (row) => row.arrivedWeightMT
        },
        {
          key: 'contribPct',
          label: 'Share within Broker %',
          type: 'percent',
          grandTotalValue: 100,
          getValue: (row) => (totalAllQty > 0 ? (row.quantityMT / totalAllQty) * 100 : 0)
        }
      ];

      return {
        summaryCards: [
          { label: 'Total PO Count', value: formatCount(filtered.length) },
          { label: 'Purchase Quantity MT', value: `${formatQuantityMT(totalAllQty)} MT` },
          { label: 'Purchase Value', value: formatCurrencyINR(totalAllVal, financialUnit) },
          { label: 'Weighted Average Rate', value: formatRateINR(avgRate) },
          {
            label: current.selectedMetricLabel || 'Overall Contribution %',
            value: formatPercent(
              current.selectedMetricLabel?.includes('Value')
                ? r.valueContributionPct
                : current.selectedMetricLabel?.includes('Received')
                  ? r.receivedContributionPct
                  : r.qtyContributionPct
            )
          }
        ],
        columns,
        rows: filtered,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: `${r.brokerName}_purchase_contribution`
      };
    }

    // 2. BROKER PERFORMANCE 6-TAB GROUP-WISE POPUP
    if (current.type === 'broker_performance') {
      const rr = current.rankingRow;
      const baseRecords = filterBySubSelects(rr.records);
      const baseTxns = filterBySubSelects(rr.transactions || []);
      const { supps: inspSupps, grades: inspGrades } = collectOptions(rr.records);
      const { supps: txnSupps, grades: txnGrades } = collectOptions(rr.transactions || []);
      const supps = Array.from(new Set([...inspSupps, ...txnSupps])).sort();
      const grades = Array.from(new Set([...inspGrades, ...txnGrades])).sort();
      const assocInfo = dataset.brokerGroupMap?.[norm(rr.key)];
      const hasInspections = rr.hasInspections !== false && rr.mrCount > 0;
      const totalGroupPurchaseMt = rr.purchaseQtyMt ?? baseTxns.reduce((s, t) => s + t.quantityMT, 0);
      const totalGroupPurchaseVal = rr.purchaseValue ?? baseTxns.reduce((s, t) => s + t.grossPurchaseValue, 0);
      const totalGroupPoCount = rr.poCount ?? baseTxns.length;

      const summaryCards = [
        { label: 'Consolidated POs', value: formatCount(totalGroupPoCount) },
        { label: 'Purchase MT', value: `${formatQuantityMT(totalGroupPurchaseMt)} MT` },
        { label: 'Purchase Value', value: formatCurrencyINR(totalGroupPurchaseVal, financialUnit) },
        { label: 'Inspection MRs', value: formatCount(rr.mrCount) },
        { label: 'Received MT', value: `${formatQuantityMT(rr.totalMt)} MT` },
        { label: 'Rating / Score', value: hasInspections ? `${rr.tier} (${formatScore(rr.performanceScore)})` : 'No Insp' }
      ];

      if (perfTab === 'associated') {
        const isSupplierBreakdown = rr.groupType === 'UNGROUPED' || rr.groupMode === 'associated';
        const bySub = new Map<
          string,
          {
            subBroker: string;
            isMainSelf: boolean;
            pos: Set<string>;
            purchaseMt: number;
            purchaseVal: number;
            txns: ReportTransactionLine[];
            mrs: Set<string>;
            mt: number;
            value: number;
            wMoist: number;
            wGd: number;
            wExcessMoist: number;
            wDust: number;
            wNcv: number;
            wCt: number;
            wSum: number;
            lotCount: number;
            records: MillInspectionQualityRecord[];
          }
        >();

        const ensureSub = (rawSub: string) => {
          const clean = String(rawSub || 'Direct').trim() || 'Direct';
          const k = norm(clean);
          if (!bySub.has(k)) {
            bySub.set(k, {
              subBroker: clean,
              isMainSelf: !isSupplierBreakdown && k === norm(rr.key),
              pos: new Set(),
              purchaseMt: 0,
              purchaseVal: 0,
              txns: [],
              mrs: new Set(),
              mt: 0,
              value: 0,
              wMoist: 0,
              wGd: 0,
              wExcessMoist: 0,
              wDust: 0,
              wNcv: 0,
              wCt: 0,
              wSum: 0,
              lotCount: 0,
              records: []
            });
          }
          return bySub.get(k)!;
        };

        baseTxns.forEach(t => {
          const subKey = isSupplierBreakdown
            ? resolveBusinessDimensionBroker('Direct', t.supplier)
            : resolveBusinessDimensionBroker(t.individualBroker || t.broker, t.supplier);
          const b = ensureSub(subKey);
          if (t.poNo && t.poNo !== '-' && t.poNo !== 'Pending P.O.') b.pos.add(norm(t.poNo));
          b.purchaseMt += Number(t.quantityMT || 0);
          b.purchaseVal += Number(t.grossPurchaseValue || 0);
          b.txns.push(t);
        });

        baseRecords.forEach((rec, i) => {
          const subKey = isSupplierBreakdown
            ? resolveBusinessDimensionBroker('Direct', rec.supplier)
            : resolveBusinessDimensionBroker(rec.individualBroker || rec.broker, rec.supplier);
          const b = ensureSub(subKey);
          b.mrs.add(rec.mrNo || `MR-${i}`);
          if (rec.poNo && rec.poNo !== '-' && rec.poNo !== 'Pending P.O.') b.pos.add(norm(rec.poNo));
          const wt = rec.receivedMt > 0 ? rec.receivedMt : 1;
          b.lotCount += 1;
          b.mt += rec.receivedMt;
          b.value += rec.estimatedValue;
          b.wMoist += rec.actualMoisture * wt;
          b.wGd += rec.gradeDownPct * wt;
          b.wExcessMoist += rec.excessMoisture * wt;
          b.wDust += rec.dustPct * wt;
          b.wNcv += rec.ncvPct * wt;
          b.wCt += rec.ctPct * wt;
          b.wSum += wt;
          b.records.push(rec);
        });

        const totalSubPurchaseVal = Array.from(bySub.values()).reduce((s, r) => s + r.purchaseVal, 0);
        const assocRows = Array.from(bySub.values())
          .map(b => {
            const denom = b.wSum > 0 ? b.wSum : 1;
            const avgGd = b.lotCount > 0 ? b.wGd / denom : 0;
            const avgMoist = b.lotCount > 0 ? b.wMoist / denom : 0;
            const avgExcMoist = b.lotCount > 0 ? b.wExcessMoist / denom : 0;
            const avgDust = b.lotCount > 0 ? b.wDust / denom : 0;
            const avgNcv = b.lotCount > 0 ? b.wNcv / denom : 0;
            const avgCt = b.lotCount > 0 ? b.wCt / denom : 0;
            const score =
              b.lotCount > 0
                ? Math.max(
                    0,
                    Math.min(
                      100,
                      Number(
                        (
                          100 -
                          Math.min(35, avgGd * 2.5) -
                          Math.min(30, avgExcMoist * 4.0) -
                          Math.min(15, avgDust * 3.0) -
                          Math.min(10, avgNcv * 3.0) -
                          Math.min(10, avgCt * 2.5)
                        ).toFixed(1)
                      )
                    )
                  )
                : 0;
            return {
              ...b,
              poCount: b.pos.size || b.txns.length,
              mrCount: b.mrs.size,
              groupSharePct: totalSubPurchaseVal > 0 ? (b.purchaseVal / totalSubPurchaseVal) * 100 : 0,
              avgMoist,
              avgGd,
              score
            };
          })
          .sort((a, b) => b.purchaseVal - a.purchaseVal || b.mt - a.mt);

        const columns: EnterpriseTableColumn<typeof assocRows[number]>[] = [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          {
            key: 'subBroker',
            label: isSupplierBreakdown ? 'Supplier Name' : 'Associated / Sub-Broker',
            clickable: true,
            onClick: (row) => {
              if (row.txns.length > 0) {
                onPushNode({
                  type: 'transactions',
                  title: `${row.subBroker} — ${isSupplierBreakdown ? 'SUPPLIER' : 'SUB-BROKER'} PURCHASE POs`,
                  reportingPeriod: current.reportingPeriod,
                  records: row.txns
                });
              } else {
                onPushNode({
                  type: 'moisture_detail',
                  title: `${row.subBroker} — INSPECTION DETAILS`,
                  reportingPeriod: current.reportingPeriod,
                  records: row.records
                });
              }
            },
            getValue: (row) => (row.isMainSelf ? `${row.subBroker} (Main Self)` : row.subBroker)
          },
          {
            key: 'poCount',
            label: 'PO Count',
            type: 'count',
            totalMode: 'sum',
            clickable: true,
            onClick: (row) =>
              onPushNode({
                type: 'transactions',
                title: `${row.subBroker} — PURCHASE POs`,
                reportingPeriod: current.reportingPeriod,
                records: row.txns
              }),
            getValue: (row) => row.poCount
          },
          { key: 'purchaseMt', label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: (row) => row.purchaseMt },
          { key: 'purchaseVal', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: (row) => row.purchaseVal },
          { key: 'groupSharePct', label: 'Group Share %', type: 'percent', grandTotalValue: 100, getValue: (row) => row.groupSharePct },
          {
            key: 'mrCount',
            label: 'Insp MRs',
            type: 'count',
            totalMode: 'sum',
            clickable: true,
            onClick: (row) =>
              onPushNode({
                type: 'moisture_detail',
                title: `${row.subBroker} — INSPECTION DETAILS`,
                reportingPeriod: current.reportingPeriod,
                records: row.records
              }),
            getValue: (row) => row.mrCount
          },
          { key: 'mt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: (row) => row.mt },
          { key: 'avgMoist', label: 'Avg Moisture %', type: 'percent', getValue: (row) => row.avgMoist },
          { key: 'avgGd', label: 'Avg Grade Down %', type: 'percent', getValue: (row) => row.avgGd },
          {
            key: 'score',
            label: 'Score',
            type: 'score',
            getValue: (row) => (row.lotCount > 0 ? row.score : 0),
            renderCell: (row) => (row.lotCount > 0 ? formatScore(row.score) : '—')
          }
        ];
        return {
          summaryCards,
          columns,
          rows: assocRows,
          supplierOptions: supps,
          gradeOptions: grades,
          exportFileName: `${rr.key}_associated_brokers`,
          extraContent:
            rr.groupType === 'UNGROUPED' ? (
              <div className="text-xs text-[#92400E] bg-[#FFFBEB] border border-[#F5B942] rounded-lg px-3 py-2">
                {rr.ungroupedSource === 'DIRECT_SUPPLIER'
                  ? 'Direct purchase entry resolved Supplier Name wise.'
                  : 'Ungrouped broker / sub-broker not mapped under a Master Broker group in broker_gropu; shown individually with its supplier breakdown.'}
              </div>
            ) : rr.groupMode === 'associated' ? (
              <div className="text-xs text-[#404040] px-1">
                Associated Broker Wise · Breakdown by <span className="font-semibold text-[#111111]">Supplier Name</span>
              </div>
            ) : assocInfo && assocInfo.subBrokers.length > 0 ? (
              <div className="text-xs text-[#404040] px-1">
                Mapped Sub-Brokers in <span className="font-semibold text-[#111111]">broker_gropu</span> ({assocInfo.subBrokers.length}):{' '}
                <span className="font-semibold text-[#111111]">{assocInfo.subBrokers.join(' · ')}</span>
              </div>
            ) : undefined
        };
      }

      if (perfTab === 'po_register') {
        const totalMt = baseTxns.reduce((s, t) => s + t.quantityMT, 0);
        const totalVal = baseTxns.reduce((s, t) => s + t.grossPurchaseValue, 0);
        const avgRate = totalMt > 0 ? totalVal / (totalMt * 10) : 0;
        const columns: EnterpriseTableColumn<ReportTransactionLine>[] = [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo, current.reportingPeriod), getValue: r => r.poNo },
          { key: 'date', label: 'PO Date', type: 'date', getValue: r => r.date },
          { key: 'saudaNo', label: 'Sauda No', getValue: r => r.saudaNo },
          { key: 'individualBroker', label: 'Sub-Broker', getValue: r => r.individualBroker || r.broker },
          { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
          { key: 'area', label: 'Area', getValue: r => r.area },
          { key: 'grade', label: 'Grade', getValue: r => r.grade },
          { key: 'quantityMT', label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: r => r.quantityMT },
          { key: 'arrivedWeightMT', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrivedWeightMT },
          { key: 'purchaseRate', label: 'Rate', type: 'rate', grandTotalValue: avgRate, getValue: r => r.purchaseRate },
          { key: 'grossPurchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.grossPurchaseValue }
        ];
        return {
          summaryCards,
          columns,
          rows: baseTxns,
          supplierOptions: supps,
          gradeOptions: grades,
          exportFileName: `${rr.key}_purchase_orders`
        };
      }

      if (perfTab === 'grade_down') {
        const rows = baseRecords.filter(r => r.gradeDownPct > 0 || Number(r.gradeDownAmt || 0) > 0);
        const columns: EnterpriseTableColumn<MillInspectionQualityRecord>[] = [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
          { key: 'date', label: 'MR Date', type: 'date', getValue: r => r.date },
          { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
          { key: 'individualBroker', label: 'Individual Broker', getValue: r => r.individualBroker || r.broker },
          { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
          { key: 'arrivalGrade', label: 'Arrival Grade', getValue: r => r.arrivalGrade || r.grade },
          { key: 'inspectionGrade', label: 'Inspection Grade', getValue: r => r.inspectionGrade || r.grade },
          { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
          { key: 'gradeDownPct', label: 'Grade Down %', type: 'percent', getValue: r => r.gradeDownPct },
          { key: 'gradeDownAmt', label: 'Grade Down Deduction', type: 'currency', totalMode: 'sum', getValue: r => Number(r.gradeDownAmt || 0) }
        ];
        return { summaryCards, columns, rows, supplierOptions: supps, gradeOptions: grades, exportFileName: `${rr.key}_grade_down` };
      }

      if (perfTab === 'moisture') {
        const columns: EnterpriseTableColumn<MillInspectionQualityRecord>[] = [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
          { key: 'date', label: 'MR Date', type: 'date', getValue: r => r.date },
          { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
          { key: 'individualBroker', label: 'Individual Broker', getValue: r => r.individualBroker || r.broker },
          { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
          { key: 'grade', label: 'Grade', getValue: r => r.grade },
          { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
          { key: 'actualMoisture', label: 'Actual Moisture %', type: 'percent', grandTotalValue: rr.avgMoisture, getValue: r => r.actualMoisture },
          { key: 'moistureLimit', label: 'Limit %', type: 'percent', getValue: r => r.moistureLimit },
          { key: 'excessMoisture', label: 'Excess Moisture %', type: 'percent', getValue: r => r.excessMoisture },
          { key: 'moistureDeductionAmt', label: 'Moisture Deduction', type: 'currency', totalMode: 'sum', getValue: r => Number(r.moistureDeductionAmt || 0) }
        ];
        return { summaryCards, columns, rows: baseRecords, supplierOptions: supps, gradeOptions: grades, exportFileName: `${rr.key}_moisture` };
      }

      if (perfTab === 'deductions') {
        const rows = baseRecords.filter(r => Number(r.totalDeductionAmt || 0) > 0 || Number(r.moistureDeductionAmt || 0) > 0 || Number(r.gradeDownAmt || 0) > 0);
        const columns: EnterpriseTableColumn<MillInspectionQualityRecord>[] = [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
          { key: 'date', label: 'MR Date', type: 'date', getValue: r => r.date },
          { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
          { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
          { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
          { key: 'moistDed', label: 'Moisture Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.moistureDeductionAmt || 0) },
          { key: 'gdDed', label: 'Grade Down Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.gradeDownAmt || 0) },
          { key: 'dustDed', label: 'Dust Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.dustDeductionAmt || 0) },
          { key: 'otherDed', label: 'Other Quality Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.ncvDeductionAmt || 0) + Number(r.habijabiDeductionAmt || 0) + Number(r.chattaDeductionAmt || 0) + Number(r.ropeDeductionAmt || 0) + Number(r.ctDeductionAmt || 0) + Number(r.otherDeductionAmt || 0) },
          { key: 'totalDed', label: 'Total Deduction', type: 'currency', totalMode: 'sum', getValue: r => Number(r.totalDeductionAmt || 0) }
        ];
        return { summaryCards, columns, rows, supplierOptions: supps, gradeOptions: grades, exportFileName: `${rr.key}_quality_deductions` };
      }

      // Default tab: mr_wise
      const columns: EnterpriseTableColumn<MillInspectionQualityRecord>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'date', label: 'MR Date', type: 'date', getValue: r => r.date },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'individualBroker', label: 'Individual Broker', getValue: r => r.individualBroker || r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'grade', label: 'Grade', getValue: r => r.grade },
        { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
        { key: 'actualMoisture', label: 'Moisture %', type: 'percent', grandTotalValue: rr.avgMoisture, getValue: r => r.actualMoisture },
        { key: 'gradeDownPct', label: 'Grade Down %', type: 'percent', grandTotalValue: rr.avgGradeDown, getValue: r => r.gradeDownPct },
        { key: 'dustPct', label: 'Dust %', type: 'percent', getValue: r => r.dustPct },
        { key: 'ncvPct', label: 'NCV %', type: 'percent', getValue: r => r.ncvPct },
        { key: 'ctPct', label: 'CT %', type: 'percent', getValue: r => r.ctPct }
      ];
      return { summaryCards, columns, rows: baseRecords, supplierOptions: supps, gradeOptions: grades, exportFileName: `${rr.key}_mr_inspection` };
    }

    // 3. MOISTURE DETAILS POPUP (Section 05 exact specification)
    if (current.type === 'moisture_detail') {
      const base = filterBySubSelects(current.records);
      const { supps, grades } = collectOptions(current.records);
      const allWeight = base.reduce((s, r) => s + (r.receivedMt > 0 ? r.receivedMt : 1), 0);
      const allRecMt = base.reduce((s, r) => s + r.receivedMt, 0);
      const avgMoist = allWeight > 0 ? base.reduce((s, r) => s + r.actualMoisture * (r.receivedMt > 0 ? r.receivedMt : 1), 0) / allWeight : 0;
      const excessList = base.filter(r => r.excessMoisture > 0.01);
      const dedList = base.filter(r => Number(r.moistureDeductionAmt || 0) > 0);
      const totalMoistDed = base.reduce((s, r) => s + Number(r.moistureDeductionAmt || 0), 0);
      const incidencePct = base.length > 0 ? (excessList.length / base.length) * 100 : 0;

      const shownRows =
        moistureSubMode === 'excess' ? excessList : moistureSubMode === 'deduction' ? dedList : base;

      const columns: EnterpriseTableColumn<MillInspectionQualityRecord>[] = [
        { key: 'sl', label: 'Sl No', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'date', label: 'MR Date', type: 'date', getValue: r => r.date },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'saudaNo', label: 'Sauda No', getValue: r => r.saudaNo },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'individualBroker', label: 'Individual Broker', getValue: r => r.individualBroker || r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'area', label: 'Area', getValue: r => r.area },
        { key: 'agency', label: 'Agency', getValue: r => r.agency },
        { key: 'grade', label: 'Grade', getValue: r => r.grade },
        { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
        { key: 'actualMoisture', label: 'Actual Moisture %', type: 'percent', grandTotalValue: avgMoist, getValue: r => r.actualMoisture },
        { key: 'moistureLimit', label: 'Applicable Limit %', type: 'percent', getValue: r => r.moistureLimit },
        { key: 'excessMoisture', label: 'Excess Moisture %', type: 'percent', getValue: r => r.excessMoisture },
        { key: 'moistureDeductionAmt', label: 'Moisture Deduction Amt', type: 'currency', totalMode: 'sum', getValue: r => Number(r.moistureDeductionAmt || 0) }
      ];

      return {
        summaryCards: [
          {
            label: 'Total Inspected MRs',
            value: formatCount(base.length),
            active: moistureSubMode === 'all',
            onClick: () => setMoistureSubMode('all')
          },
          { label: 'Received Quantity MT', value: `${formatQuantityMT(allRecMt)} MT` },
          { label: 'Average Moisture %', value: formatPercent(avgMoist) },
          {
            label: 'Excess Moisture MRs',
            value: formatCount(excessList.length),
            active: moistureSubMode === 'excess',
            onClick: () => setMoistureSubMode('excess')
          },
          { label: 'Excess Moisture Incidence %', value: formatPercent(incidencePct) },
          {
            label: 'Moisture Deduction Amount',
            value: formatCurrencyINR(totalMoistDed, financialUnit),
            active: moistureSubMode === 'deduction',
            onClick: () => setMoistureSubMode('deduction')
          }
        ],
        columns,
        rows: shownRows,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: 'moisture_mr_details'
      };
    }

    // 4. GRADE DOWN DETAILS POPUP (Section 22)
    if (current.type === 'grade_down_detail') {
      const base = filterBySubSelects(current.records);
      const { supps, grades } = collectOptions(current.records);
      const affected = base.filter(r => r.gradeDownPct > 0 || Number(r.gradeDownAmt || 0) > 0);
      const shownRows = gdSubMode === 'affected' ? affected : base;
      const gdMt = affected.reduce((s, r) => s + r.receivedMt, 0);
      const gdDed = affected.reduce((s, r) => s + Number(r.gradeDownAmt || 0), 0);
      const gdPctIncidence = base.length > 0 ? (affected.length / base.length) * 100 : 0;

      const columns: EnterpriseTableColumn<MillInspectionQualityRecord>[] = [
        { key: 'sl', label: 'Sl No', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'date', label: 'MR Date', type: 'date', getValue: r => r.date },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'individualBroker', label: 'Individual Broker', getValue: r => r.individualBroker || r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'arrivalGrade', label: 'Arrival Grade', getValue: r => r.arrivalGrade || r.grade },
        { key: 'inspectionGrade', label: 'Inspection Grade', getValue: r => r.inspectionGrade || r.grade },
        { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
        { key: 'gradeDownPct', label: 'Grade Down %', type: 'percent', getValue: r => r.gradeDownPct },
        { key: 'gradeDownAmt', label: 'Grade Down Deduction', type: 'currency', totalMode: 'sum', getValue: r => Number(r.gradeDownAmt || 0) }
      ];

      return {
        summaryCards: [
          { label: 'Total Inspected MRs', value: formatCount(base.length), active: gdSubMode === 'all', onClick: () => setGdSubMode('all') },
          { label: 'Grade Down MRs', value: formatCount(affected.length), active: gdSubMode === 'affected', onClick: () => setGdSubMode('affected') },
          { label: 'Grade Down Quantity MT', value: `${formatQuantityMT(gdMt)} MT` },
          { label: 'Grade Down Incidence %', value: formatPercent(gdPctIncidence) },
          { label: 'Grade Down Deduction', value: formatCurrencyINR(gdDed, financialUnit) }
        ],
        columns,
        rows: shownRows,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: 'grade_down_mr_details'
      };
    }

    // 5. QUALITY PARAMETER DETAILS (Dust, NCV, Habijabi, Chatta, Rope, CT, Consolidated)
    if (current.type === 'quality_param_detail') {
      const base = filterBySubSelects(current.records);
      const { supps, grades } = collectOptions(current.records);
      const totalMt = base.reduce((s, r) => s + r.receivedMt, 0);
      const columns: EnterpriseTableColumn<MillInspectionQualityRecord>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'date', label: 'MR Date', type: 'date', getValue: r => r.date },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'individualBroker', label: 'Individual Broker', getValue: r => r.individualBroker || r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'grade', label: 'Grade', getValue: r => r.grade },
        { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt }
      ];
      if (current.param === 'dust' || current.param === 'consolidated') {
        columns.push({ key: 'dustPct', label: 'Dust %', type: 'percent', getValue: r => r.dustPct });
        columns.push({ key: 'dustDed', label: 'Dust Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.dustDeductionAmt || 0) });
      }
      if (current.param === 'ncv' || current.param === 'consolidated') {
        columns.push({ key: 'ncvPct', label: 'NCV %', type: 'percent', getValue: r => r.ncvPct });
        columns.push({ key: 'ncvDed', label: 'NCV Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.ncvDeductionAmt || 0) });
      }
      if (current.param === 'habijabi' || current.param === 'consolidated') {
        columns.push({ key: 'habijabiKg', label: 'Habijabi (Kg)', type: 'qtl', totalMode: 'sum', getValue: r => r.habijabiKg });
      }
      if (current.param === 'chatta' || current.param === 'consolidated') {
        columns.push({ key: 'chottaKg', label: 'Chatta (Kg)', type: 'qtl', totalMode: 'sum', getValue: r => r.chottaKg });
      }
      if (current.param === 'rope' || current.param === 'consolidated') {
        columns.push({ key: 'ropesKg', label: 'Rope (Kg)', type: 'qtl', totalMode: 'sum', getValue: r => r.ropesKg });
      }
      if (current.param === 'ct' || current.param === 'consolidated') {
        columns.push({ key: 'ctPct', label: 'CT %', type: 'percent', getValue: r => r.ctPct });
      }
      columns.push({ key: 'totalDed', label: 'Total Quality Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.totalDeductionAmt || 0) });

      return {
        summaryCards: [
          { label: 'Inspected MRs', value: formatCount(base.length) },
          { label: 'Received MT', value: `${formatQuantityMT(totalMt)} MT` },
          { label: 'Total Deduction', value: formatCurrencyINR(base.reduce((s, r) => s + Number(r.totalDeductionAmt || 0), 0), financialUnit) }
        ],
        columns,
        rows: base,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: `${current.param}_quality_details`
      };
    }

    // 6. PAYMENT VOUCHERS POPUP (Section 25 & 28)
    if (current.type === 'payment_vouchers') {
      const base = filterBySubSelects(current.vouchers);
      const { supps, grades } = collectOptions(current.vouchers);
      const totalGradeDown = base.reduce((s, v) => s + Number(v.gradeDownDeductionAmt || 0), 0);

      if (current.filterMode === 'grade_down') {
        const totalQtl = base.reduce((s, v) => s + Number(v.quantityQtl || 0), 0);
        const gdColumns: EnterpriseTableColumn<PaymentOperationsVoucher>[] = [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'voucherNo', label: 'Voucher No', getValue: v => v.voucherNo },
          { key: 'date', label: 'Payment Date', type: 'date', getValue: v => v.date },
          { key: 'mrNo', label: 'MR No', clickable: true, onClick: v => pushMr(v.mrNo, v.poNo), getValue: v => v.mrNo },
          { key: 'poNo', label: 'PO No', clickable: true, onClick: v => pushPo(v.poNo), getValue: v => v.poNo },
          { key: 'broker', label: 'Master Broker', getValue: v => v.broker },
          { key: 'individualBroker', label: 'Individual Broker', getValue: v => v.individualBroker || v.broker },
          { key: 'supplier', label: 'Supplier', getValue: v => v.supplier },
          { key: 'grade', label: 'Grade', getValue: v => v.grade },
          { key: 'quantityQtl', label: 'Weight (Qtl)', type: 'qtl', totalMode: 'sum', getValue: v => Number(v.quantityQtl || 0) },
          { key: 'gradeDownDeductionAmt', label: 'Grade Down Ded.', type: 'currency', totalMode: 'sum', getValue: v => Number(v.gradeDownDeductionAmt || 0) }
        ];
        return {
          summaryCards: [
            { label: 'Vouchers', value: formatCount(base.length) },
            { label: 'Weight (Qtl)', value: `${formatQuantityMT(totalQtl, 2)} Qtl` },
            { label: 'Grade Down Ded.', value: formatCurrencyINR(totalGradeDown, financialUnit) }
          ],
          columns: gdColumns,
          rows: base,
          supplierOptions: supps,
          gradeOptions: grades,
          exportFileName: 'grade_down_deductions'
        };
      }

      const totalPayable = base.reduce((s, v) => s + v.payableAmount, 0);
      const totalPaid = base.reduce((s, v) => s + v.paidAmount, 0);
      const totalAdv = base.reduce((s, v) => s + Number(v.advancePaidAmt || 0), 0);
      const totalPrem = base.reduce((s, v) => s + v.premiumAmount, 0);
      const outstanding = Math.max(0, totalPayable - totalPaid);

      const columns: EnterpriseTableColumn<PaymentOperationsVoucher>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'voucherNo', label: 'Voucher No', getValue: v => v.voucherNo },
        { key: 'date', label: 'Payment Date', type: 'date', getValue: v => v.date },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: v => pushMr(v.mrNo, v.poNo), getValue: v => v.mrNo },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: v => pushPo(v.poNo), getValue: v => v.poNo },
        { key: 'broker', label: 'Master Broker', getValue: v => v.broker },
        { key: 'individualBroker', label: 'Individual Broker', getValue: v => v.individualBroker || v.broker },
        { key: 'supplier', label: 'Supplier', getValue: v => v.supplier },
        { key: 'payableAmount', label: 'Payable Amount', type: 'currency', totalMode: 'sum', getValue: v => v.payableAmount },
        { key: 'advancePaidAmt', label: 'Advance Paid', type: 'currency', totalMode: 'sum', getValue: v => Number(v.advancePaidAmt || 0) },
        { key: 'paidAmount', label: 'Paid Amount', type: 'currency', totalMode: 'sum', getValue: v => v.paidAmount },
        { key: 'outstanding', label: 'Outstanding Amt', type: 'currency', totalMode: 'sum', getValue: v => Math.max(0, v.payableAmount - v.paidAmount) },
        { key: 'premiumAmount', label: 'Premium', type: 'currency', totalMode: 'sum', getValue: v => v.premiumAmount },
        { key: 'gradeDownDeductionAmt', label: 'Grade Down Ded.', type: 'currency', totalMode: 'sum', getValue: v => Number(v.gradeDownDeductionAmt || 0) },
        { key: 'status', label: 'Status', align: 'center', getValue: v => v.status }
      ];

      return {
        summaryCards: [
          { label: 'Vouchers', value: formatCount(base.length) },
          { label: 'Payable Amount', value: formatCurrencyINR(totalPayable, financialUnit) },
          { label: 'Advance Paid', value: formatCurrencyINR(totalAdv, financialUnit) },
          { label: 'Payment Made', value: formatCurrencyINR(totalPaid, financialUnit) },
          { label: 'Outstanding', value: formatCurrencyINR(outstanding, financialUnit) },
          { label: 'Total Premium', value: formatCurrencyINR(totalPrem, financialUnit) },
          ...(totalGradeDown > 0 ? [{ label: 'Grade Down Ded.', value: formatCurrencyINR(totalGradeDown, financialUnit) }] : [])
        ],
        columns,
        rows: base,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: 'payment_vouchers'
      };
    }

    // 7. ADVANCE ELIGIBLE MRS
    if (current.type === 'advance_mrs') {
      const base = filterBySubSelects(current.records);
      const { supps, grades } = collectOptions(current.records);
      const columns: EnterpriseTableColumn<AdvanceEligibleMrRecord>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'date', label: 'MR Date', type: 'date', getValue: r => r.date },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'lorryNo', label: 'Lorry No', getValue: r => r.lorryNo },
        { key: 'arrWtMt', label: 'Arrived MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrWtMt },
        { key: 'materialValue', label: 'Material Value', type: 'currency', totalMode: 'sum', getValue: r => r.materialValue },
        { key: 'eligibleAdvancePct', label: 'Eligible %', type: 'percent', getValue: r => r.eligibleAdvancePct },
        { key: 'eligibleAdvanceAmt', label: 'Eligible Amt', type: 'currency', totalMode: 'sum', getValue: r => r.eligibleAdvanceAmt },
        { key: 'paidAdvanceAmt', label: 'Paid Advance', type: 'currency', totalMode: 'sum', getValue: r => r.paidAdvanceAmt },
        { key: 'pendingAdvanceAmt', label: 'Pending Advance', type: 'currency', totalMode: 'sum', getValue: r => r.pendingAdvanceAmt },
        { key: 'advanceStatus', label: 'Status', align: 'center', getValue: r => r.advanceStatus }
      ];
      return {
        summaryCards: [
          { label: 'Eligible MRs', value: formatCount(base.length) },
          { label: 'Eligible Advance', value: formatCurrencyINR(base.reduce((s, r) => s + r.eligibleAdvanceAmt, 0), financialUnit) },
          { label: 'Advance Paid', value: formatCurrencyINR(base.reduce((s, r) => s + r.paidAdvanceAmt, 0), financialUnit) },
          { label: 'Pending Advance', value: formatCurrencyINR(base.reduce((s, r) => s + r.pendingAdvanceAmt, 0), financialUnit) }
        ],
        columns,
        rows: base,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: 'advance_eligible_mrs'
      };
    }

    // 8. SETTLEMENT REGISTER
    if (current.type === 'settlement_mrs') {
      const base = filterBySubSelects(current.records);
      const { supps, grades } = collectOptions(current.records);
      const totalDeliveryClaim = base.reduce((s, r) => s + Number(r.deliveryClaimAmt || 0), 0);

      if (current.filterMode === 'delivery_claim') {
        const dcColumns: EnterpriseTableColumn<SettlementRegisterRecord>[] = [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
          { key: 'date', label: 'Settlement Date', type: 'date', getValue: r => r.date },
          { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
          { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
          { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
          { key: 'weightMt', label: 'Weight MT', type: 'mt', totalMode: 'sum', getValue: r => r.weightMt },
          { key: 'deliveryClaimAmt', label: 'Delivery Claim', type: 'currency', totalMode: 'sum', getValue: r => Number(r.deliveryClaimAmt || 0) },
          { key: 'status', label: 'Status', align: 'center', getValue: r => r.status }
        ];
        return {
          summaryCards: [
            { label: 'Settled MRs', value: formatCount(base.length) },
            { label: 'Settled Weight MT', value: `${formatQuantityMT(base.reduce((s, r) => s + r.weightMt, 0))} MT` },
            { label: 'Delivery Claim', value: formatCurrencyINR(totalDeliveryClaim, financialUnit) }
          ],
          columns: dcColumns,
          rows: base,
          supplierOptions: supps,
          gradeOptions: grades,
          exportFileName: 'delivery_claim_settlements'
        };
      }

      const columns: EnterpriseTableColumn<SettlementRegisterRecord>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'date', label: 'Settlement Date', type: 'date', getValue: r => r.date },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'weightMt', label: 'Weight MT', type: 'mt', totalMode: 'sum', getValue: r => r.weightMt },
        { key: 'materialValue', label: 'Material Value', type: 'currency', totalMode: 'sum', getValue: r => r.materialValue },
        { key: 'moistureSett', label: 'Moisture Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.moistureSett },
        { key: 'gdSett', label: 'GD Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.gdSett },
        { key: 'deliveryClaimAmt', label: 'Delivery Claim', type: 'currency', totalMode: 'sum', getValue: r => Number(r.deliveryClaimAmt || 0) },
        { key: 'shortExcessAmt', label: 'Short/Excess', type: 'currency', totalMode: 'sum', getValue: r => r.shortExcessAmt },
        { key: 'totalDeductionAmt', label: 'Total Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.totalDeductionAmt },
        { key: 'netPayableAmt', label: 'Net Payable', type: 'currency', totalMode: 'sum', getValue: r => r.netPayableAmt },
        { key: 'status', label: 'Status', align: 'center', getValue: r => r.status }
      ];
      return {
        summaryCards: [
          { label: 'Settled MRs', value: formatCount(base.length) },
          { label: 'Settled Weight MT', value: `${formatQuantityMT(base.reduce((s, r) => s + r.weightMt, 0))} MT` },
          ...(totalDeliveryClaim > 0 ? [{ label: 'Delivery Claim', value: formatCurrencyINR(totalDeliveryClaim, financialUnit) }] : []),
          { label: 'Total Deductions', value: formatCurrencyINR(base.reduce((s, r) => s + r.totalDeductionAmt, 0), financialUnit) },
          { label: 'Net Settlement', value: formatCurrencyINR(base.reduce((s, r) => s + r.netPayableAmt, 0), financialUnit) }
        ],
        columns,
        rows: base,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: 'settlement_register'
      };
    }

    // 9. DELIVERY CLAIMS
    if (current.type === 'delivery_claims') {
      const base = filterBySubSelects(current.records);
      const { supps, grades } = collectOptions(current.records);
      const delayed = base.filter(r => r.isDelayed);
      const avgDelay = delayed.length > 0 ? delayed.reduce((s, r) => s + r.detentionDays, 0) / delayed.length : 0;
      const columns: EnterpriseTableColumn<DeliveryClaimRecord>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'deliveryDueDate', label: 'Due Date', type: 'date', getValue: r => r.deliveryDueDate },
        { key: 'arrivalDate', label: 'Arrival Date', type: 'date', getValue: r => r.arrivalDate },
        { key: 'graceDays', label: 'Grace Days', type: 'count', getValue: r => r.graceDays },
        { key: 'detentionDays', label: 'Delay Days', type: 'count', getValue: r => r.detentionDays },
        { key: 'weightMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.weightMt },
        { key: 'penaltyRate', label: 'Claim Rate', type: 'rate', getValue: r => r.penaltyRate },
        { key: 'claimAmt', label: 'Claim Amount', type: 'currency', totalMode: 'sum', getValue: r => r.claimAmt }
      ];
      return {
        summaryCards: [
          { label: 'Deliveries', value: formatCount(base.length) },
          { label: 'Delayed Deliveries', value: formatCount(delayed.length) },
          { label: 'Avg Delay Days', value: `${avgDelay.toFixed(1)} Days` },
          { label: 'Delivery Claim Amount', value: formatCurrencyINR(base.reduce((s, r) => s + r.claimAmt, 0), financialUnit) }
        ],
        columns,
        rows: base,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: 'delivery_claims'
      };
    }

    // 10. SHORT & EXCESS
    if (current.type === 'short_excess') {
      const base = current.records.filter(r => !subSupplierFilter || norm(r.supplier) === norm(subSupplierFilter));
      const supps = Array.from(new Set(current.records.map(r => r.supplier).filter(Boolean))).sort();

      if (current.filterMode === 'weight') {
        const weightColumns: EnterpriseTableColumn<ShortExcessSummaryItem>[] = [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
          { key: 'saudaNo', label: 'Sauda No', getValue: r => r.saudaNo || '-' },
          { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
          { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
          { key: 'contractMt', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.contractMt },
          { key: 'totalReceivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.totalReceivedMt },
          { key: 'deductionQtyMt', label: 'Short Weight MT', type: 'mt', totalMode: 'sum', getValue: r => r.deductionQtyMt },
          { key: 'saudaRate', label: 'Contract Rate', type: 'rate', getValue: r => Number(r.saudaRate || 0) },
          { key: 'weightDeductionAmt', label: 'Short Weight Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.weightDeductionAmt || 0) },
          { key: 'policyLabel', label: 'Policy Status', getValue: r => r.policyLabel }
        ];
        return {
          summaryCards: [
            { label: 'Applicable POs', value: formatCount(base.length) },
            { label: 'Short Weight MT', value: `${formatQuantityMT(base.reduce((s, r) => s + Number(r.deductionQtyMt || 0), 0))} MT` },
            { label: 'Short Weight Deduction', value: formatCurrencyINR(base.reduce((s, r) => s + Number(r.weightDeductionAmt || 0), 0), financialUnit) }
          ],
          columns: weightColumns,
          rows: base,
          supplierOptions: supps,
          gradeOptions: [],
          exportFileName: 'short_weight_deductions'
        };
      }

      if (current.filterMode === 'excess') {
        const excessColumns: EnterpriseTableColumn<ShortExcessSummaryItem>[] = [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
          { key: 'saudaNo', label: 'Sauda No', getValue: r => r.saudaNo || '-' },
          { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
          { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
          { key: 'contractMt', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.contractMt },
          { key: 'totalReceivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.totalReceivedMt },
          { key: 'deductionQtyMt', label: 'Excess MT', type: 'mt', totalMode: 'sum', getValue: r => r.deductionQtyMt },
          { key: 'saudaRate', label: 'Contract Rate', type: 'rate', getValue: r => Number(r.saudaRate || 0) },
          { key: 'lastMrRate', label: 'Last MR Rate', type: 'rate', getValue: r => Number(r.lastMrRate || 0) },
          { key: 'rateDeductionAmt', label: 'Excess Deduction', type: 'currency', totalMode: 'sum', getValue: r => Number(r.rateDeductionAmt || 0) },
          { key: 'policyLabel', label: 'Policy Status', getValue: r => r.policyLabel }
        ];
        return {
          summaryCards: [
            { label: 'Applicable POs', value: formatCount(base.length) },
            { label: 'Excess MT', value: `${formatQuantityMT(base.reduce((s, r) => s + Number(r.deductionQtyMt || 0), 0))} MT` },
            { label: 'Excess Deduction', value: formatCurrencyINR(base.reduce((s, r) => s + Number(r.rateDeductionAmt || 0), 0), financialUnit) }
          ],
          columns: excessColumns,
          rows: base,
          supplierOptions: supps,
          gradeOptions: [],
          exportFileName: 'excess_deductions'
        };
      }

      const columns: EnterpriseTableColumn<ShortExcessSummaryItem>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'saudaNo', label: 'Sauda No', getValue: r => r.saudaNo || '-' },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'contractMt', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.contractMt },
        { key: 'totalReceivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.totalReceivedMt },
        { key: 'deductionQtyMt', label: 'Variation MT', type: 'mt', totalMode: 'sum', getValue: r => r.deductionQtyMt },
        { key: 'saudaRate', label: 'Contract Rate', type: 'rate', getValue: r => Number(r.saudaRate || 0) },
        { key: 'lastMrRate', label: 'Last MR Rate', type: 'rate', getValue: r => Number(r.lastMrRate || 0) },
        { key: 'weightDeductionAmt', label: 'Weight Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.weightDeductionAmt || 0) },
        { key: 'rateDeductionAmt', label: 'Rate Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.rateDeductionAmt || 0) },
        { key: 'deductionAmount', label: 'Total Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.deductionAmount },
        { key: 'policyLabel', label: 'Policy Status', getValue: r => r.policyLabel }
      ];
      return {
        summaryCards: [
          { label: 'Applicable POs', value: formatCount(base.length) },
          { label: 'Weight Deduction', value: formatCurrencyINR(base.reduce((s, r) => s + Number(r.weightDeductionAmt || 0), 0), financialUnit) },
          { label: 'Rate Deduction', value: formatCurrencyINR(base.reduce((s, r) => s + Number(r.rateDeductionAmt || 0), 0), financialUnit) },
          { label: 'Total Deduction', value: formatCurrencyINR(base.reduce((s, r) => s + r.deductionAmount, 0), financialUnit) }
        ],
        columns,
        rows: base,
        supplierOptions: supps,
        gradeOptions: [],
        exportFileName: 'short_excess_details'
      };
    }

    // 11. APMC DETAILS
    if (current.type === 'apmc_details') {
      const base = filterBySubSelects(current.records);
      const { supps, grades } = collectOptions(current.records);
      const columns: EnterpriseTableColumn<ApmcDetailRecord>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'date', label: 'MR Date', type: 'date', getValue: r => r.date },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'weightMt', label: 'Weight MT', type: 'mt', totalMode: 'sum', getValue: r => r.weightMt },
        { key: 'materialValue', label: 'Material Value', type: 'currency', totalMode: 'sum', getValue: r => r.materialValue },
        { key: 'challanApmc', label: 'Challan APMC', type: 'currency', totalMode: 'sum', getValue: r => r.challanApmc },
        { key: 'actualApmc', label: 'Actual APMC', type: 'currency', totalMode: 'sum', getValue: r => r.actualApmc },
        { key: 'apmcDiff', label: 'Difference', type: 'currency', totalMode: 'sum', getValue: r => r.apmcDiff },
        { key: 'status', label: 'Status', align: 'center', getValue: r => r.status }
      ];
      return {
        summaryCards: [
          { label: 'Applicable MRs', value: formatCount(base.length) },
          { label: 'Applicable MT', value: `${formatQuantityMT(base.reduce((s, r) => s + r.weightMt, 0))} MT` },
          { label: 'Total APMC Amount', value: formatCurrencyINR(base.reduce((s, r) => s + r.actualApmc, 0), financialUnit) }
        ],
        columns,
        rows: base,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: 'apmc_details'
      };
    }

    // 12. FINAL ARRIVALS / PENDING INSPECTION
    if (current.type === 'final_arrivals') {
      const base = filterBySubSelects(current.records);
      const { supps, grades } = collectOptions(current.records);
      const columns: EnterpriseTableColumn<FinalArrivalMrRef>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'tempArrivalNo', label: 'Temp No', getValue: r => r.tempArrivalNo || '-' },
        { key: 'date', label: 'Arrival Date', type: 'date', getValue: r => r.date },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'area', label: 'Area', getValue: r => r.area },
        { key: 'grade', label: 'Grade', getValue: r => r.grade },
        { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => Number(r.receivedMt || 0) },
        { key: 'lorryNo', label: 'Lorry No', getValue: r => r.lorryNo || '-' },
        { key: 'hasMillInspection', label: 'Inspection', align: 'center', getValue: r => (r.hasMillInspection ? 'Inspected' : 'Pending') }
      ];
      return {
        summaryCards: [
          { label: 'MR Count', value: formatCount(base.length) },
          { label: 'Total Received MT', value: `${formatQuantityMT(base.reduce((s, r) => s + Number(r.receivedMt || 0), 0))} MT` },
          { label: 'Pending Inspection', value: formatCount(base.filter(r => !r.hasMillInspection).length) }
        ],
        columns,
        rows: base,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: 'final_arrival_mrs'
      };
    }

    // 13. TEMP ARRIVALS
    if (current.type === 'temp_arrivals') {
      const base = filterBySubSelects(current.records);
      const { supps, grades } = collectOptions(current.records);
      const columns: EnterpriseTableColumn<TemporaryArrivalRecord>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'tempNo', label: 'Temp Arrival No', getValue: r => r.tempNo },
        { key: 'finalArrivalNo', label: 'Final MR No', clickable: true, onClick: r => r.finalArrivalNo && pushMr(r.finalArrivalNo, r.poNo), getValue: r => r.finalArrivalNo || 'Pending' },
        { key: 'date', label: 'Arrival Date', type: 'date', getValue: r => r.date },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'grade', label: 'Grade', getValue: r => r.grade },
        { key: 'weightMt', label: 'Weight MT', type: 'mt', totalMode: 'sum', getValue: r => r.weightMt },
        { key: 'lorryNo', label: 'Lorry No', getValue: r => r.lorryNo },
        { key: 'isPromoted', label: 'Status', align: 'center', getValue: r => (r.isPromoted ? 'Promoted' : 'In-Transit') }
      ];
      return {
        summaryCards: [
          { label: 'Temp Arrivals', value: formatCount(base.length) },
          { label: 'Total Weight MT', value: `${formatQuantityMT(base.reduce((s, r) => s + r.weightMt, 0))} MT` },
          { label: 'In-Transit', value: formatCount(base.filter(r => !r.isPromoted).length) }
        ],
        columns,
        rows: base,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: 'temporary_arrivals'
      };
    }

    // 14. AUDIT EXCEPTIONS
    if (current.type === 'audit_exceptions') {
      const base = filterBySubSelects(current.records);
      const { supps, grades } = collectOptions(current.records);
      const columns: EnterpriseTableColumn<AuditExceptionItem>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'recordRef', label: 'Reference', getValue: r => r.recordRef },
        { key: 'category', label: 'Category', getValue: r => r.category.replace(/_/g, ' ').toUpperCase() },
        { key: 'date', label: 'Date', type: 'date', getValue: r => r.date },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'amount', label: 'Amount', type: 'currency', totalMode: 'sum', getValue: r => r.amount },
        { key: 'description', label: 'Finding', getValue: r => r.description },
        { key: 'status', label: 'Status', align: 'center', getValue: r => r.status }
      ];
      return {
        summaryCards: [
          { label: 'Exceptions', value: formatCount(base.length) },
          { label: 'Affected Amount', value: formatCurrencyINR(base.reduce((s, r) => s + r.amount, 0), financialUnit) }
        ],
        columns,
        rows: base,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: 'audit_exceptions'
      };
    }

    // 15. PO 360° DETAIL DRILLDOWN
    if (current.type === 'po_detail') {
      const targetPo = norm(current.poNo);
      const poTxns = (dataset.transactions || []).filter(t => norm(t.poNo) === targetPo);
      const poMrs = (dataset.finalArrivalMrs || []).filter(m => norm(m.poNo) === targetPo);
      const poInsp = (dataset.millInspections || []).filter(m => norm(m.poNo) === targetPo);
      const poPays = (dataset.paymentOperations || []).filter(p => norm(p.poNo) === targetPo);
      const poSetts = (dataset.settlementRegister || []).filter(s => norm(s.poNo) === targetPo);

      const contractMt = poTxns.reduce((s, t) => s + t.quantityMT, 0);
      const receivedMt = poMrs.reduce((s, m) => s + Number(m.receivedMt || 0), 0) || poTxns.reduce((s, t) => s + t.arrivedWeightMT, 0);
      const val = poTxns.reduce((s, t) => s + t.grossPurchaseValue, 0);
      const paid = poPays.reduce((s, p) => s + p.paidAmount, 0);
      const ded = poSetts.reduce((s, st) => s + st.totalDeductionAmt, 0) || poInsp.reduce((s, i) => s + Number(i.totalDeductionAmt || 0), 0);

      const columns: EnterpriseTableColumn<FinalArrivalMrRef>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'date', label: 'Arrival Date', type: 'date', getValue: r => r.date },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'grade', label: 'Grade', getValue: r => r.grade },
        { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => Number(r.receivedMt || 0) },
        { key: 'lorryNo', label: 'Lorry No', getValue: r => r.lorryNo || '-' },
        { key: 'inspected', label: 'Inspection', align: 'center', getValue: r => (r.hasMillInspection ? 'Completed' : 'Pending') }
      ];

      return {
        summaryCards: [
          { label: 'Contract Qty MT', value: `${formatQuantityMT(contractMt)} MT` },
          { label: 'Received Qty MT', value: `${formatQuantityMT(receivedMt)} MT` },
          { label: 'Purchase Value', value: formatCurrencyINR(val, financialUnit) },
          { label: 'Linked MRs', value: formatCount(poMrs.length) },
          { label: 'Paid Amount', value: formatCurrencyINR(paid, financialUnit) },
          { label: 'Deductions', value: formatCurrencyINR(ded, financialUnit) }
        ],
        columns,
        rows: poMrs,
        supplierOptions: [],
        gradeOptions: [],
        exportFileName: `PO_${current.poNo}_details`
      };
    }

    // 16. MR 360° LIFECYCLE DRILLDOWN
    if (current.type === 'mr_lifecycle') {
      const targetMr = norm(current.mrNo);
      const finals = (dataset.finalArrivalMrs || []).filter(m => norm(m.mrNo) === targetMr);
      const insps = (dataset.millInspections || []).filter(m => norm(m.mrNo) === targetMr);
      const pays = (dataset.paymentOperations || []).filter(p => norm(p.mrNo) === targetMr);
      const setts = (dataset.settlementRegister || []).filter(s => norm(s.mrNo) === targetMr);

      const recMt = insps[0]?.receivedMt || finals[0]?.receivedMt || 0;
      const moist = insps[0]?.actualMoisture || 0;
      const gd = insps[0]?.gradeDownPct || 0;
      const paid = pays.reduce((s, p) => s + p.paidAmount, 0);
      const ded = setts.reduce((s, st) => s + st.totalDeductionAmt, 0) || insps.reduce((s, i) => s + Number(i.totalDeductionAmt || 0), 0);

      const stages = [
        ...finals.map(f => ({ stage: 'Final Arrival', ref: f.mrNo, date: f.date, entity: f.supplier, mt: Number(f.receivedMt || 0), amount: 0, status: f.hasMillInspection ? 'Inspected' : 'Awaiting Inspection' })),
        ...insps.map(i => ({ stage: 'Mill Inspection', ref: i.mrNo, date: i.date, entity: i.grade, mt: i.receivedMt, amount: Number(i.totalDeductionAmt || 0), status: `Moisture ${i.actualMoisture.toFixed(2)}% · GD ${i.gradeDownPct.toFixed(2)}%` })),
        ...pays.map(p => ({ stage: 'Payment Voucher', ref: p.voucherNo, date: p.date, entity: p.supplier, mt: p.quantityQtl / 10, amount: p.paidAmount, status: p.status })),
        ...setts.map(st => ({ stage: 'Settlement', ref: st.mrNo, date: st.date, entity: st.deductionType || 'Settled', mt: st.weightMt, amount: st.netPayableAmt, status: st.status }))
      ];

      const columns: EnterpriseTableColumn<typeof stages[number]>[] = [
        { key: 'stage', label: 'Stage', getValue: r => r.stage },
        { key: 'ref', label: 'Reference No', getValue: r => r.ref },
        { key: 'date', label: 'Date', type: 'date', getValue: r => r.date },
        { key: 'entity', label: 'Details / Party', getValue: r => r.entity },
        { key: 'mt', label: 'Weight MT', type: 'mt', getValue: r => r.mt },
        { key: 'amount', label: 'Amount', type: 'currency', getValue: r => r.amount },
        { key: 'status', label: 'Outcome', getValue: r => r.status }
      ];

      return {
        summaryCards: [
          { label: 'Received MT', value: `${formatQuantityMT(recMt)} MT` },
          { label: 'Actual Moisture', value: formatPercent(moist) },
          { label: 'Grade Down %', value: formatPercent(gd) },
          { label: 'Paid Amount', value: formatCurrencyINR(paid, financialUnit) },
          { label: 'Total Deductions', value: formatCurrencyINR(ded, financialUnit) }
        ],
        columns,
        rows: stages,
        supplierOptions: [],
        gradeOptions: [],
        exportFileName: `MR_${current.mrNo}_lifecycle`
      };
    }

    // 17. DEFAULT: TRANSACTIONS (PO / SAUDA REGISTER)
    const isPendingPoView = current.type === 'transactions' && current.viewMode === 'pending_po';
    const rawTxnRecords =
      current.type === 'transactions'
        ? (isPendingPoView
            ? current.records.filter(t => !t.isClosed && t.saudaStatus !== 'COMPLETED')
            : current.records)
        : [];
    const txns = filterBySubSelects(rawTxnRecords);
    const { supps, grades } = collectOptions(rawTxnRecords);
    const totalMt = txns.reduce((s, t) => s + t.quantityMT, 0);

    if (isPendingPoView) {
      const receivedMtByPo = new Map<string, number>();
      (dataset.finalArrivalMrs || []).forEach(m => {
        const k = norm(m.poNo);
        if (!k) return;
        receivedMtByPo.set(k, (receivedMtByPo.get(k) || 0) + Number(m.receivedMt || 0));
      });

      const getContrPending = (r: ReportTransactionLine): number => {
        const contractMt = Number(r.quantityMT || 0);
        const contractLorries = Math.max(1, Number(r.contractLorries || 1));
        const receivedLorries = Math.max(0, Number(r.receivedLorries || 0));
        if (receivedLorries >= contractLorries || contractMt <= 0) return 0;
        const perLorryMt = contractMt / contractLorries;
        const receivedContractMt = perLorryMt * receivedLorries;
        return Math.max(0, Number((contractMt - receivedContractMt).toFixed(3)));
      };

      const getNetPending = (r: ReportTransactionLine): number => {
        const contractMt = Number(r.quantityMT || 0);
        const poKey = norm(r.poNo);
        const millReceivedMt = receivedMtByPo.has(poKey)
          ? (receivedMtByPo.get(poKey) || 0)
          : Number(r.arrivedWeightMT || 0);
        return Math.max(0, Number((contractMt - millReceivedMt).toFixed(3)));
      };

      const totalContrPending = txns.reduce((s, t) => s + getContrPending(t), 0);
      const totalNetPending = txns.reduce((s, t) => s + getNetPending(t), 0);

      let bRateWt = 0;
      let bRateSum = 0;
      txns.forEach(t => {
        const br = Number(t.poBRate || 0);
        if (br > 0 && t.quantityMT > 0) {
          bRateWt += t.quantityMT;
          bRateSum += br * t.quantityMT;
        }
      });
      const avgBRate = bRateWt > 0 ? bRateSum / bRateWt : 0;

      const columns: EnterpriseTableColumn<ReportTransactionLine>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'date', label: 'PO Date', type: 'date', getValue: r => r.date },
        { key: 'deliveryDueDate', label: 'Delivery Date', type: 'date', getValue: r => r.deliveryDueDate || '' },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'individualBroker', label: 'Individual Broker', getValue: r => r.individualBroker || r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'area', label: 'Area', getValue: r => r.area },
        { key: 'agency', label: 'Agency', getValue: r => r.agency },
        { key: 'grade', label: 'Grade', getValue: r => r.grade },
        { key: 'quantityMT', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.quantityMT },
        { key: 'contrPending', label: 'Contr Pending', type: 'mt', totalMode: 'sum', getValue: r => getContrPending(r) },
        { key: 'netPending', label: 'Net Pending', type: 'mt', totalMode: 'sum', getValue: r => getNetPending(r) },
        {
          key: 'lorryStatus',
          label: 'Lorry',
          align: 'center',
          getValue: r => {
            const contract = Math.max(1, Number(r.contractLorries || 1));
            const received = Math.max(0, Number(r.receivedLorries || 0));
            return received >= contract ? '' : `${received}/${contract}`;
          }
        },
        { key: 'poBRate', label: 'Rate', type: 'rate', grandTotalValue: avgBRate, getValue: r => Number(r.poBRate || 0) }
      ];

      return {
        summaryCards: [
          { label: 'Open POs', value: formatCount(txns.length) },
          { label: 'Contract MT', value: `${formatQuantityMT(totalMt)} MT` },
          { label: 'Contr Pending', value: `${formatQuantityMT(totalContrPending)} MT` },
          { label: 'Net Pending', value: `${formatQuantityMT(totalNetPending)} MT` },
          { label: 'Weighted B Rate', value: formatRateINR(avgBRate) }
        ],
        columns,
        rows: txns,
        supplierOptions: supps,
        gradeOptions: grades,
        exportFileName: 'pending_open_pos'
      };
    }

    const totalArr = txns.reduce((s, t) => s + t.arrivedWeightMT, 0);
    const totalPend = txns.reduce((s, t) => s + t.pendingWeightMT, 0);
    const totalVal = txns.reduce((s, t) => s + t.grossPurchaseValue, 0);
    const avgRate = totalMt > 0 ? totalVal / (totalMt * 10) : 0;

    const columns: EnterpriseTableColumn<ReportTransactionLine>[] = [
      { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
      { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
      { key: 'date', label: 'PO Date', type: 'date', getValue: r => r.date },
      { key: 'saudaNo', label: 'Sauda No', getValue: r => r.saudaNo },
      { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
      { key: 'individualBroker', label: 'Individual Broker', getValue: r => r.individualBroker || r.broker },
      { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
      { key: 'area', label: 'Area', getValue: r => r.area },
      { key: 'agency', label: 'Agency', getValue: r => r.agency },
      { key: 'grade', label: 'Grade', getValue: r => r.grade },
      { key: 'quantityMT', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.quantityMT },
      { key: 'arrivedWeightMT', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrivedWeightMT },
      { key: 'pendingWeightMT', label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.pendingWeightMT },
      { key: 'purchaseRate', label: 'Rate', type: 'rate', grandTotalValue: avgRate, getValue: r => r.purchaseRate },
      { key: 'grossPurchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.grossPurchaseValue },
      { key: 'paidAmount', label: 'Paid Amount', type: 'currency', totalMode: 'sum', getValue: r => r.paidAmount },
      { key: 'deductionAmount', label: 'Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.deductionAmount },
      { key: 'mrNo', label: 'MR No(s)', getValue: r => r.mrNo || '—' }
    ];

    return {
      summaryCards: [
        { label: 'Records', value: formatCount(txns.length) },
        { label: 'Contract MT', value: `${formatQuantityMT(totalMt)} MT` },
        { label: 'Received MT', value: `${formatQuantityMT(totalArr)} MT` },
        { label: 'Pending MT', value: `${formatQuantityMT(totalPend)} MT` },
        { label: 'Purchase Value', value: formatCurrencyINR(totalVal, financialUnit) },
        { label: 'Weighted Rate', value: formatRateINR(avgRate) }
      ],
      columns,
      rows: txns,
      supplierOptions: supps,
      gradeOptions: grades,
      exportFileName: 'transaction_register'
    };
  }, [current, dataset, financialUnit, perfTab, moistureSubMode, gdSubMode, subSupplierFilter, subGradeFilter]);

  const tableViewRef = useRef<{ sortedRows: any[]; visibleColumns: EnterpriseTableColumn<any>[] } | null>(null);
  const handleTableViewChange = useCallback(
    (state: { sortedRows: any[]; visibleColumns: EnterpriseTableColumn<any>[] }) => {
      tableViewRef.current = state;
    },
    []
  );

  useEffect(() => {
    tableViewRef.current = null;
  }, [current, stack.length, perfTab, moistureSubMode, gdSubMode, subSupplierFilter, subGradeFilter]);

  if (!current) return null;

  const exportMeta = {
    reportName: current.title,
    reportingPeriod: current.reportingPeriod || 'All Dates',
    appliedFilters: appliedFiltersText,
    financialUnit
  };

  const getActiveExportPayload = () => ({
    cols:
      tableViewRef.current?.visibleColumns && tableViewRef.current.visibleColumns.length > 0
        ? tableViewRef.current.visibleColumns
        : viewModel.columns,
    rows: tableViewRef.current?.sortedRows ?? viewModel.rows
  });

  return (
    <div
      className="fixed inset-0 z-50 bg-[#171717]/60 flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={e => e.stopPropagation()}
        className={
          isFullScreen
            ? 'absolute inset-0 bg-[#FFFFFF] flex flex-col overflow-hidden'
            : 'bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl shadow-2xl w-[94vw] h-[90vh] flex flex-col overflow-hidden'
        }
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-[#E85A5A] to-[#D94B5A] text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-white/85 mb-0.5">
              <span>Report</span>
              {stack.map((node, idx) => (
                <React.Fragment key={`${node.type}-${idx}`}>
                  <ChevronRight className="w-3 h-3 text-white/70" />
                  <button
                    type="button"
                    onClick={() => onPopToIndex(idx)}
                    className={`hover:text-white cursor-pointer truncate max-w-[210px] ${
                      idx === stack.length - 1 ? 'text-[#FFE08A] font-bold' : ''
                    }`}
                  >
                    {node.title.split('—')[0].trim()}
                  </button>
                </React.Fragment>
              ))}
            </div>
            <h3 className="text-base font-bold text-white tracking-tight truncate">{current.title}</h3>
            {current.reportingPeriod && (
              <div className="text-xs text-white/90">{current.reportingPeriod}</div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const { cols, rows } = getActiveExportPayload();
                exportReportToExcel(viewModel.exportFileName, exportMeta, cols, rows);
              }}
              disabled={viewModel.rows.length === 0}
              className="px-2.5 py-1.5 bg-[#FFFFFF] hover:bg-[#FFF2CC] text-[#166534] border border-[#86EFAC] text-xs font-semibold rounded-lg inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const { cols, rows } = getActiveExportPayload();
                exportReportToPDF(viewModel.exportFileName, exportMeta, cols, rows);
              }}
              disabled={viewModel.rows.length === 0}
              className="px-2.5 py-1.5 bg-[#FFF2CC] hover:bg-[#FFE08A] text-[#111111] border border-[#F5B942] text-xs font-semibold rounded-lg inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const { cols, rows } = getActiveExportPayload();
                printReportTable(exportMeta, cols, rows);
              }}
              disabled={viewModel.rows.length === 0}
              className="px-2.5 py-1.5 bg-[#FFFFFF]/15 hover:bg-[#FFFFFF]/25 text-white border border-white/30 text-xs font-semibold rounded-lg inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFullScreen(fs => !fs)}
              className="p-1.5 bg-[#FFFFFF]/15 hover:bg-[#FFFFFF]/25 text-white border border-white/30 rounded-lg cursor-pointer"
              title={isFullScreen ? 'Exit Full Screen' : 'Full Screen'}
            >
              {isFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 bg-[#171717]/25 hover:bg-[#171717]/45 text-white border border-white/30 rounded-lg cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        {viewModel.summaryCards.length > 0 && (
          <div className="px-5 py-3 bg-[#FFFCFB] border-b border-[#E5E7EB] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 shrink-0">
            {viewModel.summaryCards.map(card => {
              const isTier = ['Excellent', 'Good', 'Watch', 'Poor'].includes(card.value);
              return (
                <div
                  key={card.label}
                  onClick={card.onClick}
                  className={`border rounded-lg px-3 py-2 transition-colors ${
                    card.active
                      ? 'border-[#D94B5A] bg-[#FDE7E6]'
                      : 'border-[#E5E7EB] bg-[#FFFFFF]'
                  } ${card.onClick ? 'cursor-pointer hover:border-[#D94B5A]' : ''}`}
                >
                  <div className="text-[11px] font-medium text-[#64748B] truncate">{card.label}</div>
                  <div className="mt-0.5 tabular-nums">
                    {isTier ? (
                      <span className={`inline-block px-2 py-0.5 rounded text-xs font-bold ${ratingBadgeClass(card.value)}`}>
                        {card.value}
                      </span>
                    ) : (
                      <span className="text-sm font-bold text-[#111111]">{card.value}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Tabs for Broker Performance Popup */}
        {current.type === 'broker_performance' && (
          <div className="px-5 py-2 bg-[#FFFFFF] border-b border-[#E5E7EB] flex flex-wrap items-center gap-1.5 shrink-0">
            {(
              [
                { id: 'associated', label: 'Sub-Broker Breakdown' },
                ...((current.rankingRow.transactions || []).length > 0
                  ? [{ id: 'po_register', label: 'Group Purchase POs' } as const]
                  : []),
                { id: 'mr_wise', label: 'MR Wise Inspection Details' },
                { id: 'grade_down', label: 'Grade Down Details' },
                { id: 'moisture', label: 'Moisture Details' },
                { id: 'deductions', label: 'Applicable Quality Deductions' }
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPerfTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  perfTab === tab.id
                    ? 'bg-[#D94B5A] text-white'
                    : 'bg-[#FFFCFB] border border-[#E5E7EB] text-[#404040] hover:bg-[#FFF2CC] hover:text-[#111111]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#FFFFFF]">
          {viewModel.extraContent}

          <EnterpriseDataTable
            key={`${current.type}-${(current as any).filterMode || 'default'}-${stack.length}`}
            columns={viewModel.columns}
            rows={viewModel.rows}
            financialUnit={financialUnit}
            exportFileName={viewModel.exportFileName}
            exportMeta={exportMeta}
            hideExports
            onViewStateChange={handleTableViewChange}
            defaultPageSize={50}
            stickyMaxHeight={isFullScreen ? 'calc(100vh - 300px)' : 'calc(90vh - 320px)'}
            toolbarExtra={
              <div className="flex flex-wrap items-center gap-2">
                {viewModel.supplierOptions.length > 1 && (
                  <select
                    value={subSupplierFilter}
                    onChange={e => setSubSupplierFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-[#E5E7EB] rounded-lg bg-[#FFFFFF] text-[#111111] max-w-[180px]"
                  >
                    <option value="">All Suppliers ({viewModel.supplierOptions.length})</option>
                    {viewModel.supplierOptions.map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                )}
                {viewModel.gradeOptions.length > 1 && (
                  <select
                    value={subGradeFilter}
                    onChange={e => setSubGradeFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-[#E5E7EB] rounded-lg bg-[#FFFFFF] text-[#111111] max-w-[150px]"
                  >
                    <option value="">All Grades ({viewModel.gradeOptions.length})</option>
                    {viewModel.gradeOptions.map(g => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                )}
                {(subSupplierFilter || subGradeFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSubSupplierFilter('');
                      setSubGradeFilter('');
                    }}
                    className="px-2 py-1.5 text-xs border border-[#E5E7EB] rounded-lg text-[#404040] hover:bg-[#FFF2CC] hover:text-[#111111] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            }
          />
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#FFFCFB] border-t border-[#E5E7EB] flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={stack.length > 1 ? onBack : onClose}
            className="px-3.5 py-1.5 text-xs font-semibold border border-[#E5E7EB] rounded-lg bg-[#FFFFFF] text-[#262626] hover:bg-[#FFF2CC] hover:border-[#F5B942] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{stack.length > 1 ? 'Back' : 'Return to Report'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#D94B5A] text-white hover:bg-[#C43C4B] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
