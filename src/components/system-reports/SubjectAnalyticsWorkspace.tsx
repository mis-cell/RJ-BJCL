import React, { useEffect, useMemo, useState } from 'react';
import { ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import {
  AdvanceEligibleMrRecord,
  ApmcDetailRecord,
  BrokerGroupSubBrokerRow,
  DeliveryClaimRecord,
  FinalArrivalMrRef,
  FinancialUnit,
  MillInspectionQualityRecord,
  MillInspectionRankingRow,
  PaymentOperationsVoucher,
  ReportExportColumn,
  ReportGroupDimension,
  ReportTransactionLine,
  SettlementRegisterRecord,
  ShortExcessSummaryItem,
  SystemReportDataset,
  TemporaryArrivalRecord,
  calculateBrokerGroupWiseReport,
  calculateMillInspectionRankings,
  formatAxisCurrencyINR,
  formatCount,
  formatCurrencyINR,
  formatMonthLabel,
  formatPercent,
  formatQuantityMT,
  formatRateINR,
  formatScore,
  groupTransactionsByDimension,
  isInvalidAgency,
  roundGradeItemsToTen
} from '../../services/systemReportEngine';
import {
  AreaTreemapChart,
  CalendarHeatmapGrid,
  FullDatasetVerticalColumnChart,
  GroupedVerticalColumnChart,
  HalfDoughnutProgress,
  HistogramBinItem,
  MatrixHeatmapGrid,
  ModernDoughnutChart,
  QualityScatterMatrix,
  VerticalHistogramChart,
  VerticalWaterfallChart
} from './EnterpriseCharts';
import { EnterpriseDataTable, EnterpriseTableColumn } from './EnterpriseDataTable';
import { DrillDownNode } from './EnterpriseDrillDownModal';
import { ActiveReportExportPayload } from './ExecutiveOverviewView';
import { GROUP_DIMENSION_LABELS, ReportDefinition } from './reportCatalog';

interface SubjectAnalyticsWorkspaceProps {
  report: ReportDefinition;
  dataset: SystemReportDataset;
  financialUnit: FinancialUnit;
  groupBy: ReportGroupDimension;
  reportingPeriodLabel: string;
  ratingFilter?: string;
  onOpenDrillDown: (node: DrillDownNode) => void;
  onExportReady: (payload: ActiveReportExportPayload) => void;
}

const norm = (s?: string): string => String(s || '').trim().toUpperCase();

function extractDimKey(
  rec: {
    broker?: string;
    individualBroker?: string;
    supplier?: string;
    area?: string;
    agency?: string;
    grade?: string;
    month?: string;
    date?: string;
    saudaNo?: string;
    poNo?: string;
    mrNo?: string;
  },
  dim: ReportGroupDimension
): { mapKey: string; label: string } {
  let label = '';
  if (dim === 'broker') label = String(rec.broker || '').trim() || 'Direct';
  else if (dim === 'individualBroker') label = String(rec.individualBroker || rec.broker || '').trim() || 'Direct';
  else if (dim === 'supplier') label = String(rec.supplier || '').trim() || 'Unassigned Supplier';
  else if (dim === 'area') label = !rec.area || rec.area === '-' ? 'Unassigned Area' : String(rec.area).trim();
  else if (dim === 'agency') {
    label = isInvalidAgency(rec.agency) ? 'Direct Purchase / Head Office' : String(rec.agency || '').trim();
  } else if (dim === 'grade') label = String(rec.grade || '').trim() || 'UNASSIGNED';
  else if (dim === 'month') label = rec.month ? formatMonthLabel(rec.month) : 'Missing Date';
  else if (dim === 'date') label = rec.date || 'Missing Date';
  else if (dim === 'saudaNo') label = String(rec.saudaNo || '').trim() || '-';
  else if (dim === 'poNo') label = String(rec.poNo || '').trim() || '-';
  else if (dim === 'mrNo') label = String(rec.mrNo || '').trim() || '-';

  const mapKey =
    dim === 'month'
      ? rec.month || 'Missing Date'
      : ['broker', 'individualBroker', 'supplier'].includes(dim)
        ? label.toUpperCase()
        : label;
  return { mapKey, label };
}

function groupGenericRecords<
  R extends {
    broker?: string;
    individualBroker?: string;
    supplier?: string;
    area?: string;
    agency?: string;
    grade?: string;
    month?: string;
    date?: string;
    saudaNo?: string;
    poNo?: string;
    mrNo?: string;
  }
>(records: R[], dim: ReportGroupDimension): Array<{ key: string; sortKey: string; records: R[] }> {
  const map = new Map<string, { key: string; sortKey: string; records: R[] }>();
  records.forEach(r => {
    const { mapKey, label } = extractDimKey(r, dim);
    if (!map.has(mapKey)) {
      map.set(mapKey, { key: label, sortKey: mapKey, records: [] });
    }
    map.get(mapKey)!.records.push(r);
  });
  const arr = Array.from(map.values());
  if (dim === 'month' || dim === 'date') {
    return arr.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  }
  return arr.sort((a, b) => b.records.length - a.records.length);
}

const RATING_BADGE_CLASSES: Record<MillInspectionRankingRow['tier'], string> = {
  Excellent: 'bg-[#DCFCE7] text-[#166534] border border-[#86EFAC]',
  Good: 'bg-[#FDE7E6] text-[#D94B5A] border border-[#FBCFCB]',
  Watch: 'bg-[#FFF2CC] text-[#92400E] border border-[#F5B942]',
  Poor: 'bg-[#FEE2E2] text-[#991B1B] border border-[#FECACA]'
};

export const SubjectAnalyticsWorkspace: React.FC<SubjectAnalyticsWorkspaceProps> = ({
  report,
  dataset,
  financialUnit,
  groupBy,
  reportingPeriodLabel,
  ratingFilter,
  onOpenDrillDown,
  onExportReady
}) => {
  const sk = report.subjectKey;
  const txns = dataset.filtered;
  const payOps = dataset.filteredPaymentOperations || [];
  const millInsp = dataset.filteredMillInspections || [];
  const finalMrs = dataset.filteredFinalArrivalMrs || [];
  const tempArrivals = dataset.filteredTemporaryArrivals || [];
  const shortExcess = dataset.filteredShortExcessItems || [];
  const advanceMrs = dataset.filteredAdvanceEligibleMrs || [];
  const apmcDetails = dataset.filteredApmcDetails || [];
  const deliveryClaims = dataset.filteredDeliveryClaims || [];
  const settlements = dataset.filteredSettlementRegister || [];
  const dimLabel = GROUP_DIMENSION_LABELS[groupBy].replace(' Wise', '');

  // Local sub-state for interactive report controls
  const [outstandingFilter, setOutstandingFilter] = useState<'all' | 'not_received' | 'partial' | 'overdue' | 'due_today' | 'upcoming'>('all');
  const [moistureMetric, setMoistureMetric] = useState<'avg' | 'excess_mrs' | 'incidence' | 'ded_amt' | 'ded_pct'>('avg');
  const [gdMetric, setGdMetric] = useState<'pct' | 'mrs' | 'mt' | 'incidence' | 'ded'>('ded');
  const [purchaseMetric, setPurchaseMetric] = useState<'qty' | 'value' | 'rate'>('value');
  const [pipelineTab, setPipelineTab] = useState<'overview' | 'temp' | 'final' | 'pending_insp'>('overview');
  const [bizGroupScope, setBizGroupScope] = useState<'ALL' | 'MAIN_GROUP' | 'UNGROUPED'>('ALL');
  const [expandedBizRows, setExpandedBizRows] = useState<Set<string>>(() => new Set());

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Build authoritative subject view model: kpis, charts, tableColumns, tableRows, rowClick
  const model = useMemo((): {
    kpis: Array<{ label: string; value: string; sub?: string; onClick?: () => void }>;
    charts: React.ReactNode;
    columns: EnterpriseTableColumn<any>[];
    rows: any[];
    exportCols?: ReportExportColumn<any>[];
    defaultSortKey?: string;
    onRowClick?: (row: any) => void;
    highlightTopRows?: number;
    getRowKey?: (row: any, index: number) => string;
    isRowExpandable?: (row: any) => boolean;
    renderExpandedRow?: (row: any) => React.ReactNode;
    expandedRowKeys?: Set<string>;
    onToggleExpandRow?: (rowKey: string) => void;
    toolbarExtra?: React.ReactNode;
  } => {
    // 1. SUPPLIER RANKING
    if (sk === 'supplier_ranking') {
      const raw = calculateMillInspectionRankings(millInsp, 'supplier');
      const filtered = ratingFilter
        ? raw.filter(r => r.tier.toUpperCase() === ratingFilter.trim().toUpperCase())
        : raw;
      const ranked = filtered.map((r, i) => ({ ...r, rank: i + 1 }));
      type SRow = typeof ranked[number];

      const openSupplierPopup = (r: SRow) =>
        onOpenDrillDown({
          type: 'broker_performance',
          title: `${r.key} — SUPPLIER PERFORMANCE DETAILS`,
          reportingPeriod: reportingPeriodLabel,
          rankingRow: r
        });

      const columns: EnterpriseTableColumn<SRow>[] = [
        { key: 'rank', label: 'Rank', align: 'center', totalMode: 'none', getValue: r => r.rank },
        { key: 'key', label: 'Supplier Name', clickable: true, onClick: openSupplierPopup, getValue: r => r.key },
        { key: 'mrCount', label: 'Insp MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
        { key: 'totalMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.totalMt },
        { key: 'avgMoisture', label: 'Avg Moisture %', type: 'percent', getValue: r => r.avgMoisture },
        { key: 'avgGradeDown', label: 'Avg GD %', type: 'percent', getValue: r => r.avgGradeDown },
        { key: 'performanceScore', label: 'Score', type: 'score', totalMode: 'none', getValue: r => r.performanceScore },
        {
          key: 'tier',
          label: 'Rating',
          align: 'center',
          totalMode: 'none',
          getValue: r => r.tier,
          renderCell: r => <span className={`px-2 py-0.5 rounded text-xs font-bold ${RATING_BADGE_CLASSES[r.tier]}`}>{r.tier}</span>
        }
      ];

      return {
        kpis: [
          { label: 'Ranked Suppliers', value: formatCount(ranked.length) },
          { label: 'Inspected MRs', value: formatCount(ranked.reduce((s, r) => s + r.mrCount, 0)) },
          { label: 'Received Quantity', value: `${formatQuantityMT(ranked.reduce((s, r) => s + r.totalMt, 0))} MT` },
          { label: 'Excellent Rated', value: formatCount(ranked.filter(r => r.tier === 'Excellent').length) }
        ],
        charts: (
          <FullDatasetVerticalColumnChart
            title="Supplier Wise Quality Score"
            data={ranked.map(r => ({
              name: r.key,
              value: r.performanceScore,
              label: r.performanceScore.toFixed(1),
              color: r.tier === 'Excellent' ? '#16A34A' : r.tier === 'Good' ? '#D94B5A' : r.tier === 'Watch' ? '#D69E18' : '#DC2626',
              payload: r,
              meta: { 'Insp MRs': formatCount(r.mrCount), 'Received MT': `${formatQuantityMT(r.totalMt)} MT`, Rating: r.tier }
            }))}
            valueFormatter={v => `${v.toFixed(2)} / 100`}
            onBarClick={item => item.payload && openSupplierPopup(item.payload)}
          />
        ),
        columns,
        rows: ranked,
        highlightTopRows: 3,
        onRowClick: openSupplierPopup
      };
    }

    // 2. OUTSTANDING PO LIST / PENDING ARRIVAL
    if (sk === 'outstanding_po') {
      const openPos = txns.filter(t => t.pendingWeightMT > 0.01);
      const filteredOpen = openPos.filter(t => {
        if (outstandingFilter === 'not_received') return t.arrivedWeightMT <= 0.01;
        if (outstandingFilter === 'partial') return t.arrivedWeightMT > 0.01;
        if (outstandingFilter === 'overdue') return t.isDelayed;
        if (outstandingFilter === 'due_today') return t.deliveryDueDate === todayIso;
        if (outstandingFilter === 'upcoming') return Boolean(t.deliveryDueDate && t.deliveryDueDate > todayIso);
        return true;
      });

      const grouped = groupGenericRecords(filteredOpen, groupBy).map(g => {
        const contractMt = g.records.reduce((s, r) => s + r.quantityMT, 0);
        const recMt = g.records.reduce((s, r) => s + r.arrivedWeightMT, 0);
        const pendingMt = g.records.reduce((s, r) => s + r.pendingWeightMT, 0);
        const pendingVal = g.records.reduce((s, r) => s + (r.quantityMT > 0 ? r.grossPurchaseValue * (r.pendingWeightMT / r.quantityMT) : 0), 0);
        const overdueCount = g.records.filter(r => r.isDelayed).length;
        return {
          key: g.key,
          poCount: g.records.length,
          contractMt,
          recMt,
          pendingMt,
          pendingVal,
          overdueCount,
          completionPct: contractMt > 0 ? (recMt / contractMt) * 100 : 0,
          records: g.records
        };
      });

      const totalPendMt = filteredOpen.reduce((s, t) => s + t.pendingWeightMT, 0);
      const totalPendVal = filteredOpen.reduce((s, t) => s + (t.quantityMT > 0 ? t.grossPurchaseValue * (t.pendingWeightMT / t.quantityMT) : 0), 0);
      const overduePos = openPos.filter(t => t.isDelayed);

      // Ageing Histogram Bins
      const bins: HistogramBinItem[] = [
        { binRange: '0–15 Days', count: 0, pct: 0, color: '#16A34A' },
        { binRange: '16–30 Days', count: 0, pct: 0, color: '#D69E18' },
        { binRange: '31–60 Days', count: 0, pct: 0, color: '#F06D6C' },
        { binRange: '60+ Days', count: 0, pct: 0, color: '#DC2626' }
      ];
      filteredOpen.forEach(t => {
        const age = t.date ? Math.max(0, Math.round((Date.now() - new Date(t.date).getTime()) / 86400000)) : 0;
        if (age <= 15) bins[0].count += 1;
        else if (age <= 30) bins[1].count += 1;
        else if (age <= 60) bins[2].count += 1;
        else bins[3].count += 1;
      });
      bins.forEach(b => {
        b.pct = filteredOpen.length > 0 ? (b.count / filteredOpen.length) * 100 : 0;
      });

      type RowT = typeof grouped[number];
      const openGroupPopup = (r: RowT) =>
        onOpenDrillDown({
          type: 'transactions',
          title: `${r.key} — OUTSTANDING PO DETAILS`,
          reportingPeriod: reportingPeriodLabel,
          records: r.records
        });

      const columns: EnterpriseTableColumn<RowT>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'key', label: dimLabel, clickable: true, onClick: openGroupPopup, getValue: r => r.key },
        { key: 'poCount', label: 'Open POs', type: 'count', totalMode: 'sum', getValue: r => r.poCount },
        { key: 'contractMt', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.contractMt },
        { key: 'recMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.recMt },
        { key: 'pendingMt', label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.pendingMt },
        { key: 'pendingVal', label: 'Pending Value', type: 'currency', totalMode: 'sum', getValue: r => r.pendingVal },
        { key: 'overdueCount', label: 'Overdue POs', type: 'count', totalMode: 'sum', getValue: r => r.overdueCount },
        { key: 'completionPct', label: 'Fulfilled %', type: 'percent', getValue: r => r.completionPct }
      ];

      return {
        kpis: [
          { label: 'Total Open POs', value: formatCount(filteredOpen.length), onClick: () => onOpenDrillDown({ type: 'transactions', title: 'OPEN PURCHASE ORDERS', reportingPeriod: reportingPeriodLabel, records: filteredOpen }) },
          { label: 'Outstanding MT', value: `${formatQuantityMT(totalPendMt)} MT`, onClick: () => onOpenDrillDown({ type: 'transactions', title: 'OUTSTANDING QUANTITY ORDERS', reportingPeriod: reportingPeriodLabel, records: filteredOpen }) },
          { label: 'Pending Exposure Value', value: formatCurrencyINR(totalPendVal, financialUnit) },
          { label: 'Overdue POs', value: formatCount(overduePos.length), onClick: () => onOpenDrillDown({ type: 'transactions', title: 'OVERDUE PURCHASE ORDERS', reportingPeriod: reportingPeriodLabel, records: overduePos }) }
        ],
        charts: (
          <div className="space-y-3">
            <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3 flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: `All Outstanding (${openPos.length})` },
                { id: 'not_received', label: 'Not Received' },
                { id: 'partial', label: 'Partially Received' },
                { id: 'overdue', label: `Overdue (${overduePos.length})` },
                { id: 'due_today', label: 'Due Today' },
                { id: 'upcoming', label: 'Upcoming Delivery' }
              ].map(btn => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setOutstandingFilter(btn.id as any)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                    outstandingFilter === btn.id
                      ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                      : 'bg-[#FFFCFB] text-[#404040] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:text-[#D94B5A]'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2">
                <FullDatasetVerticalColumnChart
                  title={`${dimLabel} Wise Pending Quantity (MT)`}
                  data={grouped.map(g => ({ name: g.key, value: Number(g.pendingMt.toFixed(3)), label: `${g.pendingMt.toFixed(1)} MT`, payload: g }))}
                  valueFormatter={v => `${formatQuantityMT(v)} MT`}
                  primaryColor="#D94B5A"
                  onBarClick={item => item.payload && openGroupPopup(item.payload)}
                />
              </div>
              <VerticalHistogramChart title="Outstanding PO Ageing Distribution" bins={bins} />
            </div>
          </div>
        ),
        columns,
        rows: grouped,
        defaultSortKey: 'pendingMt',
        onRowClick: openGroupPopup
      };
    }

    // 3. MOISTURE REPORT (Section 23)
    if (sk === 'moisture') {
      const grouped = groupGenericRecords(millInsp, groupBy).map(g => {
        const wSum = g.records.reduce((s, r) => s + (r.receivedMt > 0 ? r.receivedMt : 1), 0);
        const recMt = g.records.reduce((s, r) => s + r.receivedMt, 0);
        const avgMoist = wSum > 0 ? g.records.reduce((s, r) => s + r.actualMoisture * (r.receivedMt > 0 ? r.receivedMt : 1), 0) / wSum : 0;
        const avgLimit = wSum > 0 ? g.records.reduce((s, r) => s + r.moistureLimit * (r.receivedMt > 0 ? r.receivedMt : 1), 0) / wSum : 0;
        const excessList = g.records.filter(r => r.excessMoisture > 0.01);
        const avgExcess = wSum > 0 ? g.records.reduce((s, r) => s + r.excessMoisture * (r.receivedMt > 0 ? r.receivedMt : 1), 0) / wSum : 0;
        const dedAmt = g.records.reduce((s, r) => s + Number(r.moistureDeductionAmt || 0), 0);
        const incidencePct = g.records.length > 0 ? (excessList.length / g.records.length) * 100 : 0;
        return {
          key: g.key,
          mrCount: g.records.length,
          excessMrs: excessList.length,
          recMt,
          avgMoist,
          avgLimit,
          avgExcess,
          incidencePct,
          dedAmt,
          dedContribPct: 0,
          records: g.records
        };
      });
      const grandDed = grouped.reduce((s, r) => s + r.dedAmt, 0);
      if (groupBy === 'grade') {
        roundGradeItemsToTen(grouped, r => r.dedAmt).forEach(entry => {
          entry.item.dedContribPct = entry.roundedPct;
        });
      } else {
        grouped.forEach(r => {
          r.dedContribPct = grandDed > 0 ? (r.dedAmt / grandDed) * 100 : 0;
        });
      }

      const totalW = millInsp.reduce((s, r) => s + (r.receivedMt > 0 ? r.receivedMt : 1), 0);
      const overallAvg = totalW > 0 ? millInsp.reduce((s, r) => s + r.actualMoisture * (r.receivedMt > 0 ? r.receivedMt : 1), 0) / totalW : 0;
      const excessAll = millInsp.filter(r => r.excessMoisture > 0.01);
      const overallIncidence = millInsp.length > 0 ? (excessAll.length / millInsp.length) * 100 : 0;

      type MRow = typeof grouped[number];
      const openMoistPopup = (r: MRow, mode: 'all' | 'excess' | 'deduction' = 'all') =>
        onOpenDrillDown({
          type: 'moisture_detail',
          title: `${r.key} — MOISTURE DETAILS`,
          reportingPeriod: reportingPeriodLabel,
          records: r.records,
          initialMode: mode
        });

      const columns: EnterpriseTableColumn<MRow>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'key', label: dimLabel, clickable: true, onClick: r => openMoistPopup(r), getValue: r => r.key },
        { key: 'mrCount', label: 'Insp MRs', type: 'count', totalMode: 'sum', clickable: true, onClick: r => openMoistPopup(r, 'all'), getValue: r => r.mrCount },
        { key: 'excessMrs', label: 'Excess MRs', type: 'count', totalMode: 'sum', clickable: true, onClick: r => openMoistPopup(r, 'excess'), getValue: r => r.excessMrs },
        { key: 'recMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.recMt },
        { key: 'avgMoist', label: 'Avg Moisture %', type: 'percent', grandTotalValue: overallAvg, getValue: r => r.avgMoist },
        { key: 'avgLimit', label: 'Avg Limit %', type: 'percent', getValue: r => r.avgLimit },
        { key: 'avgExcess', label: 'Avg Excess %', type: 'percent', getValue: r => r.avgExcess },
        { key: 'incidencePct', label: 'Excess Incidence %', type: 'percent', grandTotalValue: overallIncidence, getValue: r => r.incidencePct },
        { key: 'dedAmt', label: 'Moisture Ded. Amt', type: 'currency', totalMode: 'sum', clickable: true, onClick: r => openMoistPopup(r, 'deduction'), getValue: r => r.dedAmt },
        groupBy === 'grade'
          ? { key: 'dedContribPct', label: 'Ded. Share %', type: 'text', align: 'right', sortValue: r => r.dedContribPct, grandTotalValue: grandDed > 0 ? '100%' : '0%', getValue: r => `${Math.round(r.dedContribPct)}%` }
          : { key: 'dedContribPct', label: 'Ded. Share %', type: 'percent', grandTotalValue: grandDed > 0 ? 100 : 0, getValue: r => r.dedContribPct }
      ];

      return {
        kpis: [
          { label: 'Total Inspected MRs', value: formatCount(millInsp.length), onClick: () => onOpenDrillDown({ type: 'moisture_detail', title: 'ALL INSPECTED MRs — MOISTURE', reportingPeriod: reportingPeriodLabel, records: millInsp, initialMode: 'all' }) },
          { label: 'Excess Moisture MRs', value: formatCount(excessAll.length), onClick: () => onOpenDrillDown({ type: 'moisture_detail', title: 'EXCESS MOISTURE MRs', reportingPeriod: reportingPeriodLabel, records: millInsp, initialMode: 'excess' }) },
          { label: 'Weighted Avg Moisture %', value: formatPercent(overallAvg) },
          { label: 'Excess Moisture Incidence %', value: formatPercent(overallIncidence) },
          { label: 'Moisture Deduction Amount', value: formatCurrencyINR(grandDed, financialUnit), onClick: () => onOpenDrillDown({ type: 'moisture_detail', title: 'MOISTURE DEDUCTION MRs', reportingPeriod: reportingPeriodLabel, records: millInsp, initialMode: 'deduction' }) }
        ],
        charts: (
          <div className="space-y-3">
            <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3 flex flex-wrap items-center gap-1.5">
              {[
                { id: 'avg', label: 'Avg Moisture %' },
                { id: 'excess_mrs', label: 'Excess Moisture MRs' },
                { id: 'incidence', label: 'Excess Incidence %' },
                { id: 'ded_amt', label: 'Moisture Deduction Amt' },
                { id: 'ded_pct', label: 'Deduction Share %' }
              ].map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMoistureMetric(m.id as any)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                    moistureMetric === m.id
                      ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                      : 'bg-[#FFFCFB] text-[#404040] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:text-[#D94B5A]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <FullDatasetVerticalColumnChart
              title={`${dimLabel} Wise Moisture Analysis`}
              data={grouped.map(g => {
                const val =
                  moistureMetric === 'excess_mrs'
                    ? g.excessMrs
                    : moistureMetric === 'incidence'
                      ? g.incidencePct
                      : moistureMetric === 'ded_amt'
                        ? g.dedAmt
                        : moistureMetric === 'ded_pct'
                          ? g.dedContribPct
                          : g.avgMoist;
                return {
                  name: g.key,
                  value: Number(val.toFixed(2)),
                  label: moistureMetric === 'ded_amt' ? formatCurrencyINR(val, financialUnit) : moistureMetric === 'excess_mrs' ? formatCount(val) : (groupBy === 'grade' && moistureMetric === 'ded_pct') ? `${Math.round(val)}%` : `${val.toFixed(2)}%`,
                  color: moistureMetric === 'ded_amt' || moistureMetric === 'excess_mrs' ? '#DC2626' : '#D94B5A',
                  payload: g,
                  meta: { 'Insp MRs': formatCount(g.mrCount), 'Excess MRs': formatCount(g.excessMrs), 'Deduction': formatCurrencyINR(g.dedAmt, financialUnit) }
                };
              })}
              valueFormatter={v => (moistureMetric === 'ded_amt' ? formatCurrencyINR(v, financialUnit) : moistureMetric === 'excess_mrs' ? formatCount(v) : (groupBy === 'grade' && moistureMetric === 'ded_pct') ? `${Math.round(v)}%` : formatPercent(v))}
              onBarClick={item => item.payload && openMoistPopup(item.payload)}
            />
          </div>
        ),
        columns,
        rows: grouped,
        defaultSortKey: 'dedAmt',
        onRowClick: r => openMoistPopup(r)
      };
    }

    // 4. GRADE DOWN REPORT (Section 22)
    if (sk === 'grade_down') {
      const grouped = groupGenericRecords(millInsp, groupBy).map(g => {
        const wSum = g.records.reduce((s, r) => s + (r.receivedMt > 0 ? r.receivedMt : 1), 0);
        const recMt = g.records.reduce((s, r) => s + r.receivedMt, 0);
        const affected = g.records.filter(r => r.gradeDownPct > 0.01 || Number(r.gradeDownAmt || 0) > 0);
        const gdMt = affected.reduce((s, r) => s + r.receivedMt, 0);
        const avgGdPct = wSum > 0 ? g.records.reduce((s, r) => s + r.gradeDownPct * (r.receivedMt > 0 ? r.receivedMt : 1), 0) / wSum : 0;
        const incidencePct = g.records.length > 0 ? (affected.length / g.records.length) * 100 : 0;
        const dedAmt = g.records.reduce((s, r) => s + Number(r.gradeDownAmt || 0), 0);
        return {
          key: g.key,
          mrCount: g.records.length,
          gdMrs: affected.length,
          recMt,
          gdMt,
          avgGdPct,
          incidencePct,
          dedAmt,
          records: g.records
        };
      });
      const allAffected = millInsp.filter(r => r.gradeDownPct > 0.01 || Number(r.gradeDownAmt || 0) > 0);
      const totalGdMt = allAffected.reduce((s, r) => s + r.receivedMt, 0);
      const totalGdDed = millInsp.reduce((s, r) => s + Number(r.gradeDownAmt || 0), 0);
      const totalW = millInsp.reduce((s, r) => s + (r.receivedMt > 0 ? r.receivedMt : 1), 0);
      const avgGdAll = totalW > 0 ? millInsp.reduce((s, r) => s + r.gradeDownPct * (r.receivedMt > 0 ? r.receivedMt : 1), 0) / totalW : 0;

      type GRow = typeof grouped[number];
      const openGdPopup = (r: GRow) =>
        onOpenDrillDown({
          type: 'grade_down_detail',
          title: `${r.key} — GRADE DOWN DETAILS`,
          reportingPeriod: reportingPeriodLabel,
          records: r.records,
          initialMode: 'affected'
        });

      const columns: EnterpriseTableColumn<GRow>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'key', label: dimLabel, clickable: true, onClick: openGdPopup, getValue: r => r.key },
        { key: 'mrCount', label: 'Insp MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
        { key: 'gdMrs', label: 'Grade Down MRs', type: 'count', totalMode: 'sum', getValue: r => r.gdMrs },
        { key: 'recMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.recMt },
        { key: 'gdMt', label: 'Grade Down MT', type: 'mt', totalMode: 'sum', getValue: r => r.gdMt },
        { key: 'avgGdPct', label: 'Avg Grade Down %', type: 'percent', grandTotalValue: avgGdAll, getValue: r => r.avgGdPct },
        { key: 'incidencePct', label: 'Incidence %', type: 'percent', getValue: r => r.incidencePct },
        { key: 'dedAmt', label: 'Grade Down Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.dedAmt }
      ];

      return {
        kpis: [
          { label: 'Total Inspected Lots', value: formatCount(millInsp.length), onClick: () => onOpenDrillDown({ type: 'grade_down_detail', title: 'ALL INSPECTED LOTS', reportingPeriod: reportingPeriodLabel, records: millInsp, initialMode: 'all' }) },
          { label: 'Grade Down Affected Lots', value: formatCount(allAffected.length), onClick: () => onOpenDrillDown({ type: 'grade_down_detail', title: 'GRADE DOWN AFFECTED LOTS', reportingPeriod: reportingPeriodLabel, records: millInsp, initialMode: 'affected' }) },
          { label: 'Grade Down Quantity MT', value: `${formatQuantityMT(totalGdMt)} MT` },
          { label: 'Avg Grade Down %', value: formatPercent(avgGdAll) },
          { label: 'Grade Down Deduction', value: formatCurrencyINR(totalGdDed, financialUnit) }
        ],
        charts: (
          <div className="space-y-3">
            <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3 flex flex-wrap items-center gap-1.5">
              {[
                { id: 'ded', label: 'Grade Down Deduction Amt' },
                { id: 'pct', label: 'Avg Grade Down %' },
                { id: 'mrs', label: 'Affected MR Count' },
                { id: 'mt', label: 'Grade Down MT' },
                { id: 'incidence', label: 'Incidence %' }
              ].map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setGdMetric(m.id as any)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                    gdMetric === m.id
                      ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                      : 'bg-[#FFFCFB] text-[#404040] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:text-[#D94B5A]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <FullDatasetVerticalColumnChart
              title={`${dimLabel} Wise Grade Down Analysis`}
              data={grouped.map(g => {
                const val =
                  gdMetric === 'pct'
                    ? g.avgGdPct
                    : gdMetric === 'mrs'
                      ? g.gdMrs
                      : gdMetric === 'mt'
                        ? g.gdMt
                        : gdMetric === 'incidence'
                          ? g.incidencePct
                          : g.dedAmt;
                return {
                  name: g.key,
                  value: Number(val.toFixed(2)),
                  label: gdMetric === 'ded' ? formatCurrencyINR(val, financialUnit) : gdMetric === 'mrs' ? formatCount(val) : gdMetric === 'mt' ? `${val.toFixed(1)} MT` : `${val.toFixed(2)}%`,
                  color: '#D94B5A',
                  payload: g
                };
              })}
              valueFormatter={v => (gdMetric === 'ded' ? formatCurrencyINR(v, financialUnit) : gdMetric === 'mrs' ? formatCount(v) : gdMetric === 'mt' ? `${formatQuantityMT(v)} MT` : formatPercent(v))}
              onBarClick={item => item.payload && openGdPopup(item.payload)}
            />
          </div>
        ),
        columns,
        rows: grouped,
        defaultSortKey: 'dedAmt',
        onRowClick: openGdPopup
      };
    }

    // 5. QUALITY PARAMETERS (Dust, NCV, Habijabi, Chatta, Rope, CT, Quality Deduction, Consolidated Quality)
    if (['dust', 'ncv', 'habijabi', 'chatta', 'rope', 'ct', 'quality_deduction', 'consolidated_quality'].includes(sk)) {
      const paramMap: Record<string, 'dust' | 'ncv' | 'habijabi' | 'chatta' | 'rope' | 'ct' | 'consolidated'> = {
        dust: 'dust',
        ncv: 'ncv',
        habijabi: 'habijabi',
        chatta: 'chatta',
        rope: 'rope',
        ct: 'ct',
        quality_deduction: 'consolidated',
        consolidated_quality: 'consolidated'
      };
      const paramKey = paramMap[sk] || 'consolidated';

      const grouped = groupGenericRecords(millInsp, groupBy).map(g => {
        const wSum = g.records.reduce((s, r) => s + (r.receivedMt > 0 ? r.receivedMt : 1), 0);
        const recMt = g.records.reduce((s, r) => s + r.receivedMt, 0);
        const avgDust = wSum > 0 ? g.records.reduce((s, r) => s + r.dustPct * (r.receivedMt > 0 ? r.receivedMt : 1), 0) / wSum : 0;
        const avgNcv = wSum > 0 ? g.records.reduce((s, r) => s + r.ncvPct * (r.receivedMt > 0 ? r.receivedMt : 1), 0) / wSum : 0;
        const avgCt = wSum > 0 ? g.records.reduce((s, r) => s + r.ctPct * (r.receivedMt > 0 ? r.receivedMt : 1), 0) / wSum : 0;
        const habKg = g.records.reduce((s, r) => s + r.habijabiKg, 0);
        const chattaKg = g.records.reduce((s, r) => s + r.chottaKg, 0);
        const ropeKg = g.records.reduce((s, r) => s + r.ropesKg, 0);
        const totalDed = g.records.reduce((s, r) => s + Number(r.totalDeductionAmt || 0), 0);
        return {
          key: g.key,
          mrCount: g.records.length,
          recMt,
          avgDust,
          avgNcv,
          avgCt,
          habKg,
          chattaKg,
          ropeKg,
          totalDed,
          records: g.records
        };
      });

      type QRow = typeof grouped[number];
      const openQPopup = (r: QRow) =>
        onOpenDrillDown({
          type: 'quality_param_detail',
          title: `${r.key} — ${report.title.toUpperCase()}`,
          reportingPeriod: reportingPeriodLabel,
          param: paramKey,
          records: r.records
        });

      const columns: EnterpriseTableColumn<QRow>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'key', label: dimLabel, clickable: true, onClick: openQPopup, getValue: r => r.key },
        { key: 'mrCount', label: 'Insp MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
        { key: 'recMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.recMt },
        { key: 'avgDust', label: 'Avg Dust %', type: 'percent', getValue: r => r.avgDust },
        { key: 'avgNcv', label: 'Avg NCV %', type: 'percent', getValue: r => r.avgNcv },
        { key: 'habKg', label: 'Habijabi (Kg)', type: 'qtl', totalMode: 'sum', getValue: r => r.habKg },
        { key: 'chattaKg', label: 'Chatta (Kg)', type: 'qtl', totalMode: 'sum', getValue: r => r.chattaKg },
        { key: 'ropeKg', label: 'Rope (Kg)', type: 'qtl', totalMode: 'sum', getValue: r => r.ropeKg },
        { key: 'avgCt', label: 'Avg CT %', type: 'percent', getValue: r => r.avgCt },
        { key: 'totalDed', label: 'Total Quality Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.totalDed }
      ];

      // Area x Grade Matrix for Consolidated Quality
      const matrixData = (() => {
        const areas = Array.from(new Set(millInsp.map(m => m.area).filter(a => a && a !== '-'))).slice(0, 12);
        const grades = Array.from(new Set(millInsp.map(m => m.grade).filter(g => g && g !== '-'))).slice(0, 8);
        const cellMap = new Map<string, { row: string; col: string; sumMoist: number; count: number; records: MillInspectionQualityRecord[] }>();
        millInsp.forEach(m => {
          if (!areas.includes(m.area) || !grades.includes(m.grade)) return;
          const k = `${m.area}__${m.grade}`;
          if (!cellMap.has(k)) cellMap.set(k, { row: m.area, col: m.grade, sumMoist: 0, count: 0, records: [] });
          const b = cellMap.get(k)!;
          b.sumMoist += m.actualMoisture;
          b.count += 1;
          b.records.push(m);
        });
        return {
          rows: areas,
          cols: grades,
          cells: Array.from(cellMap.values()).map(c => ({
            row: c.row,
            col: c.col,
            value: c.count > 0 ? c.sumMoist / c.count : 0,
            display: `${(c.sumMoist / c.count).toFixed(1)}% (${c.count})`,
            payload: c.records
          }))
        };
      })();

      return {
        kpis: [
          { label: 'Inspected MRs', value: formatCount(millInsp.length), onClick: () => onOpenDrillDown({ type: 'quality_param_detail', title: report.title.toUpperCase(), reportingPeriod: reportingPeriodLabel, param: paramKey, records: millInsp }) },
          { label: 'Received MT', value: `${formatQuantityMT(millInsp.reduce((s, r) => s + r.receivedMt, 0))} MT` },
          { label: 'Habijabi / Chatta / Rope', value: `${formatQuantityMT(millInsp.reduce((s, r) => s + r.habijabiChattaRopeKg, 0), 1)} Kg` },
          { label: 'Total Quality Deductions', value: formatCurrencyINR(millInsp.reduce((s, r) => s + Number(r.totalDeductionAmt || 0), 0), financialUnit) }
        ],
        charts: (
          <div className="space-y-4">
            <FullDatasetVerticalColumnChart
              title={`${dimLabel} Wise ${report.title}`}
              data={grouped.map(g => {
                const val =
                  sk === 'dust'
                    ? g.avgDust
                    : sk === 'ncv'
                      ? g.avgNcv
                      : sk === 'habijabi'
                        ? g.habKg
                        : sk === 'chatta'
                          ? g.chattaKg
                          : sk === 'rope'
                            ? g.ropeKg
                            : sk === 'ct'
                              ? g.avgCt
                              : g.totalDed;
                return { name: g.key, value: Number(val.toFixed(2)), payload: g };
              })}
              valueFormatter={v =>
                ['dust', 'ncv', 'ct'].includes(sk)
                  ? formatPercent(v)
                  : ['habijabi', 'chatta', 'rope'].includes(sk)
                    ? `${v.toFixed(1)} Kg`
                    : formatCurrencyINR(v, financialUnit)
              }
              primaryColor="#D94B5A"
              onBarClick={item => item.payload && openQPopup(item.payload)}
            />
            {sk === 'consolidated_quality' && matrixData.rows.length > 0 && matrixData.cols.length > 0 && (
              <MatrixHeatmapGrid
                title="Area × Grade Average Moisture Matrix"
                rows={matrixData.rows}
                cols={matrixData.cols}
                cells={matrixData.cells}
                onCellClick={cell =>
                  onOpenDrillDown({
                    type: 'moisture_detail',
                    title: `${cell.row} × ${cell.col} — QUALITY DETAILS`,
                    reportingPeriod: reportingPeriodLabel,
                    records: cell.payload || []
                  })
                }
              />
            )}
          </div>
        ),
        columns,
        rows: grouped,
        defaultSortKey: 'totalDed',
        onRowClick: openQPopup
      };
    }

    // 6. PAYMENTS & PREMIUM REPORTS (Sections 25 & 28)
    if (['payment_summary', 'payment_register', 'outstanding_payment', 'premium_report'].includes(sk)) {
      const grouped = groupGenericRecords(payOps, groupBy).map(g => {
        const payable = g.records.reduce((s, r) => s + r.payableAmount, 0);
        const advancePaid = g.records.reduce((s, r) => s + Number(r.advancePaidAmt || 0), 0);
        const paid = g.records.reduce((s, r) => s + r.paidAmount, 0);
        const outstanding = Math.max(0, payable - paid);
        const premium = g.records.reduce((s, r) => s + r.premiumAmount, 0);
        const ded = g.records.reduce((s, r) => s + r.deductionAmount, 0);
        return {
          key: g.key,
          vouchers: g.records.length,
          payable,
          advancePaid,
          paid,
          outstanding,
          premium,
          ded,
          paidPct: payable > 0 ? (paid / payable) * 100 : 0,
          records: g.records
        };
      });

      const totPayable = payOps.reduce((s, p) => s + p.payableAmount, 0);
      const totPaid = payOps.reduce((s, p) => s + p.paidAmount, 0);
      const totOut = Math.max(0, totPayable - totPaid);
      const totPrem = payOps.reduce((s, p) => s + p.premiumAmount, 0);

      type PRow = typeof grouped[number];
      const openPayPopup = (r: PRow) =>
        onOpenDrillDown({
          type: 'payment_vouchers',
          title: `${r.key} — PAYMENT VOUCHERS`,
          reportingPeriod: reportingPeriodLabel,
          vouchers: r.records
        });

      const isPremiumReport = sk === 'premium_report';

      const allColumns: EnterpriseTableColumn<PRow>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'key', label: dimLabel, clickable: true, onClick: openPayPopup, getValue: r => r.key },
        { key: 'vouchers', label: 'Vouchers', type: 'count', totalMode: 'sum', getValue: r => r.vouchers },
        { key: 'payable', label: 'Payable Amount', type: 'currency', totalMode: 'sum', getValue: r => r.payable },
        ...(!isPremiumReport
          ? [{ key: 'advancePaid', label: 'Advance Paid', type: 'currency' as const, totalMode: 'sum' as const, getValue: (r: PRow) => r.advancePaid }]
          : []),
        { key: 'paid', label: 'Payment Made', type: 'currency', totalMode: 'sum', getValue: r => r.paid },
        { key: 'outstanding', label: 'Outstanding Payable', type: 'currency', totalMode: 'sum', getValue: r => r.outstanding },
        { key: 'premium', label: 'Premium', type: 'currency', totalMode: 'sum', getValue: r => r.premium },
        { key: 'paidPct', label: 'Paid %', type: 'percent', getValue: r => r.paidPct }
      ];

      return {
        kpis: isPremiumReport
          ? [
              {
                label: 'Total Premium',
                value: formatCurrencyINR(totPrem, financialUnit),
                onClick: () =>
                  onOpenDrillDown({
                    type: 'payment_vouchers',
                    title: 'PREMIUM VOUCHERS',
                    reportingPeriod: reportingPeriodLabel,
                    vouchers: payOps.filter(v => v.premiumAmount > 0)
                  })
              }
            ]
          : [
              { label: 'Total Vouchers', value: formatCount(payOps.length), onClick: () => onOpenDrillDown({ type: 'payment_vouchers', title: 'ALL PAYMENT VOUCHERS', reportingPeriod: reportingPeriodLabel, vouchers: payOps }) },
              { label: 'Payable Amount', value: formatCurrencyINR(totPayable, financialUnit) },
              { label: 'Payment Made', value: formatCurrencyINR(totPaid, financialUnit), onClick: () => onOpenDrillDown({ type: 'payment_vouchers', title: 'PAID VOUCHERS', reportingPeriod: reportingPeriodLabel, vouchers: payOps.filter(v => v.paidAmount > 0) }) },
              { label: 'Outstanding Payable', value: formatCurrencyINR(totOut, financialUnit), onClick: () => onOpenDrillDown({ type: 'payment_vouchers', title: 'OUTSTANDING PAYMENT VOUCHERS', reportingPeriod: reportingPeriodLabel, vouchers: payOps.filter(v => v.payableAmount - v.paidAmount > 1) }) },
              { label: 'Total Premium', value: formatCurrencyINR(totPrem, financialUnit), onClick: () => onOpenDrillDown({ type: 'payment_vouchers', title: 'PREMIUM VOUCHERS', reportingPeriod: reportingPeriodLabel, vouchers: payOps.filter(v => v.premiumAmount > 0) }) }
            ],
        charts: isPremiumReport ? (
          <FullDatasetVerticalColumnChart
            title={`${dimLabel} Wise Quality Premium`}
            data={grouped.filter(g => g.premium > 0).map(g => ({ name: g.key, value: g.premium, payload: g }))}
            valueFormatter={v => formatCurrencyINR(v, financialUnit)}
            yAxisFormatter={v => formatAxisCurrencyINR(v, financialUnit)}
            primaryColor="#D94B5A"
            onBarClick={item => item.payload && openPayPopup(item.payload)}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <GroupedVerticalColumnChart
                title={`${dimLabel} Wise Payment Made vs Outstanding`}
                data={grouped.slice(0, 30)}
                xKey="key"
                stacked
                series={[
                  { dataKey: 'paid', label: 'Payment Made', color: '#16A34A' },
                  { dataKey: 'outstanding', label: 'Outstanding', color: '#D69E18' }
                ]}
                valueFormatter={v => formatCurrencyINR(v, financialUnit)}
                yAxisFormatter={v => formatAxisCurrencyINR(v, financialUnit)}
                onCategoryClick={row => openPayPopup(row as PRow)}
              />
            </div>
            <ModernDoughnutChart
              title="Paid vs Outstanding Split"
              slices={[
                { name: 'Payment Made', value: totPaid, color: '#16A34A' },
                { name: 'Outstanding Payable', value: totOut, color: '#D69E18' }
              ]}
              centerValue={`${(totPayable > 0 ? (totPaid / totPayable) * 100 : 0).toFixed(1)}%`}
              centerLabel="Paid Ratio"
              valueFormatter={v => formatCurrencyINR(v, financialUnit)}
            />
          </div>
        ),
        columns: allColumns,
        rows: grouped,
        defaultSortKey: isPremiumReport ? 'premium' : sk === 'outstanding_payment' ? 'outstanding' : 'payable',
        onRowClick: openPayPopup
      };
    }

    // 7. ADVANCE ELIGIBLE MRs (Section 32)
    if (sk === 'advance_report') {
      const grouped = groupGenericRecords(advanceMrs, groupBy).map(g => ({
        key: g.key,
        mrCount: g.records.length,
        arrWtMt: g.records.reduce((s, r) => s + r.arrWtMt, 0),
        materialVal: g.records.reduce((s, r) => s + r.materialValue, 0),
        eligibleAmt: g.records.reduce((s, r) => s + r.eligibleAdvanceAmt, 0),
        paidAmt: g.records.reduce((s, r) => s + r.paidAdvanceAmt, 0),
        pendingAmt: g.records.reduce((s, r) => s + r.pendingAdvanceAmt, 0),
        records: g.records
      }));
      type ARow = typeof grouped[number];
      const openAdvPopup = (r: ARow) =>
        onOpenDrillDown({ type: 'advance_mrs', title: `${r.key} — ADVANCE ELIGIBLE MRs`, reportingPeriod: reportingPeriodLabel, records: r.records });

      const columns: EnterpriseTableColumn<ARow>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'key', label: dimLabel, clickable: true, onClick: openAdvPopup, getValue: r => r.key },
        { key: 'mrCount', label: 'Eligible MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
        { key: 'arrWtMt', label: 'Arrived MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrWtMt },
        { key: 'materialVal', label: 'Material Value', type: 'currency', totalMode: 'sum', getValue: r => r.materialVal },
        { key: 'eligibleAmt', label: 'Eligible Advance', type: 'currency', totalMode: 'sum', getValue: r => r.eligibleAmt },
        { key: 'paidAmt', label: 'Paid Advance', type: 'currency', totalMode: 'sum', getValue: r => r.paidAmt },
        { key: 'pendingAmt', label: 'Pending Advance', type: 'currency', totalMode: 'sum', getValue: r => r.pendingAmt }
      ];

      return {
        kpis: [
          { label: 'Advance Eligible MRs', value: formatCount(advanceMrs.length), onClick: () => onOpenDrillDown({ type: 'advance_mrs', title: 'ALL ADVANCE ELIGIBLE MRs', reportingPeriod: reportingPeriodLabel, records: advanceMrs }) },
          { label: 'Total Eligible Advance', value: formatCurrencyINR(advanceMrs.reduce((s, r) => s + r.eligibleAdvanceAmt, 0), financialUnit) },
          { label: 'Advance Paid', value: formatCurrencyINR(advanceMrs.reduce((s, r) => s + r.paidAdvanceAmt, 0), financialUnit) },
          { label: 'Pending Advance', value: formatCurrencyINR(advanceMrs.reduce((s, r) => s + r.pendingAdvanceAmt, 0), financialUnit) }
        ],
        charts: (
          <GroupedVerticalColumnChart
            title={`${dimLabel} Wise Advance Paid vs Pending`}
            data={grouped.slice(0, 30)}
            xKey="key"
            stacked
            series={[
              { dataKey: 'paidAmt', label: 'Paid Advance', color: '#16A34A' },
              { dataKey: 'pendingAmt', label: 'Pending Advance', color: '#D69E18' }
            ]}
            valueFormatter={v => formatCurrencyINR(v, financialUnit)}
            onCategoryClick={row => openAdvPopup(row as ARow)}
          />
        ),
        columns,
        rows: grouped,
        defaultSortKey: 'pendingAmt',
        onRowClick: openAdvPopup
      };
    }

    // 8. SETTLEMENT REGISTER & PENDING SETTLEMENT (Section 32)
    if (sk === 'settlement_report' || sk === 'pending_settlement') {
      if (sk === 'pending_settlement') {
        const unsettled = millInsp.filter(m => !m.hasSettlement);
        const grouped = groupGenericRecords(unsettled, groupBy).map(g => ({
          key: g.key,
          mrCount: g.records.length,
          recMt: g.records.reduce((s, r) => s + r.receivedMt, 0),
          estVal: g.records.reduce((s, r) => s + r.estimatedValue, 0),
          dedAmt: g.records.reduce((s, r) => s + Number(r.totalDeductionAmt || 0), 0),
          records: g.records
        }));
        type UnRow = typeof grouped[number];
        const openUnPopup = (r: UnRow) =>
          onOpenDrillDown({ type: 'moisture_detail', title: `${r.key} — PENDING SETTLEMENT MRs`, reportingPeriod: reportingPeriodLabel, records: r.records });
        return {
          kpis: [
            { label: 'Unsettled Inspected MRs', value: formatCount(unsettled.length), onClick: () => onOpenDrillDown({ type: 'moisture_detail', title: 'PENDING SETTLEMENT MRs', reportingPeriod: reportingPeriodLabel, records: unsettled }) },
            { label: 'Pending Settlement MT', value: `${formatQuantityMT(unsettled.reduce((s, m) => s + m.receivedMt, 0))} MT` },
            { label: 'Estimated Value', value: formatCurrencyINR(unsettled.reduce((s, m) => s + m.estimatedValue, 0), financialUnit) },
            { label: 'Settlement Completion %', value: formatPercent(millInsp.length > 0 ? ((millInsp.length - unsettled.length) / millInsp.length) * 100 : 100) }
          ],
          charts: (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2">
                <FullDatasetVerticalColumnChart
                  title={`${dimLabel} Wise Unsettled Inspected MRs`}
                  data={grouped.map(g => ({ name: g.key, value: g.mrCount, payload: g }))}
                  valueFormatter={v => `${formatCount(v)} MRs`}
                  primaryColor="#D94B5A"
                  onBarClick={item => item.payload && openUnPopup(item.payload)}
                />
              </div>
              <HalfDoughnutProgress
                title="Settlement Completion"
                percentage={millInsp.length > 0 ? ((millInsp.length - unsettled.length) / millInsp.length) * 100 : 100}
                primaryLabel="Settled MRs"
                primaryValue={formatCount(millInsp.length - unsettled.length)}
                secondaryLabel="Pending MRs"
                secondaryValue={formatCount(unsettled.length)}
                accentColor="#D94B5A"
              />
            </div>
          ),
          columns: [
            { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
            { key: 'key', label: dimLabel, clickable: true, onClick: openUnPopup, getValue: r => r.key },
            { key: 'mrCount', label: 'Unsettled MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
            { key: 'recMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.recMt },
            { key: 'estVal', label: 'Estimated Value', type: 'currency', totalMode: 'sum', getValue: r => r.estVal },
            { key: 'dedAmt', label: 'Est. Deductions', type: 'currency', totalMode: 'sum', getValue: r => r.dedAmt }
          ],
          rows: grouped,
          defaultSortKey: 'mrCount',
          onRowClick: openUnPopup
        };
      }

      const grouped = groupGenericRecords(settlements, groupBy).map(g => ({
        key: g.key,
        mrCount: g.records.length,
        weightMt: g.records.reduce((s, r) => s + r.weightMt, 0),
        materialVal: g.records.reduce((s, r) => s + r.materialValue, 0),
        totalDed: g.records.reduce((s, r) => s + r.totalDeductionAmt, 0),
        netPayable: g.records.reduce((s, r) => s + r.netPayableAmt, 0),
        records: g.records
      }));
      type SRow = typeof grouped[number];
      const openSettPopup = (r: SRow) =>
        onOpenDrillDown({ type: 'settlement_mrs', title: `${r.key} — SETTLEMENT DETAILS`, reportingPeriod: reportingPeriodLabel, records: r.records });

      return {
        kpis: [
          { label: 'Settled MRs', value: formatCount(settlements.length), onClick: () => onOpenDrillDown({ type: 'settlement_mrs', title: 'ALL SETTLED MRs', reportingPeriod: reportingPeriodLabel, records: settlements }) },
          { label: 'Settled Weight MT', value: `${formatQuantityMT(settlements.reduce((s, r) => s + r.weightMt, 0))} MT` },
          { label: 'Total Settlement Deductions', value: formatCurrencyINR(settlements.reduce((s, r) => s + r.totalDeductionAmt, 0), financialUnit) },
          { label: 'Net Settlement Amount', value: formatCurrencyINR(settlements.reduce((s, r) => s + r.netPayableAmt, 0), financialUnit) }
        ],
        charts: (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <FullDatasetVerticalColumnChart
                title={`${dimLabel} Wise Net Settlement Amount`}
                data={grouped.map(g => ({ name: g.key, value: g.netPayable, payload: g }))}
                valueFormatter={v => formatCurrencyINR(v, financialUnit)}
                primaryColor="#D94B5A"
                onBarClick={item => item.payload && openSettPopup(item.payload)}
              />
            </div>
            <HalfDoughnutProgress
              title="Inspection to Settlement Rate"
              percentage={millInsp.length > 0 ? Math.min(100, (settlements.length / millInsp.length) * 100) : 100}
              primaryLabel="Settled MRs"
              primaryValue={formatCount(settlements.length)}
              secondaryLabel="Inspected MRs"
              secondaryValue={formatCount(millInsp.length)}
            />
          </div>
        ),
        columns: [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'key', label: dimLabel, clickable: true, onClick: openSettPopup, getValue: r => r.key },
          { key: 'mrCount', label: 'Settled MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
          { key: 'weightMt', label: 'Settled MT', type: 'mt', totalMode: 'sum', getValue: r => r.weightMt },
          { key: 'materialVal', label: 'Material Value', type: 'currency', totalMode: 'sum', getValue: r => r.materialVal },
          { key: 'totalDed', label: 'Total Deductions', type: 'currency', totalMode: 'sum', getValue: r => r.totalDed },
          { key: 'netPayable', label: 'Net Payable', type: 'currency', totalMode: 'sum', getValue: r => r.netPayable }
        ],
        rows: grouped,
        defaultSortKey: 'netPayable',
        onRowClick: openSettPopup
      };
    }

    // 9. APMC DETAILS (Section 31)
    if (sk === 'apmc_report') {
      const grouped = groupGenericRecords(apmcDetails, groupBy).map(g => ({
        key: g.key,
        mrCount: g.records.length,
        weightMt: g.records.reduce((s, r) => s + r.weightMt, 0),
        challanApmc: g.records.reduce((s, r) => s + r.challanApmc, 0),
        actualApmc: g.records.reduce((s, r) => s + r.actualApmc, 0),
        apmcDiff: g.records.reduce((s, r) => s + r.apmcDiff, 0),
        records: g.records
      }));
      type ApmcRow = typeof grouped[number];
      const openApmcPopup = (r: ApmcRow) =>
        onOpenDrillDown({ type: 'apmc_details', title: `${r.key} — APMC DETAILS`, reportingPeriod: reportingPeriodLabel, records: r.records });

      return {
        kpis: [
          { label: 'APMC Applicable MRs', value: formatCount(apmcDetails.length), onClick: () => onOpenDrillDown({ type: 'apmc_details', title: 'ALL APMC DETAILS', reportingPeriod: reportingPeriodLabel, records: apmcDetails }) },
          { label: 'Challan APMC', value: formatCurrencyINR(apmcDetails.reduce((s, r) => s + r.challanApmc, 0), financialUnit) },
          { label: 'Actual APMC', value: formatCurrencyINR(apmcDetails.reduce((s, r) => s + r.actualApmc, 0), financialUnit) },
          { label: 'APMC Variance', value: formatCurrencyINR(apmcDetails.reduce((s, r) => s + r.apmcDiff, 0), financialUnit) }
        ],
        charts: (
          <GroupedVerticalColumnChart
            title={`${dimLabel} Wise Challan vs Actual APMC`}
            data={grouped.slice(0, 30)}
            xKey="key"
            series={[
              { dataKey: 'challanApmc', label: 'Challan APMC', color: '#D69E18' },
              { dataKey: 'actualApmc', label: 'Actual APMC', color: '#D94B5A' }
            ]}
            valueFormatter={v => formatCurrencyINR(v, financialUnit)}
            onCategoryClick={row => openApmcPopup(row as ApmcRow)}
          />
        ),
        columns: [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'key', label: dimLabel, clickable: true, onClick: openApmcPopup, getValue: r => r.key },
          { key: 'mrCount', label: 'APMC MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
          { key: 'weightMt', label: 'Weight MT', type: 'mt', totalMode: 'sum', getValue: r => r.weightMt },
          { key: 'challanApmc', label: 'Challan APMC', type: 'currency', totalMode: 'sum', getValue: r => r.challanApmc },
          { key: 'actualApmc', label: 'Actual APMC', type: 'currency', totalMode: 'sum', getValue: r => r.actualApmc },
          { key: 'apmcDiff', label: 'APMC Difference', type: 'currency', totalMode: 'sum', getValue: r => r.apmcDiff }
        ],
        rows: grouped,
        defaultSortKey: 'actualApmc',
        onRowClick: openApmcPopup
      };
    }

    // 10. DELIVERY DELAY & DELIVERY CLAIM (Section 26)
    if (sk === 'delivery_delay' || sk === 'delivery_claim') {
      const grouped = groupGenericRecords(deliveryClaims, groupBy).map(g => {
        const delayed = g.records.filter(r => r.isDelayed);
        const onTime = g.records.length - delayed.length;
        const avgDelay = delayed.length > 0 ? delayed.reduce((s, r) => s + r.detentionDays, 0) / delayed.length : 0;
        return {
          key: g.key,
          totalCount: g.records.length,
          onTime,
          delayedCount: delayed.length,
          onTimePct: g.records.length > 0 ? (onTime / g.records.length) * 100 : 100,
          avgDelay,
          weightMt: g.records.reduce((s, r) => s + r.weightMt, 0),
          claimAmt: g.records.reduce((s, r) => s + r.claimAmt, 0),
          records: g.records
        };
      });
      const allDelayed = deliveryClaims.filter(r => r.isDelayed);
      const overallAvgDelay = allDelayed.length > 0 ? allDelayed.reduce((s, r) => s + r.detentionDays, 0) / allDelayed.length : 0;

      type DRow = typeof grouped[number];
      const openDelPopup = (r: DRow) =>
        onOpenDrillDown({ type: 'delivery_claims', title: `${r.key} — DELIVERY & CLAIM DETAILS`, reportingPeriod: reportingPeriodLabel, records: r.records });

      return {
        kpis: [
          { label: 'Applicable Deliveries', value: formatCount(deliveryClaims.length), onClick: () => onOpenDrillDown({ type: 'delivery_claims', title: 'ALL DELIVERIES', reportingPeriod: reportingPeriodLabel, records: deliveryClaims }) },
          { label: 'On-Time Deliveries', value: formatCount(deliveryClaims.length - allDelayed.length) },
          { label: 'Delayed Deliveries', value: formatCount(allDelayed.length), onClick: () => onOpenDrillDown({ type: 'delivery_claims', title: 'DELAYED DELIVERIES', reportingPeriod: reportingPeriodLabel, records: allDelayed }) },
          { label: 'Avg Delay Days', value: `${overallAvgDelay.toFixed(1)} Days` },
          { label: 'Total Delivery Claim', value: formatCurrencyINR(deliveryClaims.reduce((s, r) => s + r.claimAmt, 0), financialUnit) }
        ],
        charts: (
          <GroupedVerticalColumnChart
            title={`${dimLabel} Wise On-Time vs Delayed Share (100% Stacked)`}
            data={grouped.slice(0, 30)}
            xKey="key"
            is100Pct
            series={[
              { dataKey: 'onTime', label: 'On-Time Deliveries', color: '#16A34A' },
              { dataKey: 'delayedCount', label: 'Delayed Deliveries', color: '#D94B5A' }
            ]}
            valueFormatter={v => formatCount(v)}
            onCategoryClick={row => openDelPopup(row as DRow)}
          />
        ),
        columns: [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'key', label: dimLabel, clickable: true, onClick: openDelPopup, getValue: r => r.key },
          { key: 'totalCount', label: 'Total Deliveries', type: 'count', totalMode: 'sum', getValue: r => r.totalCount },
          { key: 'onTime', label: 'On-Time', type: 'count', totalMode: 'sum', getValue: r => r.onTime },
          { key: 'delayedCount', label: 'Delayed', type: 'count', totalMode: 'sum', getValue: r => r.delayedCount },
          { key: 'onTimePct', label: 'On-Time %', type: 'percent', getValue: r => r.onTimePct },
          { key: 'avgDelay', label: 'Avg Delay Days', align: 'right', getValue: r => r.avgDelay.toFixed(1) },
          { key: 'weightMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.weightMt },
          { key: 'claimAmt', label: 'Claim Amount', type: 'currency', totalMode: 'sum', getValue: r => r.claimAmt }
        ],
        rows: grouped,
        defaultSortKey: 'claimAmt',
        onRowClick: openDelPopup
      };
    }

    // 11. SHORT & EXCESS / WEIGHT / RATE DEDUCTION (Section 29)
    if (['short_excess', 'weight_deduction', 'rate_deduction'].includes(sk)) {
      const grouped = groupGenericRecords(shortExcess, groupBy).map(g => {
        const shortQty = g.records.filter(r => r.variationType === 'short').reduce((s, r) => s + r.deductionQtyMt, 0);
        const excessQty = g.records.filter(r => r.variationType === 'excess').reduce((s, r) => s + r.deductionQtyMt, 0);
        return {
          key: g.key,
          poCount: g.records.length,
          contractMt: g.records.reduce((s, r) => s + r.contractMt, 0),
          recMt: g.records.reduce((s, r) => s + r.totalReceivedMt, 0),
          shortQty,
          excessQty,
          weightDed: g.records.reduce((s, r) => s + Number(r.weightDeductionAmt || 0), 0),
          rateDed: g.records.reduce((s, r) => s + Number(r.rateDeductionAmt || 0), 0),
          totalDed: g.records.reduce((s, r) => s + r.deductionAmount, 0),
          records: g.records
        };
      });
      type SeRow = typeof grouped[number];
      const openSePopup = (r: SeRow) =>
        onOpenDrillDown({ type: 'short_excess', title: `${r.key} — SHORT & EXCESS DETAILS`, reportingPeriod: reportingPeriodLabel, records: r.records });

      return {
        kpis: [
          { label: 'Applicable POs', value: formatCount(shortExcess.length), onClick: () => onOpenDrillDown({ type: 'short_excess', title: 'ALL SHORT & EXCESS POs', reportingPeriod: reportingPeriodLabel, records: shortExcess }) },
          { label: 'Weight Deduction', value: formatCurrencyINR(shortExcess.reduce((s, r) => s + Number(r.weightDeductionAmt || 0), 0), financialUnit) },
          { label: 'Rate Deduction', value: formatCurrencyINR(shortExcess.reduce((s, r) => s + Number(r.rateDeductionAmt || 0), 0), financialUnit) },
          { label: 'Total Short/Excess Ded.', value: formatCurrencyINR(shortExcess.reduce((s, r) => s + r.deductionAmount, 0), financialUnit) }
        ],
        charts: (
          <GroupedVerticalColumnChart
            title={`${dimLabel} Wise Short vs Excess Weight (MT)`}
            data={grouped.slice(0, 30)}
            xKey="key"
            series={[
              { dataKey: 'shortQty', label: 'Short Qty (MT)', color: '#D94B5A' },
              { dataKey: 'excessQty', label: 'Excess Qty (MT)', color: '#D69E18' }
            ]}
            valueFormatter={v => `${formatQuantityMT(v)} MT`}
            onCategoryClick={row => openSePopup(row as SeRow)}
          />
        ),
        columns: [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'key', label: dimLabel, clickable: true, onClick: openSePopup, getValue: r => r.key },
          { key: 'poCount', label: 'PO Count', type: 'count', totalMode: 'sum', getValue: r => r.poCount },
          { key: 'contractMt', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.contractMt },
          { key: 'recMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.recMt },
          { key: 'shortQty', label: 'Short MT', type: 'mt', totalMode: 'sum', getValue: r => r.shortQty },
          { key: 'excessQty', label: 'Excess MT', type: 'mt', totalMode: 'sum', getValue: r => r.excessQty },
          { key: 'weightDed', label: 'Weight Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.weightDed },
          { key: 'rateDed', label: 'Rate Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.rateDed },
          { key: 'totalDed', label: 'Total Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.totalDed }
        ],
        rows: grouped,
        defaultSortKey: sk === 'rate_deduction' ? 'rateDed' : sk === 'weight_deduction' ? 'weightDed' : 'totalDed',
        onRowClick: openSePopup
      };
    }

    // 12. TOTAL DEDUCTION SUMMARY (Section 27)
    if (sk === 'total_deduction') {
      const inspGrouped = groupGenericRecords(millInsp, groupBy);
      const seByKey = new Map<string, number>();
      shortExcess.forEach(s => {
        const k = extractDimKey(s, groupBy).mapKey;
        seByKey.set(k, (seByKey.get(k) || 0) + s.deductionAmount);
      });

      const rows = inspGrouped.map(g => {
        const mk = extractDimKey(g.records[0], groupBy).mapKey;
        const moist = g.records.reduce((s, r) => s + Number(r.moistureDeductionAmt || 0), 0);
        const gd = g.records.reduce((s, r) => s + Number(r.gradeDownAmt || 0), 0);
        const qualityOther = g.records.reduce(
          (s, r) =>
            s +
            Number(r.dustDeductionAmt || 0) +
            Number(r.ncvDeductionAmt || 0) +
            Number(r.habijabiDeductionAmt || 0) +
            Number(r.chattaDeductionAmt || 0) +
            Number(r.ropeDeductionAmt || 0) +
            Number(r.ctDeductionAmt || 0) +
            Number(r.otherDeductionAmt || 0),
          0
        );
        const se = seByKey.get(mk) || 0;
        const total = moist + gd + qualityOther + se;
        return { key: g.key, mrCount: g.records.length, moist, gd, qualityOther, se, total, records: g.records };
      });
      const grand = {
        moist: rows.reduce((s, r) => s + r.moist, 0),
        gd: rows.reduce((s, r) => s + r.gd, 0),
        qualityOther: rows.reduce((s, r) => s + r.qualityOther, 0),
        se: rows.reduce((s, r) => s + r.se, 0),
        total: rows.reduce((s, r) => s + r.total, 0)
      };

      type TdRow = typeof rows[number];
      const openTdPopup = (r: TdRow) =>
        onOpenDrillDown({ type: 'moisture_detail', title: `${r.key} — DEDUCTION DETAILS`, reportingPeriod: reportingPeriodLabel, records: r.records });

      return {
        kpis: [
          { label: 'Moisture Deduction', value: formatCurrencyINR(grand.moist, financialUnit) },
          { label: 'Grade Down Deduction', value: formatCurrencyINR(grand.gd, financialUnit) },
          { label: 'Quality & Other Ded.', value: formatCurrencyINR(grand.qualityOther, financialUnit) },
          { label: 'Short & Excess Ded.', value: formatCurrencyINR(grand.se, financialUnit) },
          { label: 'Grand Total Deductions', value: formatCurrencyINR(grand.total, financialUnit) }
        ],
        charts: (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <GroupedVerticalColumnChart
                title={`${dimLabel} Wise Deduction Breakdown`}
                data={rows.slice(0, 28)}
                xKey="key"
                stacked
                series={[
                  { dataKey: 'moist', label: 'Moisture', color: '#D94B5A' },
                  { dataKey: 'gd', label: 'Grade Down', color: '#D69E18' },
                  { dataKey: 'qualityOther', label: 'Quality / Other', color: '#F06D6C' },
                  { dataKey: 'se', label: 'Short/Excess', color: '#F5B942' }
                ]}
                valueFormatter={v => formatCurrencyINR(v, financialUnit)}
                onCategoryClick={row => openTdPopup(row as TdRow)}
              />
            </div>
            <ModernDoughnutChart
              title="Deduction Share"
              slices={[
                { name: 'Moisture', value: grand.moist, color: '#D94B5A' },
                { name: 'Grade Down', value: grand.gd, color: '#D69E18' },
                { name: 'Quality / Other', value: grand.qualityOther, color: '#F06D6C' },
                { name: 'Short & Excess', value: grand.se, color: '#F5B942' }
              ]}
              centerValue={formatCurrencyINR(grand.total, financialUnit)}
              centerLabel="Total Ded."
              valueFormatter={v => formatCurrencyINR(v, financialUnit)}
            />
          </div>
        ),
        columns: [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'key', label: dimLabel, clickable: true, onClick: openTdPopup, getValue: r => r.key },
          { key: 'mrCount', label: 'Insp MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
          { key: 'moist', label: 'Moisture Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.moist },
          { key: 'gd', label: 'Grade Down Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.gd },
          { key: 'qualityOther', label: 'Quality / Other', type: 'currency', totalMode: 'sum', getValue: r => r.qualityOther },
          { key: 'se', label: 'Short/Excess Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.se },
          { key: 'total', label: 'Total Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.total }
        ],
        rows,
        defaultSortKey: 'total',
        onRowClick: openTdPopup
      };
    }

    // 13. ARRIVAL & PIPELINE REPORTS (Procurement Pipeline, Arrival Summary, Temporary Arrival, Final Arrival, Pending Inspection, In-Transit)
    if (['procurement_pipeline', 'arrival_summary', 'temporary_arrival', 'final_arrival', 'pending_inspection', 'in_transit'].includes(sk)) {
      if (sk === 'temporary_arrival' || sk === 'in_transit') {
        const list = sk === 'in_transit' ? tempArrivals.filter(t => !t.isPromoted) : tempArrivals;
        const grouped = groupGenericRecords(list, groupBy).map(g => ({
          key: g.key,
          tempCount: g.records.length,
          promoted: g.records.filter(r => r.isPromoted).length,
          inTransit: g.records.filter(r => !r.isPromoted).length,
          weightMt: g.records.reduce((s, r) => s + r.weightMt, 0),
          records: g.records
        }));
        type TRow = typeof grouped[number];
        const openTempPopup = (r: TRow) =>
          onOpenDrillDown({ type: 'temp_arrivals', title: `${r.key} — TEMPORARY ARRIVALS`, reportingPeriod: reportingPeriodLabel, records: r.records });

        return {
          kpis: [
            { label: 'Temporary Arrival Slips', value: formatCount(list.length), onClick: () => onOpenDrillDown({ type: 'temp_arrivals', title: 'TEMPORARY ARRIVALS', reportingPeriod: reportingPeriodLabel, records: list }) },
            { label: 'Promoted to Final MR', value: formatCount(list.filter(t => t.isPromoted).length) },
            { label: 'In-Transit / Gate Pending', value: formatCount(list.filter(t => !t.isPromoted).length) },
            { label: 'Total Gate Weight MT', value: `${formatQuantityMT(list.reduce((s, t) => s + t.weightMt, 0))} MT` }
          ],
          charts: (
            <FullDatasetVerticalColumnChart
              title={`${dimLabel} Wise ${report.title}`}
              data={grouped.map(g => ({ name: g.key, value: Number(g.weightMt.toFixed(3)), label: `${g.weightMt.toFixed(1)} MT`, payload: g }))}
              valueFormatter={v => `${formatQuantityMT(v)} MT`}
              primaryColor="#D94B5A"
              onBarClick={item => item.payload && openTempPopup(item.payload)}
            />
          ),
          columns: [
            { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
            { key: 'key', label: dimLabel, clickable: true, onClick: openTempPopup, getValue: r => r.key },
            { key: 'tempCount', label: 'Temp Slips', type: 'count', totalMode: 'sum', getValue: r => r.tempCount },
            { key: 'promoted', label: 'Promoted to Final', type: 'count', totalMode: 'sum', getValue: r => r.promoted },
            { key: 'inTransit', label: 'Pending / In-Transit', type: 'count', totalMode: 'sum', getValue: r => r.inTransit },
            { key: 'weightMt', label: 'Weight MT', type: 'mt', totalMode: 'sum', getValue: r => r.weightMt }
          ],
          rows: grouped,
          defaultSortKey: 'weightMt',
          onRowClick: openTempPopup
        };
      }

      if (sk === 'final_arrival' || sk === 'pending_inspection') {
        const list = sk === 'pending_inspection' ? finalMrs.filter(f => !f.hasMillInspection) : finalMrs;
        const grouped = groupGenericRecords(list, groupBy).map(g => ({
          key: g.key,
          mrCount: g.records.length,
          inspectedCount: g.records.filter(r => r.hasMillInspection).length,
          pendingInspCount: g.records.filter(r => !r.hasMillInspection).length,
          receivedMt: g.records.reduce((s, r) => s + Number(r.receivedMt || 0), 0),
          records: g.records
        }));

        // Daily calendar heatmap
        const dailyCounts = (() => {
          const map = new Map<string, { count: number; records: FinalArrivalMrRef[] }>();
          list.forEach(m => {
            if (!m.date) return;
            if (!map.has(m.date)) map.set(m.date, { count: 0, records: [] });
            const b = map.get(m.date)!;
            b.count += 1;
            b.records.push(m);
          });
          return Array.from(map.entries()).map(([date, b]) => ({ date, count: b.count, payload: b.records }));
        })();

        type FRow = typeof grouped[number];
        const openFinalPopup = (r: FRow) =>
          onOpenDrillDown({ type: 'final_arrivals', title: `${r.key} — FINAL ARRIVAL MRs`, reportingPeriod: reportingPeriodLabel, records: r.records });

        return {
          kpis: [
            { label: sk === 'pending_inspection' ? 'Pending Inspection MRs' : 'Final Arrival MRs', value: formatCount(list.length), onClick: () => onOpenDrillDown({ type: 'final_arrivals', title: report.title.toUpperCase(), reportingPeriod: reportingPeriodLabel, records: list }) },
            { label: 'Total Received MT', value: `${formatQuantityMT(list.reduce((s, f) => s + Number(f.receivedMt || 0), 0))} MT` },
            { label: 'Mill Inspected MRs', value: formatCount(list.filter(f => f.hasMillInspection).length) },
            { label: 'Pending Mill Inspection', value: formatCount(list.filter(f => !f.hasMillInspection).length) }
          ],
          charts: (
            <div className="space-y-4">
              <FullDatasetVerticalColumnChart
                title={`${dimLabel} Wise ${report.title}`}
                data={grouped.map(g => ({ name: g.key, value: Number(g.receivedMt.toFixed(3)), label: `${g.receivedMt.toFixed(1)} MT`, payload: g }))}
                valueFormatter={v => `${formatQuantityMT(v)} MT`}
                primaryColor="#D94B5A"
                onBarClick={item => item.payload && openFinalPopup(item.payload)}
              />
              {dailyCounts.length > 0 && (
                <CalendarHeatmapGrid
                  title="Daily Arrival Intensity (Last 60 Active Days)"
                  dailyCounts={dailyCounts}
                  onDayClick={day =>
                    onOpenDrillDown({
                      type: 'final_arrivals',
                      title: `${day.date} — DAILY ARRIVALS`,
                      reportingPeriod: day.date,
                      records: day.payload || []
                    })
                  }
                />
              )}
            </div>
          ),
          columns: [
            { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
            { key: 'key', label: dimLabel, clickable: true, onClick: openFinalPopup, getValue: r => r.key },
            { key: 'mrCount', label: 'Final MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
            { key: 'inspectedCount', label: 'Inspected', type: 'count', totalMode: 'sum', getValue: r => r.inspectedCount },
            { key: 'pendingInspCount', label: 'Pending Insp', type: 'count', totalMode: 'sum', getValue: r => r.pendingInspCount },
            { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt }
          ],
          rows: grouped,
          defaultSortKey: 'receivedMt',
          onRowClick: openFinalPopup
        };
      }

      // procurement_pipeline or arrival_summary
      const grouped = groupTransactionsByDimension(txns, groupBy);
      const openPipePopup = (r: typeof grouped[number]) =>
        onOpenDrillDown({ type: 'transactions', title: `${r.key} — PIPELINE DETAILS`, reportingPeriod: reportingPeriodLabel, records: r.transactions });
      return {
        kpis: [
          { label: 'Total POs', value: formatCount(txns.length) },
          { label: 'Contract MT', value: `${formatQuantityMT(txns.reduce((s, t) => s + t.quantityMT, 0))} MT` },
          { label: 'Arrived MT', value: `${formatQuantityMT(txns.reduce((s, t) => s + t.arrivedWeightMT, 0))} MT` },
          { label: 'Pending MT', value: `${formatQuantityMT(txns.reduce((s, t) => s + t.pendingWeightMT, 0))} MT` }
        ],
        charts: (
          <div className="space-y-3">
            {sk === 'procurement_pipeline' && (
              <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3 flex flex-wrap gap-1.5">
                {[
                  { id: 'overview', label: 'Stage Summary' },
                  { id: 'temp', label: `Temporary Arrivals (${tempArrivals.length})` },
                  { id: 'final', label: `Final Arrivals (${finalMrs.length})` },
                  { id: 'pending_insp', label: `Pending Inspection (${finalMrs.filter(f => !f.hasMillInspection).length})` }
                ].map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setPipelineTab(t.id as any);
                      if (t.id === 'temp') {
                        onOpenDrillDown({ type: 'temp_arrivals', title: 'TEMPORARY ARRIVALS', reportingPeriod: reportingPeriodLabel, records: tempArrivals });
                      } else if (t.id === 'final') {
                        onOpenDrillDown({ type: 'final_arrivals', title: 'FINAL ARRIVAL MRs', reportingPeriod: reportingPeriodLabel, records: finalMrs });
                      } else if (t.id === 'pending_insp') {
                        onOpenDrillDown({ type: 'final_arrivals', title: 'PENDING MILL INSPECTION', reportingPeriod: reportingPeriodLabel, records: finalMrs.filter(f => !f.hasMillInspection) });
                      }
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                      pipelineTab === t.id
                        ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                        : 'bg-[#FFFCFB] text-[#404040] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:text-[#D94B5A]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}
            <GroupedVerticalColumnChart
              title={`${dimLabel} Wise Arrived vs Pending Quantity (MT)`}
              data={grouped.slice(0, 30)}
              xKey="key"
              stacked
              series={[
                { dataKey: 'arrivedMT', label: 'Received MT', color: '#16A34A' },
                { dataKey: 'pendingMT', label: 'Pending MT', color: '#D69E18' }
              ]}
              valueFormatter={v => `${formatQuantityMT(v)} MT`}
              onCategoryClick={row => openPipePopup(row as typeof grouped[number])}
            />
          </div>
        ),
        columns: [
          { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
          { key: 'key', label: dimLabel, clickable: true, onClick: openPipePopup, getValue: r => r.key },
          { key: 'poCount', label: 'POs', type: 'count', totalMode: 'sum', getValue: r => r.poCount },
          { key: 'quantityMT', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.quantityMT },
          { key: 'arrivedMT', label: 'Arrived MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrivedMT },
          { key: 'pendingMT', label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.pendingMT },
          { key: 'deliveryPct', label: 'Delivery %', type: 'percent', getValue: r => r.deliveryPct },
          { key: 'settlementPct', label: 'Settled %', type: 'percent', getValue: r => r.settlementPct }
        ],
        rows: grouped,
        defaultSortKey: 'quantityMT',
        onRowClick: openPipePopup
      };
    }

    // 14. PURCHASE / SAUDA / RATE / VALUE / AREA CONTRIBUTION / EFFECTIVE COST / COMPARISON (Default Rich Subject View)
    const isBusinessDimensions = report.id === 'business_dimensions';
    const isBusinessBrokerGroupWise = isBusinessDimensions && groupBy === 'broker';

    const grouped = groupTransactionsByDimension(txns, groupBy);
    const totalQty = txns.reduce((s, t) => s + t.quantityMT, 0);
    const totalVal = txns.reduce((s, t) => s + t.grossPurchaseValue, 0);
    const totalArr = txns.reduce((s, t) => s + t.arrivedWeightMT, 0);
    const avgRate = totalQty > 0 ? totalVal / (totalQty * 10) : 0;
    const totalPrem = txns.reduce((s, t) => s + t.premiumAmount, 0);
    const totalDed = txns.reduce((s, t) => s + t.deductionAmount, 0);
    const totalEff = txns.reduce((s, t) => s + t.effectiveCost, 0);

    // Business & Dimensions — Broker Group-Wise Consolidation (`broker_gropu`)
    if (isBusinessBrokerGroupWise) {
      const allGroupRows = calculateBrokerGroupWiseReport({
        transactions: txns,
        millInspections: millInsp,
        brokerGroupMap: dataset.brokerGroupMap
      });

      const scopedGroupRows = allGroupRows
        .filter(row => {
          if (bizGroupScope === 'MAIN_GROUP') return row.groupType !== 'UNGROUPED';
          if (bizGroupScope === 'UNGROUPED') return row.groupType === 'UNGROUPED';
          return true;
        })
        .sort(
          (a, b) =>
            Number(b.valueContributionPct || 0) - Number(a.valueContributionPct || 0) ||
            Number(b.purchaseValue || 0) - Number(a.purchaseValue || 0)
        );

      const openGroupPopup = (row: MillInspectionRankingRow) => {
        onOpenDrillDown({
          type: 'broker_performance',
          title: `${row.key} — BROKER GROUP DETAILS`,
          reportingPeriod: reportingPeriodLabel,
          rankingRow: row,
          initialTab: 'associated'
        });
      };

      const openSubBrokerTransactions = (groupName: string, sub: BrokerGroupSubBrokerRow) => {
        onOpenDrillDown({
          type: 'transactions',
          title: `${sub.subBrokerName} (${groupName}) — PURCHASE ORDERS`,
          reportingPeriod: reportingPeriodLabel,
          records: sub.transactions || []
        });
      };

      const toggleExpandBizRow = (key: string) => {
        setExpandedBizRows(prev => {
          const next = new Set(prev);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
      };

      const expandableKeys = scopedGroupRows
        .filter(r => (r.subBrokers?.length || 0) > 0)
        .map(r => r.key);
      const allExpanded =
        expandableKeys.length > 0 && expandableKeys.every(k => expandedBizRows.has(k));

      const toggleExpandAllBiz = () => {
        if (allExpanded) setExpandedBizRows(new Set());
        else setExpandedBizRows(new Set(expandableKeys));
      };

      const renderSubBrokerTable = (groupRow: MillInspectionRankingRow) => {
        const subs = groupRow.subBrokers || [];
        const mappedSubs = groupRow.mappedSubBrokers || [];
        return (
          <div className="px-6 py-3 bg-[#FFF8F6] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-semibold text-[#171717]">
                {groupRow.groupType === 'UNGROUPED'
                  ? `Supplier Breakdown for ${groupRow.key} (${formatCount(subs.length)})`
                  : `Sub-Broker Breakdown for ${groupRow.key} (${formatCount(subs.length)} active)`}
              </div>
              {mappedSubs.length > 0 && (
                <div className="text-[11px] text-[#64748B]">
                  broker_gropu mapping:{' '}
                  <span className="font-medium text-[#262626]">{mappedSubs.join(' · ')}</span>
                </div>
              )}
            </div>

            <div className="overflow-x-auto border border-[#E5E7EB] rounded-lg bg-[#FFFFFF]">
              <table className="w-full border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#FFF2CC] text-[#111111] border-b border-[#E5E7EB]">
                    <th className="px-3 py-2 text-left font-bold">
                      {groupRow.groupType === 'UNGROUPED' ? 'Supplier Name' : 'Sub-Broker / Broker Name'}
                    </th>
                    <th className="px-3 py-2 text-right font-bold">PO Count</th>
                    <th className="px-3 py-2 text-right font-bold">Purchase MT</th>
                    <th className="px-3 py-2 text-right font-bold">Received MT</th>
                    <th className="px-3 py-2 text-right font-bold">Pending MT</th>
                    <th className="px-3 py-2 text-right font-bold">Purchase Value</th>
                    <th className="px-3 py-2 text-right font-bold">Deduction</th>
                    <th className="px-3 py-2 text-right font-bold">Group Share %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {subs.map(sub => (
                    <tr
                      key={sub.subBrokerName}
                      onClick={() => openSubBrokerTransactions(groupRow.key, sub)}
                      className="hover:bg-[#FFFBEB] cursor-pointer transition-colors"
                    >
                      <td className="px-3 py-1.5 text-left font-semibold text-[#D94B5A] hover:underline">
                        {sub.subBrokerName}
                        {sub.isMainSelf && (
                          <span className="ml-1.5 text-[11px] font-normal text-[#64748B]">
                            (Main Broker Self)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-right">{formatCount(sub.poCount)}</td>
                      <td className="px-3 py-1.5 text-right">{formatQuantityMT(sub.purchaseQtyMt)}</td>
                      <td className="px-3 py-1.5 text-right">
                        {formatQuantityMT(Number(sub.arrivedMt ?? sub.receivedMt ?? 0))}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        {formatQuantityMT(Number(sub.pendingMt ?? 0))}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        {formatCurrencyINR(sub.purchaseValue, financialUnit)}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        {formatCurrencyINR(Number(sub.poDeductionAmt ?? sub.totalDeductionAmt ?? 0), financialUnit)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-medium">
                        {formatPercent(sub.groupValueSharePct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      };

      const groupColumns: EnterpriseTableColumn<MillInspectionRankingRow>[] = [
        { key: 'sl', label: '#', align: 'center', totalMode: 'none', getValue: (_, i) => i + 1 },
        {
          key: 'key',
          label: 'Master Broker (Group)',
          clickable: true,
          onClick: openGroupPopup,
          getValue: r => r.key,
          renderCell: r => (
            <div className="min-w-[180px]">
              <div className={r.groupType === 'UNGROUPED' ? 'font-semibold text-[#92400E]' : 'font-semibold text-[#D94B5A]'}>
                {r.key}
              </div>
              <div className="text-[11px] font-normal text-[#64748B] tabular-nums">
                {r.groupType === 'UNGROUPED'
                  ? r.ungroupedSource === 'DIRECT_SUPPLIER'
                    ? 'Direct · Supplier Wise'
                    : `Ungrouped Broker · ${formatCount(r.subBrokerCount || 1)} supplier(s)`
                  : `${formatCount(r.subBrokerCount || 0)} sub-broker(s)`}
              </div>
            </div>
          )
        },
        { key: 'subBrokerCount', label: 'Sub-Brokers', type: 'count', totalMode: 'sum', getValue: r => r.subBrokerCount || 0 },
        { key: 'poCount', label: 'PO Count', type: 'count', totalMode: 'sum', getValue: r => r.poCount },
        { key: 'purchaseQtyMt', label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: r => Number(r.purchaseQtyMt || 0) },
        { key: 'arrivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => Number(r.arrivedMt ?? r.totalMt ?? 0) },
        { key: 'pendingMt', label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => Number(r.pendingMt || 0) },
        { key: 'purchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => Number(r.purchaseValue || 0) },
        { key: 'poDeductionAmt', label: 'Deduction', type: 'currency', totalMode: 'sum', getValue: r => Number(r.poDeductionAmt || 0) },
        {
          key: 'valueContributionPct',
          label: 'Value Share %',
          type: 'percent',
          grandTotalValue: scopedGroupRows.reduce((s, r) => s + Number(r.valueContributionPct || 0), 0),
          getValue: r => Number(r.valueContributionPct || 0)
        }
      ];

      const groupExportCols: ReportExportColumn<MillInspectionRankingRow>[] = [
        { key: 'sl', label: '#', align: 'center', totalMode: 'none', getValue: (_, i) => i + 1 },
        { key: 'key', label: 'Master Broker (Group)', getValue: r => r.key },
        { key: 'subBrokerCount', label: 'Sub-Brokers', type: 'count', totalMode: 'sum', getValue: r => r.subBrokerCount || 0 },
        { key: 'poCount', label: 'PO Count', type: 'count', totalMode: 'sum', getValue: r => r.poCount },
        { key: 'purchaseQtyMt', label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: r => Number(r.purchaseQtyMt || 0) },
        { key: 'arrivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => Number(r.arrivedMt ?? r.totalMt ?? 0) },
        { key: 'pendingMt', label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => Number(r.pendingMt || 0) },
        { key: 'purchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => Number(r.purchaseValue || 0) },
        { key: 'poDeductionAmt', label: 'Deduction', type: 'currency', totalMode: 'sum', getValue: r => Number(r.poDeductionAmt || 0) },
        {
          key: 'valueContributionPct',
          label: 'Value Share %',
          type: 'percent',
          grandTotalValue: scopedGroupRows.reduce((s, r) => s + Number(r.valueContributionPct || 0), 0),
          getValue: r => Number(r.valueContributionPct || 0)
        }
      ];

      return {
        kpis: [
          {
            label: 'Total Purchase Orders',
            value: formatCount(txns.length),
            onClick: () =>
              onOpenDrillDown({
                type: 'transactions',
                title: `${report.title.toUpperCase()} — ORDERS`,
                reportingPeriod: reportingPeriodLabel,
                records: txns
              })
          },
          { label: 'Purchase Quantity MT', value: `${formatQuantityMT(totalQty)} MT` },
          { label: 'Received Quantity MT', value: `${formatQuantityMT(totalArr)} MT` }
        ],
        charts: (
          <div className="space-y-3">
            <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3 flex flex-wrap items-center gap-1.5">
              {[
                { id: 'value', label: 'Purchase Value' },
                { id: 'qty', label: 'Purchase Quantity (MT)' }
              ].map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPurchaseMetric(m.id as any)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                    purchaseMetric === m.id
                      ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                      : 'bg-[#FFFCFB] text-[#404040] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:text-[#D94B5A]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <FullDatasetVerticalColumnChart
              title={`Master Broker (Group) Wise ${report.title}`}
              data={scopedGroupRows.map(g => {
                const val = purchaseMetric === 'qty' ? Number(g.purchaseQtyMt || 0) : Number(g.purchaseValue || 0);
                return {
                  name: g.key,
                  value: Number(val.toFixed(2)),
                  label:
                    purchaseMetric === 'qty'
                      ? `${val.toFixed(1)} MT`
                      : formatCurrencyINR(val, financialUnit),
                  color: g.groupType === 'UNGROUPED' ? '#D69E18' : '#D94B5A',
                  payload: g,
                  meta: {
                    'Sub-Brokers': formatCount(g.subBrokerCount || 0),
                    'Purchase MT': `${formatQuantityMT(Number(g.purchaseQtyMt || 0))} MT`,
                    'Purchase Value': formatCurrencyINR(Number(g.purchaseValue || 0), financialUnit),
                    'Share %': formatPercent(Number(g.valueContributionPct || 0))
                  }
                };
              })}
              valueFormatter={v =>
                purchaseMetric === 'qty' ? `${formatQuantityMT(v)} MT` : formatCurrencyINR(v, financialUnit)
              }
              primaryColor="#D94B5A"
              onBarClick={item => item.payload && openGroupPopup(item.payload)}
            />
          </div>
        ),
        columns: groupColumns,
        exportCols: groupExportCols,
        rows: scopedGroupRows,
        getRowKey: r => r.key,
        onRowClick: openGroupPopup,
        isRowExpandable: r => (r.subBrokers?.length || 0) > 0,
        renderExpandedRow: renderSubBrokerTable,
        expandedRowKeys: expandedBizRows,
        onToggleExpandRow: toggleExpandBizRow,
        toolbarExtra: (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center bg-[#FFFCFB] border border-[#E5E7EB] rounded-lg p-0.5">
              {(
                [
                  { id: 'ALL', label: 'All (Groups + Ungrouped)' },
                  { id: 'MAIN_GROUP', label: 'Mapped Groups Only' },
                  { id: 'UNGROUPED', label: 'Ungrouped Only' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setBizGroupScope(opt.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    bizGroupScope === opt.id
                      ? 'bg-[#D94B5A] text-white'
                      : 'text-[#404040] hover:bg-[#FFF2CC]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {expandableKeys.length > 0 && (
              <button
                type="button"
                onClick={toggleExpandAllBiz}
                className="px-2.5 py-1.5 text-xs font-semibold border border-[#E5E7EB] rounded-lg bg-[#FFFFFF] text-[#171717] hover:bg-[#FFF2CC] hover:border-[#F5B942] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {allExpanded ? (
                  <>
                    <ChevronsDownUp className="w-3.5 h-3.5" />
                    <span>Collapse All</span>
                  </>
                ) : (
                  <>
                    <ChevronsUpDown className="w-3.5 h-3.5" />
                    <span>Expand All Sub-Brokers</span>
                  </>
                )}
              </button>
            )}
          </div>
        )
      };
    }

    type DimRow = typeof grouped[number];
    const roundedGradeShareMap = new Map<string, number>();
    if (groupBy === 'grade') {
      roundGradeItemsToTen(grouped, g => g.purchaseValue).forEach(entry => {
        roundedGradeShareMap.set(entry.item.key, entry.roundedPct);
      });
    }
    const getSharePct = (g: DimRow) =>
      groupBy === 'grade' ? (roundedGradeShareMap.get(g.key) ?? 0) : g.businessSharePct;

    const openDimPopup = (r: DimRow) =>
      onOpenDrillDown({
        type: 'transactions',
        title: `${r.key} — ${report.title.toUpperCase()}`,
        reportingPeriod: reportingPeriodLabel,
        records: r.transactions
      });

    // Scatter plot data for broker_comparison
    const brokerRankMap = new Map(calculateMillInspectionRankings(millInsp, 'broker').map(r => [norm(r.key), r]));

    const chartsNode =
      sk === 'area_contribution' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <AreaTreemapChart
            title="Area Wise Purchase Value Share"
            items={grouped.map(g => ({ name: g.key, value: g.purchaseValue, payload: g }))}
            valueFormatter={v => formatCurrencyINR(v, financialUnit)}
            onItemClick={item => item.payload && openDimPopup(item.payload)}
          />
          <FullDatasetVerticalColumnChart
            title="Area Wise Purchase Quantity (MT)"
            data={grouped.map(g => ({ name: g.key, value: Number(g.quantityMT.toFixed(3)), label: `${g.quantityMT.toFixed(1)} MT`, payload: g }))}
            valueFormatter={v => `${formatQuantityMT(v)} MT`}
            primaryColor="#D94B5A"
            onBarClick={item => item.payload && openDimPopup(item.payload)}
          />
        </div>
      ) : sk === 'effective_cost' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <VerticalWaterfallChart
            title="Effective Purchase Cost Bridge"
            steps={[
              { name: 'Gross Purchase', value: totalVal, isTotal: true, color: '#D94B5A' },
              { name: 'Premium (+)', value: totalPrem, color: '#D69E18' },
              { name: 'Deductions (-)', value: -totalDed, color: '#DC2626' },
              { name: 'Effective Cost', value: Math.max(0, totalVal + totalPrem - totalDed), isTotal: true, color: '#171717' }
            ]}
            valueFormatter={v => formatCurrencyINR(v, financialUnit)}
          />
          <FullDatasetVerticalColumnChart
            title={`${dimLabel} Wise Effective Purchase Cost`}
            data={grouped.map(g => ({ name: g.key, value: g.effectiveCost, payload: g }))}
            valueFormatter={v => formatCurrencyINR(v, financialUnit)}
            primaryColor="#D94B5A"
            onBarClick={item => item.payload && openDimPopup(item.payload)}
          />
        </div>
      ) : sk === 'broker_comparison' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <QualityScatterMatrix
            title="Broker Rate vs Quality Performance Matrix"
            xLabel="Avg Purchase Rate (₹/Qtl)"
            yLabel="Quality Score (0–100)"
            points={grouped
              .filter(g => g.avgPurchaseRate > 0)
              .map(g => {
                const rk = brokerRankMap.get(norm(g.key));
                return {
                  name: g.key,
                  x: Number(g.avgPurchaseRate.toFixed(2)),
                  y: rk ? rk.performanceScore : 75,
                  z: Math.max(10, g.quantityMT),
                  color: rk?.tier === 'Excellent' ? '#16A34A' : rk?.tier === 'Poor' ? '#DC2626' : '#D94B5A',
                  payload: g
                };
              })}
            onPointClick={pt => pt.payload && openDimPopup(pt.payload)}
          />
          <FullDatasetVerticalColumnChart
            title="Master Broker Wise Purchase Value"
            data={grouped.map(g => ({ name: g.key, value: g.purchaseValue, payload: g }))}
            valueFormatter={v => formatCurrencyINR(v, financialUnit)}
            primaryColor="#D94B5A"
            onBarClick={item => item.payload && openDimPopup(item.payload)}
          />
        </div>
      ) : (
        <div className="space-y-3">
          <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3 flex flex-wrap items-center gap-1.5">
            {[
              { id: 'value', label: 'Purchase Value' },
              { id: 'qty', label: 'Purchase Quantity (MT)' },
              ...(isBusinessDimensions ? [] : [{ id: 'rate', label: 'Weighted Avg Rate' }])
            ].map(m => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPurchaseMetric(m.id as any)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                  purchaseMetric === m.id
                    ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                    : 'bg-[#FFFCFB] text-[#404040] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:text-[#D94B5A]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <FullDatasetVerticalColumnChart
            title={`${dimLabel} Wise ${report.title}`}
            data={grouped.map(g => {
              const effectiveMetric = isBusinessDimensions && purchaseMetric === 'rate' ? 'value' : purchaseMetric;
              const val =
                sk === 'purchase_rate' || effectiveMetric === 'rate'
                  ? g.avgPurchaseRate
                  : sk === 'purchase_qty' || effectiveMetric === 'qty'
                    ? g.quantityMT
                    : g.purchaseValue;
              return {
                name: g.key,
                value: Number(val.toFixed(2)),
                label:
                  sk === 'purchase_rate' || effectiveMetric === 'rate'
                    ? formatRateINR(val)
                    : sk === 'purchase_qty' || effectiveMetric === 'qty'
                      ? `${val.toFixed(1)} MT`
                      : formatCurrencyINR(val, financialUnit),
                payload: g,
                meta: {
                  'Purchase MT': `${formatQuantityMT(g.quantityMT)} MT`,
                  'Purchase Value': formatCurrencyINR(g.purchaseValue, financialUnit),
                  'Share %': groupBy === 'grade' ? `${getSharePct(g)}%` : formatPercent(g.businessSharePct)
                }
              };
            })}
            valueFormatter={v => {
              const effectiveMetric = isBusinessDimensions && purchaseMetric === 'rate' ? 'value' : purchaseMetric;
              return sk === 'purchase_rate' || effectiveMetric === 'rate'
                ? formatRateINR(v)
                : sk === 'purchase_qty' || effectiveMetric === 'qty'
                  ? `${formatQuantityMT(v)} MT`
                  : formatCurrencyINR(v, financialUnit);
            }}
            primaryColor="#D94B5A"
            onBarClick={item => item.payload && openDimPopup(item.payload)}
          />
        </div>
      );

    return {
      kpis: isBusinessDimensions
        ? [
            { label: 'Total Purchase Orders', value: formatCount(txns.length), onClick: () => onOpenDrillDown({ type: 'transactions', title: `${report.title.toUpperCase()} — ORDERS`, reportingPeriod: reportingPeriodLabel, records: txns }) },
            { label: 'Purchase Quantity MT', value: `${formatQuantityMT(totalQty)} MT` },
            { label: 'Received Quantity MT', value: `${formatQuantityMT(totalArr)} MT` }
          ]
        : [
            { label: 'Total Purchase Orders', value: formatCount(txns.length), onClick: () => onOpenDrillDown({ type: 'transactions', title: `${report.title.toUpperCase()} — ORDERS`, reportingPeriod: reportingPeriodLabel, records: txns }) },
            { label: 'Purchase Quantity MT', value: `${formatQuantityMT(totalQty)} MT` },
            { label: 'Received Quantity MT', value: `${formatQuantityMT(totalArr)} MT` },
            { label: 'Weighted Avg Rate', value: formatRateINR(avgRate) },
            { label: 'Gross Purchase Value', value: formatCurrencyINR(totalVal, financialUnit) },
            { label: 'Effective Cost', value: formatCurrencyINR(totalEff, financialUnit) }
          ],
      charts: chartsNode,
      columns: isBusinessDimensions
        ? [
            { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
            { key: 'key', label: dimLabel, clickable: true, onClick: openDimPopup, getValue: r => r.key },
            { key: 'poCount', label: 'PO Count', type: 'count', totalMode: 'sum', getValue: r => r.poCount },
            { key: 'quantityMT', label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: r => r.quantityMT },
            { key: 'arrivedMT', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrivedMT },
            { key: 'pendingMT', label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.pendingMT },
            { key: 'purchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.purchaseValue },
            { key: 'deductionAmount', label: 'Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.deductionAmount },
            groupBy === 'grade'
              ? { key: 'businessSharePct', label: 'Value Share %', type: 'text', align: 'right', sortValue: r => getSharePct(r), grandTotalValue: totalVal > 0 ? '100%' : '0%', getValue: r => `${getSharePct(r)}%` }
              : { key: 'businessSharePct', label: 'Value Share %', type: 'percent', grandTotalValue: totalVal > 0 ? 100 : 0, getValue: r => r.businessSharePct }
          ]
        : [
            { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
            { key: 'key', label: dimLabel, clickable: true, onClick: openDimPopup, getValue: r => r.key },
            { key: 'poCount', label: 'PO Count', type: 'count', totalMode: 'sum', getValue: r => r.poCount },
            { key: 'quantityMT', label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: r => r.quantityMT },
            { key: 'arrivedMT', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrivedMT },
            { key: 'pendingMT', label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.pendingMT },
            { key: 'avgPurchaseRate', label: 'Avg Rate', type: 'rate', grandTotalValue: avgRate, getValue: r => r.avgPurchaseRate },
            { key: 'purchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.purchaseValue },
            { key: 'premiumAmount', label: 'Premium', type: 'currency', totalMode: 'sum', getValue: r => r.premiumAmount },
            { key: 'deductionAmount', label: 'Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.deductionAmount },
            { key: 'effectiveCost', label: 'Effective Cost', type: 'currency', totalMode: 'sum', getValue: r => r.effectiveCost },
            groupBy === 'grade'
              ? { key: 'businessSharePct', label: 'Value Share %', type: 'text', align: 'right', sortValue: r => getSharePct(r), grandTotalValue: totalVal > 0 ? '100%' : '0%', getValue: r => `${getSharePct(r)}%` }
              : { key: 'businessSharePct', label: 'Value Share %', type: 'percent', grandTotalValue: totalVal > 0 ? 100 : 0, getValue: r => r.businessSharePct }
          ],
      rows: grouped,
      defaultSortKey: sk === 'purchase_qty' ? 'quantityMT' : sk === 'purchase_rate' ? 'avgPurchaseRate' : 'purchaseValue',
      onRowClick: openDimPopup
    };
  }, [
    sk,
    report.id,
    report.title,
    groupBy,
    dimLabel,
    txns,
    payOps,
    millInsp,
    finalMrs,
    tempArrivals,
    shortExcess,
    advanceMrs,
    apmcDetails,
    deliveryClaims,
    settlements,
    dataset.brokerGroupMap,
    financialUnit,
    reportingPeriodLabel,
    ratingFilter,
    outstandingFilter,
    todayIso,
    moistureMetric,
    gdMetric,
    purchaseMetric,
    pipelineTab,
    bizGroupScope,
    expandedBizRows,
    onOpenDrillDown
  ]);

  useEffect(() => {
    onExportReady({
      filenameBase: `${report.id}_${groupBy}`,
      reportName: `${report.title} (${dimLabel} Wise)`,
      columns: model.exportCols || model.columns,
      rows: model.rows
    });
  }, [report.id, report.title, groupBy, dimLabel, model.exportCols, model.columns, model.rows, onExportReady]);

  const kpiGridCols =
    model.kpis.length <= 1
      ? 'grid-cols-1 sm:grid-cols-1 max-w-xs'
      : model.kpis.length === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : model.kpis.length === 3
          ? 'grid-cols-1 sm:grid-cols-3'
          : model.kpis.length === 4
            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
            : model.kpis.length === 5
              ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6';

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className={`grid ${kpiGridCols} gap-3`}>
        {model.kpis.map(k => (
          <button
            key={k.label}
            type="button"
            disabled={!k.onClick}
            onClick={k.onClick}
            className={`bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5 text-left transition-colors ${
              k.onClick ? 'hover:border-[#D94B5A] cursor-pointer' : 'cursor-default'
            }`}
          >
            <div className="text-xs font-medium text-[#64748B] truncate">{k.label}</div>
            <div className="text-xl font-bold text-[#171717] tabular-nums mt-1 truncate">{k.value}</div>
            {k.sub && <div className="text-[11px] text-[#64748B] truncate mt-0.5">{k.sub}</div>}
          </button>
        ))}
      </div>

      {/* Visuals */}
      {model.charts}

      {/* Reconciled Summary Table */}
      <EnterpriseDataTable
        title={`${report.title} — ${dimLabel} Summary`}
        columns={model.columns}
        exportColumns={model.exportCols}
        rows={model.rows}
        financialUnit={financialUnit}
        exportFileName={`${report.id}_${groupBy}`}
        exportMeta={{ reportName: `${report.title} (${dimLabel} Wise)`, reportingPeriod: reportingPeriodLabel }}
        defaultSortKey={model.defaultSortKey}
        highlightTopRows={model.highlightTopRows}
        getRowKey={model.getRowKey}
        onRowClick={model.onRowClick}
        isRowExpandable={model.isRowExpandable}
        renderExpandedRow={model.renderExpandedRow}
        expandedRowKeys={model.expandedRowKeys}
        onToggleExpandRow={model.onToggleExpandRow}
        toolbarExtra={model.toolbarExtra}
      />
    </div>
  );
};
