import React, { useEffect, useMemo, useState } from 'react';
import {
  AdvanceEligibleMrRecord,
  ApmcDetailRecord,
  DeliveryClaimRecord,
  FinancialUnit,
  MillInspectionQualityRecord,
  ReportExportColumn,
  ReportTransactionLine,
  ShortExcessSummaryItem,
  SystemReportDataset,
  formatCount,
  formatCurrencyINR,
  formatPercent,
  formatQuantityMT,
  formatRateINR
} from '../../services/systemReportEngine';
import {
  FullDatasetVerticalColumnChart,
  GroupedVerticalColumnChart,
  HistogramBinItem,
  VerticalHistogramChart
} from './EnterpriseCharts';
import { EnterpriseDataTable, EnterpriseTableColumn } from './EnterpriseDataTable';
import { DrillDownNode } from './EnterpriseDrillDownModal';
import { ActiveReportExportPayload } from './ExecutiveOverviewView';
import { ReportDefinition } from './reportCatalog';

interface OperationalReportsViewProps {
  report: ReportDefinition;
  dataset: SystemReportDataset;
  financialUnit: FinancialUnit;
  reportingPeriodLabel: string;
  onOpenDrillDown: (node: DrillDownNode) => void;
  onExportReady: (payload: ActiveReportExportPayload) => void;
}

const norm = (s?: string): string => String(s || '').trim().toUpperCase();

export const OperationalReportsView: React.FC<OperationalReportsViewProps> = ({
  report,
  dataset,
  financialUnit,
  reportingPeriodLabel,
  onOpenDrillDown,
  onExportReady
}) => {
  const id = report.id;
  const txns = dataset.filtered;
  const advanceMrs = dataset.filteredAdvanceEligibleMrs || [];
  const apmcDetails = dataset.filteredApmcDetails || [];
  const deliveryClaims = dataset.filteredDeliveryClaims || [];
  const shortExcess = dataset.filteredShortExcessItems || [];
  const millInsp = dataset.filteredMillInspections || [];

  const [viewMode, setViewMode] = useState<'register' | 'broker_summary'>('register');
  const [outstandingFilter, setOutstandingFilter] = useState<'all' | 'not_received' | 'partial' | 'overdue' | 'due_today' | 'upcoming'>('all');
  const [advanceFilter, setAdvanceFilter] = useState<'all' | 'pending' | 'partial' | 'paid'>('all');
  const [apmcFilter, setApmcFilter] = useState<'all' | 'pending' | 'matched'>('all');
  const [claimFilter, setClaimFilter] = useState<'all' | 'delayed' | 'ontime'>('all');
  const [seFilter, setSeFilter] = useState<'all' | 'short' | 'excess' | 'rate' | 'locked' | 'open'>('all');
  const [gdFilter, setGdFilter] = useState<'affected' | 'all'>('affected');

  useEffect(() => {
    setViewMode('register');
  }, [id]);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const pushPo = (poNo: string) => {
    const clean = String(poNo || '').trim();
    if (!clean || clean === '-' || clean === 'Pending P.O.') return;
    onOpenDrillDown({ type: 'po_detail', title: `PO ${clean} — COMPLETE TRACEABILITY`, poNo: clean, reportingPeriod: reportingPeriodLabel });
  };

  const pushMr = (mrNo: string, poNo?: string) => {
    const clean = String(mrNo || '').trim();
    if (!clean || clean === '-') return;
    onOpenDrillDown({ type: 'mr_lifecycle', title: `MR ${clean} — LIFECYCLE DETAILS`, mrNo: clean, poNo, reportingPeriod: reportingPeriodLabel });
  };

  const model = useMemo((): {
    kpis: Array<{ label: string; value: string; sub?: string; tone?: string; onClick?: () => void }>;
    filterPills: React.ReactNode;
    charts: React.ReactNode;
    registerTitle: string;
    columns: EnterpriseTableColumn<any>[];
    rows: any[];
    summaryColumns: EnterpriseTableColumn<any>[];
    summaryRows: any[];
    defaultSortKey?: string;
    onRowClick?: (row: any) => void;
    onSummaryRowClick?: (row: any) => void;
  } => {
    // 1. OUTSTANDING P.O LIST
    if (id === 'outstanding_po') {
      const openPos = txns.filter(t => t.pendingWeightMT > 0.01);
      const filteredOpen = openPos.filter(t => {
        if (outstandingFilter === 'not_received') return t.arrivedWeightMT <= 0.01;
        if (outstandingFilter === 'partial') return t.arrivedWeightMT > 0.01;
        if (outstandingFilter === 'overdue') return t.isDelayed;
        if (outstandingFilter === 'due_today') return t.deliveryDueDate === todayIso;
        if (outstandingFilter === 'upcoming') return Boolean(t.deliveryDueDate && t.deliveryDueDate > todayIso);
        return true;
      });

      const getPendingVal = (t: ReportTransactionLine) =>
        t.quantityMT > 0 ? t.grossPurchaseValue * (t.pendingWeightMT / t.quantityMT) : 0;

      const overduePos = openPos.filter(t => t.isDelayed);
      const totalContractMt = filteredOpen.reduce((s, t) => s + t.quantityMT, 0);
      const totalRecMt = filteredOpen.reduce((s, t) => s + t.arrivedWeightMT, 0);
      const totalPendMt = filteredOpen.reduce((s, t) => s + t.pendingWeightMT, 0);
      const totalPendVal = filteredOpen.reduce((s, t) => s + getPendingVal(t), 0);

      // Broker Summary
      const byBroker = new Map<string, { broker: string; poCount: number; contractMt: number; recMt: number; pendingMt: number; pendingVal: number; overdueCount: number; records: ReportTransactionLine[] }>();
      filteredOpen.forEach(t => {
        const b = t.broker || 'Direct';
        if (!byBroker.has(norm(b))) {
          byBroker.set(norm(b), { broker: b, poCount: 0, contractMt: 0, recMt: 0, pendingMt: 0, pendingVal: 0, overdueCount: 0, records: [] });
        }
        const entry = byBroker.get(norm(b))!;
        entry.poCount += 1;
        entry.contractMt += t.quantityMT;
        entry.recMt += t.arrivedWeightMT;
        entry.pendingMt += t.pendingWeightMT;
        entry.pendingVal += getPendingVal(t);
        if (t.isDelayed) entry.overdueCount += 1;
        entry.records.push(t);
      });
      const brokerSummary = Array.from(byBroker.values()).sort((a, b) => b.pendingMt - a.pendingMt);

      const bins: HistogramBinItem[] = [
        { binRange: '0–15 Days', count: 0, pct: 0, color: '#16A34A' },
        { binRange: '16–30 Days', count: 0, pct: 0, color: '#D69E18' },
        { binRange: '31–60 Days', count: 0, pct: 0, color: '#F06D6C' },
        { binRange: '60+ Days', count: 0, pct: 0, color: '#D94B5A' }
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

      const columns: EnterpriseTableColumn<ReportTransactionLine>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'date', label: 'PO Date', type: 'date', getValue: r => r.date },
        { key: 'deliveryDueDate', label: 'Due Date', type: 'date', getValue: r => r.deliveryDueDate || '-' },
        { key: 'saudaNo', label: 'Sauda No', getValue: r => r.saudaNo },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'area', label: 'Area', getValue: r => r.area },
        { key: 'grade', label: 'Grade', getValue: r => r.grade },
        { key: 'quantityMT', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.quantityMT },
        { key: 'arrivedWeightMT', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrivedWeightMT },
        { key: 'pendingWeightMT', label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.pendingWeightMT },
        { key: 'purchaseRate', label: 'Rate', type: 'rate', getValue: r => r.purchaseRate },
        { key: 'pendingVal', label: 'Pending Value', type: 'currency', totalMode: 'sum', getValue: r => getPendingVal(r) },
        {
          key: 'status',
          label: 'Status',
          align: 'center',
          getValue: r => (r.isDelayed ? 'OVERDUE' : r.arrivedWeightMT > 0.01 ? 'PARTIAL' : 'OPEN'),
          renderCell: r => {
            const lbl = r.isDelayed ? 'OVERDUE' : r.arrivedWeightMT > 0.01 ? 'PARTIAL' : 'OPEN';
            const cls = r.isDelayed
              ? 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]'
              : r.arrivedWeightMT > 0.01
                ? 'bg-[#FFF2CC] text-[#92400E] border-[#F5B942]'
                : 'bg-[#FDE7E6] text-[#D94B5A] border-[#FBCFCB]';
            return <span className={`px-2 py-0.5 rounded border text-[11px] font-bold ${cls}`}>{lbl}</span>;
          }
        }
      ];

      const summaryColumns: EnterpriseTableColumn<typeof brokerSummary[number]>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'broker', label: 'Master Broker', clickable: true, getValue: r => r.broker },
        { key: 'poCount', label: 'Open POs', type: 'count', totalMode: 'sum', getValue: r => r.poCount },
        { key: 'contractMt', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.contractMt },
        { key: 'recMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.recMt },
        { key: 'pendingMt', label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.pendingMt },
        { key: 'pendingVal', label: 'Pending Value', type: 'currency', totalMode: 'sum', getValue: r => r.pendingVal },
        { key: 'overdueCount', label: 'Overdue POs', type: 'count', totalMode: 'sum', getValue: r => r.overdueCount }
      ];

      return {
        kpis: [
          { label: 'Total Open POs', value: formatCount(filteredOpen.length), onClick: () => onOpenDrillDown({ type: 'transactions', title: 'OUTSTANDING PO REGISTER', reportingPeriod: reportingPeriodLabel, records: filteredOpen }) },
          { label: 'Contracted MT', value: `${formatQuantityMT(totalContractMt)} MT` },
          { label: 'Received MT', value: `${formatQuantityMT(totalRecMt)} MT` },
          { label: 'Pending Balance MT', value: `${formatQuantityMT(totalPendMt)} MT`, tone: 'text-[#D94B5A]' },
          { label: 'Pending Exposure Value', value: formatCurrencyINR(totalPendVal, financialUnit) },
          { label: 'Overdue POs', value: formatCount(overduePos.length), tone: 'text-[#DC2626]', onClick: () => onOpenDrillDown({ type: 'transactions', title: 'OVERDUE PURCHASE ORDERS', reportingPeriod: reportingPeriodLabel, records: overduePos }) }
        ],
        filterPills: (
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `All Open (${openPos.length})` },
              { id: 'not_received', label: 'Not Received' },
              { id: 'partial', label: 'Partially Received' },
              { id: 'overdue', label: `Overdue (${overduePos.length})` },
              { id: 'due_today', label: 'Due Today' },
              { id: 'upcoming', label: 'Upcoming' }
            ].map(btn => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setOutstandingFilter(btn.id as any)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                  outstandingFilter === btn.id
                    ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                    : 'bg-[#FFFFFF] text-[#262626] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB]'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        ),
        charts: (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <FullDatasetVerticalColumnChart
                title="Master Broker Wise Pending Quantity (MT)"
                data={brokerSummary.map(b => ({ name: b.broker, value: Number(b.pendingMt.toFixed(3)), label: `${b.pendingMt.toFixed(1)} MT`, payload: b }))}
                valueFormatter={v => `${formatQuantityMT(v)} MT`}
                primaryColor="#D94B5A"
                onBarClick={item => item.payload && onOpenDrillDown({ type: 'transactions', title: `${item.name} — OUTSTANDING POs`, reportingPeriod: reportingPeriodLabel, records: item.payload.records })}
              />
            </div>
            <VerticalHistogramChart title="Outstanding PO Ageing Distribution" bins={bins} />
          </div>
        ),
        registerTitle: `Outstanding P.O List (${formatCount(filteredOpen.length)})`,
        columns,
        rows: filteredOpen,
        summaryColumns,
        summaryRows: brokerSummary,
        defaultSortKey: 'pendingWeightMT',
        onRowClick: r => pushPo(r.poNo),
        onSummaryRowClick: r => onOpenDrillDown({ type: 'transactions', title: `${r.broker} — OUTSTANDING POs`, reportingPeriod: reportingPeriodLabel, records: r.records })
      };
    }

    // 2. MR ELIGIBLE FOR ADVANCE
    if (id === 'mr_advance_eligible') {
      const filteredAdv = advanceMrs.filter(a => {
        if (advanceFilter === 'pending') return a.pendingAdvanceAmt > 1 && a.paidAdvanceAmt <= 1;
        if (advanceFilter === 'partial') return a.pendingAdvanceAmt > 1 && a.paidAdvanceAmt > 1;
        if (advanceFilter === 'paid') return a.pendingAdvanceAmt <= 1;
        return true;
      });

      const byBroker = new Map<string, { broker: string; mrCount: number; arrWtMt: number; materialVal: number; eligibleAmt: number; paidAmt: number; pendingAmt: number; records: AdvanceEligibleMrRecord[] }>();
      filteredAdv.forEach(r => {
        const b = r.broker || 'Direct';
        if (!byBroker.has(norm(b))) {
          byBroker.set(norm(b), { broker: b, mrCount: 0, arrWtMt: 0, materialVal: 0, eligibleAmt: 0, paidAmt: 0, pendingAmt: 0, records: [] });
        }
        const entry = byBroker.get(norm(b))!;
        entry.mrCount += 1;
        entry.arrWtMt += r.arrWtMt;
        entry.materialVal += r.materialValue;
        entry.eligibleAmt += r.eligibleAdvanceAmt;
        entry.paidAmt += r.paidAdvanceAmt;
        entry.pendingAmt += r.pendingAdvanceAmt;
        entry.records.push(r);
      });
      const brokerSummary = Array.from(byBroker.values()).sort((a, b) => b.pendingAmt - a.pendingAmt);

      const columns: EnterpriseTableColumn<AdvanceEligibleMrRecord>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'date', label: 'MR Date', type: 'date', getValue: r => r.date },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'saudaNo', label: 'Sauda No', getValue: r => r.saudaNo || '-' },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'lorryNo', label: 'Lorry No', getValue: r => r.lorryNo || '-' },
        { key: 'arrWtMt', label: 'Arrived MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrWtMt },
        { key: 'materialValue', label: 'Material Value', type: 'currency', totalMode: 'sum', getValue: r => r.materialValue },
        { key: 'eligibleAdvancePct', label: 'Eligible %', type: 'percent', getValue: r => r.eligibleAdvancePct },
        { key: 'eligibleAdvanceAmt', label: 'Eligible Advance', type: 'currency', totalMode: 'sum', getValue: r => r.eligibleAdvanceAmt },
        { key: 'paidAdvanceAmt', label: 'Paid Advance', type: 'currency', totalMode: 'sum', getValue: r => r.paidAdvanceAmt },
        { key: 'pendingAdvanceAmt', label: 'Pending Advance', type: 'currency', totalMode: 'sum', getValue: r => r.pendingAdvanceAmt },
        { key: 'mismatchStatus', label: 'Mismatch', align: 'center', getValue: r => r.mismatchStatus || '-' },
        {
          key: 'advanceStatus',
          label: 'Status',
          align: 'center',
          getValue: r => r.advanceStatus,
          renderCell: r => {
            const st = String(r.advanceStatus || '').toUpperCase();
            const cls = st.includes('PAID') && !st.includes('PARTIAL')
              ? 'bg-[#DCFCE7] text-[#166534] border-[#86EFAC]'
              : st.includes('PARTIAL')
                ? 'bg-[#FFF2CC] text-[#92400E] border-[#F5B942]'
                : 'bg-[#FDE7E6] text-[#D94B5A] border-[#FBCFCB]';
            return <span className={`px-2 py-0.5 rounded border text-[11px] font-bold ${cls}`}>{r.advanceStatus}</span>;
          }
        }
      ];

      const summaryColumns: EnterpriseTableColumn<typeof brokerSummary[number]>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'broker', label: 'Master Broker', clickable: true, getValue: r => r.broker },
        { key: 'mrCount', label: 'Eligible MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
        { key: 'arrWtMt', label: 'Arrived MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrWtMt },
        { key: 'materialVal', label: 'Material Value', type: 'currency', totalMode: 'sum', getValue: r => r.materialVal },
        { key: 'eligibleAmt', label: 'Eligible Advance', type: 'currency', totalMode: 'sum', getValue: r => r.eligibleAmt },
        { key: 'paidAmt', label: 'Paid Advance', type: 'currency', totalMode: 'sum', getValue: r => r.paidAmt },
        { key: 'pendingAmt', label: 'Pending Advance', type: 'currency', totalMode: 'sum', getValue: r => r.pendingAmt }
      ];

      return {
        kpis: [
          { label: 'Advance Eligible MRs', value: formatCount(filteredAdv.length), onClick: () => onOpenDrillDown({ type: 'advance_mrs', title: 'MR ELIGIBLE FOR ADVANCE', reportingPeriod: reportingPeriodLabel, records: filteredAdv }) },
          { label: 'Arrived Quantity MT', value: `${formatQuantityMT(filteredAdv.reduce((s, r) => s + r.arrWtMt, 0))} MT` },
          { label: 'Material Value', value: formatCurrencyINR(filteredAdv.reduce((s, r) => s + r.materialValue, 0), financialUnit) },
          { label: 'Eligible Advance Amt', value: formatCurrencyINR(filteredAdv.reduce((s, r) => s + r.eligibleAdvanceAmt, 0), financialUnit) },
          { label: 'Paid Advance Amt', value: formatCurrencyINR(filteredAdv.reduce((s, r) => s + r.paidAdvanceAmt, 0), financialUnit), tone: 'text-[#16A34A]' },
          { label: 'Pending Advance Amt', value: formatCurrencyINR(filteredAdv.reduce((s, r) => s + r.pendingAdvanceAmt, 0), financialUnit), tone: 'text-[#D94B5A]' }
        ],
        filterPills: (
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `All Eligible (${advanceMrs.length})` },
              { id: 'pending', label: 'Pending Advance' },
              { id: 'partial', label: 'Partially Paid' },
              { id: 'paid', label: 'Fully Paid' }
            ].map(btn => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setAdvanceFilter(btn.id as any)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                  advanceFilter === btn.id
                    ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                    : 'bg-[#FFFFFF] text-[#262626] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB]'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        ),
        charts: (
          <GroupedVerticalColumnChart
            title="Master Broker Wise Advance Paid vs Pending"
            data={brokerSummary.slice(0, 30)}
            xKey="broker"
            stacked
            series={[
              { dataKey: 'paidAmt', label: 'Paid Advance', color: '#16A34A' },
              { dataKey: 'pendingAmt', label: 'Pending Advance', color: '#D94B5A' }
            ]}
            valueFormatter={v => formatCurrencyINR(v, financialUnit)}
            onCategoryClick={row => onOpenDrillDown({ type: 'advance_mrs', title: `${row.broker} — ADVANCE ELIGIBLE MRs`, reportingPeriod: reportingPeriodLabel, records: row.records })}
          />
        ),
        registerTitle: `MR Eligible for Advance (${formatCount(filteredAdv.length)})`,
        columns,
        rows: filteredAdv,
        summaryColumns,
        summaryRows: brokerSummary,
        defaultSortKey: 'pendingAdvanceAmt',
        onRowClick: r => pushMr(r.mrNo, r.poNo),
        onSummaryRowClick: r => onOpenDrillDown({ type: 'advance_mrs', title: `${r.broker} — ADVANCE ELIGIBLE MRs`, reportingPeriod: reportingPeriodLabel, records: r.records })
      };
    }

    // 3. MR WISE APMC DETAILS
    if (id === 'mr_apmc_details') {
      const filteredApmc = apmcDetails.filter(a => {
        if (apmcFilter === 'pending') return Math.abs(a.apmcDiff) > 0.5 || String(a.status).toUpperCase().includes('PENDING');
        if (apmcFilter === 'matched') return Math.abs(a.apmcDiff) <= 0.5 && !String(a.status).toUpperCase().includes('PENDING');
        return true;
      });

      const byBroker = new Map<string, { broker: string; mrCount: number; weightMt: number; challanApmc: number; actualApmc: number; apmcDiff: number; records: ApmcDetailRecord[] }>();
      filteredApmc.forEach(r => {
        const b = r.broker || 'Direct';
        if (!byBroker.has(norm(b))) {
          byBroker.set(norm(b), { broker: b, mrCount: 0, weightMt: 0, challanApmc: 0, actualApmc: 0, apmcDiff: 0, records: [] });
        }
        const entry = byBroker.get(norm(b))!;
        entry.mrCount += 1;
        entry.weightMt += r.weightMt;
        entry.challanApmc += r.challanApmc;
        entry.actualApmc += r.actualApmc;
        entry.apmcDiff += r.apmcDiff;
        entry.records.push(r);
      });
      const brokerSummary = Array.from(byBroker.values()).sort((a, b) => b.actualApmc - a.actualApmc);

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
        { key: 'apmcDiff', label: 'APMC Difference', type: 'currency', totalMode: 'sum', getValue: r => r.apmcDiff },
        {
          key: 'status',
          label: 'Status',
          align: 'center',
          getValue: r => r.status,
          renderCell: r => {
            const hasDiff = Math.abs(r.apmcDiff) > 0.5 || String(r.status).toUpperCase().includes('PENDING');
            return (
              <span className={`px-2 py-0.5 rounded border text-[11px] font-bold ${hasDiff ? 'bg-[#FFF2CC] text-[#92400E] border-[#F5B942]' : 'bg-[#DCFCE7] text-[#166534] border-[#86EFAC]'}`}>
                {r.status}
              </span>
            );
          }
        }
      ];

      const summaryColumns: EnterpriseTableColumn<typeof brokerSummary[number]>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'broker', label: 'Master Broker', clickable: true, getValue: r => r.broker },
        { key: 'mrCount', label: 'APMC MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
        { key: 'weightMt', label: 'Weight MT', type: 'mt', totalMode: 'sum', getValue: r => r.weightMt },
        { key: 'challanApmc', label: 'Challan APMC', type: 'currency', totalMode: 'sum', getValue: r => r.challanApmc },
        { key: 'actualApmc', label: 'Actual APMC', type: 'currency', totalMode: 'sum', getValue: r => r.actualApmc },
        { key: 'apmcDiff', label: 'APMC Difference', type: 'currency', totalMode: 'sum', getValue: r => r.apmcDiff }
      ];

      return {
        kpis: [
          { label: 'APMC Applicable MRs', value: formatCount(filteredApmc.length), onClick: () => onOpenDrillDown({ type: 'apmc_details', title: 'MR WISE APMC DETAILS', reportingPeriod: reportingPeriodLabel, records: filteredApmc }) },
          { label: 'Total Weight MT', value: `${formatQuantityMT(filteredApmc.reduce((s, r) => s + r.weightMt, 0))} MT` },
          { label: 'Challan APMC', value: formatCurrencyINR(filteredApmc.reduce((s, r) => s + r.challanApmc, 0), financialUnit) },
          { label: 'Actual APMC', value: formatCurrencyINR(filteredApmc.reduce((s, r) => s + r.actualApmc, 0), financialUnit), tone: 'text-[#D94B5A]' },
          { label: 'APMC Variance', value: formatCurrencyINR(filteredApmc.reduce((s, r) => s + r.apmcDiff, 0), financialUnit), tone: 'text-[#D69E18]' }
        ],
        filterPills: (
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `All APMC MRs (${apmcDetails.length})` },
              { id: 'pending', label: 'Difference / Pending' },
              { id: 'matched', label: 'Matched' }
            ].map(btn => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setApmcFilter(btn.id as any)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                  apmcFilter === btn.id
                    ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                    : 'bg-[#FFFFFF] text-[#262626] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB]'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        ),
        charts: (
          <GroupedVerticalColumnChart
            title="Master Broker Wise Challan vs Actual APMC"
            data={brokerSummary.slice(0, 30)}
            xKey="broker"
            series={[
              { dataKey: 'challanApmc', label: 'Challan APMC', color: '#D69E18' },
              { dataKey: 'actualApmc', label: 'Actual APMC', color: '#D94B5A' }
            ]}
            valueFormatter={v => formatCurrencyINR(v, financialUnit)}
            onCategoryClick={row => onOpenDrillDown({ type: 'apmc_details', title: `${row.broker} — APMC DETAILS`, reportingPeriod: reportingPeriodLabel, records: row.records })}
          />
        ),
        registerTitle: `MR Wise APMC Details (${formatCount(filteredApmc.length)})`,
        columns,
        rows: filteredApmc,
        summaryColumns,
        summaryRows: brokerSummary,
        defaultSortKey: 'actualApmc',
        onRowClick: r => pushMr(r.mrNo, r.poNo),
        onSummaryRowClick: r => onOpenDrillDown({ type: 'apmc_details', title: `${r.broker} — APMC DETAILS`, reportingPeriod: reportingPeriodLabel, records: r.records })
      };
    }

    // 4. MR WISE DELIVERY CLAIM
    if (id === 'mr_delivery_claim') {
      const filteredClaims = deliveryClaims.filter(c => {
        if (claimFilter === 'delayed') return c.isDelayed;
        if (claimFilter === 'ontime') return !c.isDelayed;
        return true;
      });
      const allDelayed = deliveryClaims.filter(c => c.isDelayed);
      const avgDelay = allDelayed.length > 0 ? allDelayed.reduce((s, r) => s + r.detentionDays, 0) / allDelayed.length : 0;

      const byBroker = new Map<string, { broker: string; totalCount: number; onTime: number; delayedCount: number; weightMt: number; claimAmt: number; records: DeliveryClaimRecord[] }>();
      filteredClaims.forEach(r => {
        const b = r.broker || 'Direct';
        if (!byBroker.has(norm(b))) {
          byBroker.set(norm(b), { broker: b, totalCount: 0, onTime: 0, delayedCount: 0, weightMt: 0, claimAmt: 0, records: [] });
        }
        const entry = byBroker.get(norm(b))!;
        entry.totalCount += 1;
        if (r.isDelayed) entry.delayedCount += 1;
        else entry.onTime += 1;
        entry.weightMt += r.weightMt;
        entry.claimAmt += r.claimAmt;
        entry.records.push(r);
      });
      const brokerSummary = Array.from(byBroker.values()).sort((a, b) => b.claimAmt - a.claimAmt);

      const columns: EnterpriseTableColumn<DeliveryClaimRecord>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
        { key: 'tempArrivalNo', label: 'Temp Arrival', getValue: r => r.tempArrivalNo || '-' },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        { key: 'deliveryDueDate', label: 'Due Date', type: 'date', getValue: r => r.deliveryDueDate },
        { key: 'arrivalDate', label: 'Arrival Date', type: 'date', getValue: r => r.arrivalDate },
        { key: 'graceDays', label: 'Grace Days', type: 'count', getValue: r => r.graceDays },
        { key: 'detentionDays', label: 'Delay Days', type: 'count', getValue: r => r.detentionDays },
        { key: 'weightMt', label: 'Weight MT', type: 'mt', totalMode: 'sum', getValue: r => r.weightMt },
        { key: 'penaltyRate', label: 'Claim Rate', type: 'rate', getValue: r => r.penaltyRate },
        { key: 'claimAmt', label: 'Claim Amount', type: 'currency', totalMode: 'sum', getValue: r => r.claimAmt },
        { key: 'remarks', label: 'Remarks', getValue: r => r.remarks || '-' }
      ];

      const summaryColumns: EnterpriseTableColumn<typeof brokerSummary[number]>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'broker', label: 'Master Broker', clickable: true, getValue: r => r.broker },
        { key: 'totalCount', label: 'Deliveries', type: 'count', totalMode: 'sum', getValue: r => r.totalCount },
        { key: 'onTime', label: 'On-Time', type: 'count', totalMode: 'sum', getValue: r => r.onTime },
        { key: 'delayedCount', label: 'Delayed', type: 'count', totalMode: 'sum', getValue: r => r.delayedCount },
        { key: 'weightMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.weightMt },
        { key: 'claimAmt', label: 'Claim Amount', type: 'currency', totalMode: 'sum', getValue: r => r.claimAmt }
      ];

      return {
        kpis: [
          { label: 'Deliveries Evaluated', value: formatCount(filteredClaims.length), onClick: () => onOpenDrillDown({ type: 'delivery_claims', title: 'MR WISE DELIVERY CLAIMS', reportingPeriod: reportingPeriodLabel, records: filteredClaims }) },
          { label: 'Delayed Deliveries', value: formatCount(filteredClaims.filter(c => c.isDelayed).length), tone: 'text-[#D94B5A]' },
          { label: 'Average Delay Days', value: `${avgDelay.toFixed(1)} Days` },
          { label: 'Received Weight MT', value: `${formatQuantityMT(filteredClaims.reduce((s, r) => s + r.weightMt, 0))} MT` },
          { label: 'Total Delivery Claim', value: formatCurrencyINR(filteredClaims.reduce((s, r) => s + r.claimAmt, 0), financialUnit), tone: 'text-[#DC2626]' }
        ],
        filterPills: (
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `All Deliveries (${deliveryClaims.length})` },
              { id: 'delayed', label: `Delayed / Claim (${allDelayed.length})` },
              { id: 'ontime', label: `On-Time (${deliveryClaims.length - allDelayed.length})` }
            ].map(btn => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setClaimFilter(btn.id as any)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                  claimFilter === btn.id
                    ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                    : 'bg-[#FFFFFF] text-[#262626] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB]'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        ),
        charts: (
          <GroupedVerticalColumnChart
            title="Master Broker Wise On-Time vs Delayed Deliveries (100% Share)"
            data={brokerSummary.slice(0, 30)}
            xKey="broker"
            is100Pct
            series={[
              { dataKey: 'onTime', label: 'On-Time Deliveries', color: '#16A34A' },
              { dataKey: 'delayedCount', label: 'Delayed Deliveries', color: '#D94B5A' }
            ]}
            valueFormatter={v => formatCount(v)}
            onCategoryClick={row => onOpenDrillDown({ type: 'delivery_claims', title: `${row.broker} — DELIVERY CLAIMS`, reportingPeriod: reportingPeriodLabel, records: row.records })}
          />
        ),
        registerTitle: `MR Wise Delivery Claim (${formatCount(filteredClaims.length)})`,
        columns,
        rows: filteredClaims,
        summaryColumns,
        summaryRows: brokerSummary,
        defaultSortKey: 'claimAmt',
        onRowClick: r => pushMr(r.mrNo, r.poNo),
        onSummaryRowClick: r => onOpenDrillDown({ type: 'delivery_claims', title: `${r.broker} — DELIVERY CLAIMS`, reportingPeriod: reportingPeriodLabel, records: r.records })
      };
    }

    // 5. SHORT & EXCESS DEDUCTION
    if (id === 'short_excess_deduction') {
      const filteredSe = shortExcess.filter(s => {
        if (seFilter === 'short') return s.variationType === 'short';
        if (seFilter === 'excess') return s.variationType === 'excess';
        if (seFilter === 'rate') return Number(s.rateDeductionAmt || 0) > 0;
        if (seFilter === 'locked') return Boolean(s.isLocked);
        if (seFilter === 'open') return !s.isLocked;
        return true;
      });

      const byBroker = new Map<string, { broker: string; poCount: number; contractMt: number; recMt: number; shortQty: number; excessQty: number; weightDed: number; rateDed: number; totalDed: number; records: ShortExcessSummaryItem[] }>();
      filteredSe.forEach(r => {
        const b = r.broker || 'Direct';
        if (!byBroker.has(norm(b))) {
          byBroker.set(norm(b), { broker: b, poCount: 0, contractMt: 0, recMt: 0, shortQty: 0, excessQty: 0, weightDed: 0, rateDed: 0, totalDed: 0, records: [] });
        }
        const entry = byBroker.get(norm(b))!;
        entry.poCount += 1;
        entry.contractMt += r.contractMt;
        entry.recMt += r.totalReceivedMt;
        if (r.variationType === 'short') entry.shortQty += r.deductionQtyMt;
        if (r.variationType === 'excess') entry.excessQty += r.deductionQtyMt;
        entry.weightDed += Number(r.weightDeductionAmt || 0);
        entry.rateDed += Number(r.rateDeductionAmt || 0);
        entry.totalDed += r.deductionAmount;
        entry.records.push(r);
      });
      const brokerSummary = Array.from(byBroker.values()).sort((a, b) => b.totalDed - a.totalDed);

      const columns: EnterpriseTableColumn<ShortExcessSummaryItem>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
        { key: 'date', label: 'PO Date', type: 'date', getValue: r => r.date },
        { key: 'saudaNo', label: 'Sauda No', getValue: r => r.saudaNo || '-' },
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
        {
          key: 'variationType',
          label: 'Type',
          align: 'center',
          getValue: r => r.variationType.toUpperCase(),
          renderCell: r => {
            const cls =
              r.variationType === 'short'
                ? 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]'
                : r.variationType === 'excess'
                  ? 'bg-[#FFF2CC] text-[#92400E] border-[#F5B942]'
                  : 'bg-[#DCFCE7] text-[#166534] border-[#86EFAC]';
            return <span className={`px-2 py-0.5 rounded border text-[11px] font-bold uppercase ${cls}`}>{r.variationType}</span>;
          }
        },
        { key: 'contractMt', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.contractMt },
        { key: 'totalReceivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.totalReceivedMt },
        { key: 'deductionQtyMt', label: 'Variation MT', type: 'mt', totalMode: 'sum', getValue: r => r.deductionQtyMt },
        { key: 'saudaRate', label: 'Contract Rate', type: 'rate', getValue: r => Number(r.saudaRate || 0) },
        { key: 'lastMrRate', label: 'Last MR Rate', type: 'rate', getValue: r => Number(r.lastMrRate || 0) },
        { key: 'weightDeductionAmt', label: 'Weight Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.weightDeductionAmt || 0) },
        { key: 'rateDeductionAmt', label: 'Rate Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.rateDeductionAmt || 0) },
        { key: 'deductionAmount', label: 'Total Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.deductionAmount },
        { key: 'policyLabel', label: 'Policy Status', getValue: r => r.policyLabel },
        { key: 'isLocked', label: 'Lock Status', align: 'center', getValue: r => (r.isLocked ? 'Locked' : 'Open') }
      ];

      const summaryColumns: EnterpriseTableColumn<typeof brokerSummary[number]>[] = [
        { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
        { key: 'broker', label: 'Master Broker', clickable: true, getValue: r => r.broker },
        { key: 'poCount', label: 'PO Count', type: 'count', totalMode: 'sum', getValue: r => r.poCount },
        { key: 'contractMt', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.contractMt },
        { key: 'recMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.recMt },
        { key: 'shortQty', label: 'Short MT', type: 'mt', totalMode: 'sum', getValue: r => r.shortQty },
        { key: 'excessQty', label: 'Excess MT', type: 'mt', totalMode: 'sum', getValue: r => r.excessQty },
        { key: 'weightDed', label: 'Weight Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.weightDed },
        { key: 'rateDed', label: 'Rate Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.rateDed },
        { key: 'totalDed', label: 'Total Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.totalDed }
      ];

      return {
        kpis: [
          { label: 'Applicable POs', value: formatCount(filteredSe.length), onClick: () => onOpenDrillDown({ type: 'short_excess', title: 'SHORT & EXCESS DEDUCTIONS', reportingPeriod: reportingPeriodLabel, records: filteredSe }) },
          { label: 'Contract MT', value: `${formatQuantityMT(filteredSe.reduce((s, r) => s + r.contractMt, 0))} MT` },
          { label: 'Received MT', value: `${formatQuantityMT(filteredSe.reduce((s, r) => s + r.totalReceivedMt, 0))} MT` },
          { label: 'Weight Deduction', value: formatCurrencyINR(filteredSe.reduce((s, r) => s + Number(r.weightDeductionAmt || 0), 0), financialUnit) },
          { label: 'Rate Deduction', value: formatCurrencyINR(filteredSe.reduce((s, r) => s + Number(r.rateDeductionAmt || 0), 0), financialUnit) },
          { label: 'Total Short/Excess Ded.', value: formatCurrencyINR(filteredSe.reduce((s, r) => s + r.deductionAmount, 0), financialUnit), tone: 'text-[#D94B5A]' }
        ],
        filterPills: (
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `All POs (${shortExcess.length})` },
              { id: 'short', label: 'Short Weight' },
              { id: 'excess', label: 'Excess Weight' },
              { id: 'rate', label: 'Rate Deduction' },
              { id: 'locked', label: 'Locked / Settled' },
              { id: 'open', label: 'Open / Unlocked' }
            ].map(btn => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setSeFilter(btn.id as any)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                  seFilter === btn.id
                    ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                    : 'bg-[#FFFFFF] text-[#262626] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB]'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        ),
        charts: (
          <GroupedVerticalColumnChart
            title="Master Broker Wise Short vs Excess Weight (MT)"
            data={brokerSummary.slice(0, 30)}
            xKey="broker"
            series={[
              { dataKey: 'shortQty', label: 'Short Qty (MT)', color: '#D94B5A' },
              { dataKey: 'excessQty', label: 'Excess Qty (MT)', color: '#D69E18' }
            ]}
            valueFormatter={v => `${formatQuantityMT(v)} MT`}
            onCategoryClick={row => onOpenDrillDown({ type: 'short_excess', title: `${row.broker} — SHORT & EXCESS`, reportingPeriod: reportingPeriodLabel, records: row.records })}
          />
        ),
        registerTitle: `Short & Excess Deduction (${formatCount(filteredSe.length)})`,
        columns,
        rows: filteredSe,
        summaryColumns,
        summaryRows: brokerSummary,
        defaultSortKey: 'deductionAmount',
        onRowClick: r => pushPo(r.poNo),
        onSummaryRowClick: r => onOpenDrillDown({ type: 'short_excess', title: `${r.broker} — SHORT & EXCESS`, reportingPeriod: reportingPeriodLabel, records: r.records })
      };
    }

    // 6. GRADE DOWN WISE REPORT (Default operational MR-wise Grade Down register)
    const affectedGd = millInsp.filter(r => r.gradeDownPct > 0.01 || Number(r.gradeDownAmt || 0) > 0);
    const activeGd = gdFilter === 'affected' ? affectedGd : millInsp;

    const byBroker = new Map<string, { broker: string; mrCount: number; gdMrs: number; recMt: number; gdMt: number; wGdSum: number; wSum: number; dedAmt: number; records: MillInspectionQualityRecord[] }>();
    activeGd.forEach(r => {
      const b = r.broker || 'Direct';
      if (!byBroker.has(norm(b))) {
        byBroker.set(norm(b), { broker: b, mrCount: 0, gdMrs: 0, recMt: 0, gdMt: 0, wGdSum: 0, wSum: 0, dedAmt: 0, records: [] });
      }
      const entry = byBroker.get(norm(b))!;
      const wt = r.receivedMt > 0 ? r.receivedMt : 1;
      entry.mrCount += 1;
      if (r.gradeDownPct > 0.01 || Number(r.gradeDownAmt || 0) > 0) {
        entry.gdMrs += 1;
        entry.gdMt += r.receivedMt;
      }
      entry.recMt += r.receivedMt;
      entry.wGdSum += r.gradeDownPct * wt;
      entry.wSum += wt;
      entry.dedAmt += Number(r.gradeDownAmt || 0);
      entry.records.push(r);
    });
    const brokerSummary = Array.from(byBroker.values())
      .map(e => ({ ...e, avgGdPct: e.wSum > 0 ? e.wGdSum / e.wSum : 0 }))
      .sort((a, b) => b.dedAmt - a.dedAmt);

    const gdBins: HistogramBinItem[] = [
      { binRange: '0%', count: 0, pct: 0, color: '#16A34A' },
      { binRange: '0.1–2%', count: 0, pct: 0, color: '#D69E18' },
      { binRange: '2.1–5%', count: 0, pct: 0, color: '#F06D6C' },
      { binRange: '> 5%', count: 0, pct: 0, color: '#D94B5A' }
    ];
    activeGd.forEach(r => {
      if (r.gradeDownPct <= 0.01) gdBins[0].count += 1;
      else if (r.gradeDownPct <= 2) gdBins[1].count += 1;
      else if (r.gradeDownPct <= 5) gdBins[2].count += 1;
      else gdBins[3].count += 1;
    });
    gdBins.forEach(b => {
      b.pct = activeGd.length > 0 ? (b.count / activeGd.length) * 100 : 0;
    });

    const totalW = millInsp.reduce((s, r) => s + (r.receivedMt > 0 ? r.receivedMt : 1), 0);
    const avgGdAll = totalW > 0 ? millInsp.reduce((s, r) => s + r.gradeDownPct * (r.receivedMt > 0 ? r.receivedMt : 1), 0) / totalW : 0;

    const columns: EnterpriseTableColumn<MillInspectionQualityRecord>[] = [
      { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
      { key: 'mrNo', label: 'MR No', clickable: true, onClick: r => pushMr(r.mrNo, r.poNo), getValue: r => r.mrNo },
      { key: 'date', label: 'MR Date', type: 'date', getValue: r => r.date },
      { key: 'poNo', label: 'PO No', clickable: true, onClick: r => pushPo(r.poNo), getValue: r => r.poNo },
      { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
      { key: 'individualBroker', label: 'Associated Broker', getValue: r => r.individualBroker || r.broker },
      { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
      { key: 'arrivalGrade', label: 'Arrival Grade', getValue: r => r.arrivalGrade || r.grade },
      { key: 'inspectionGrade', label: 'Inspection Grade', getValue: r => r.inspectionGrade || r.grade },
      { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
      { key: 'gradeDownPct', label: 'Grade Down %', type: 'percent', grandTotalValue: avgGdAll, getValue: r => r.gradeDownPct },
      { key: 'gradeDownAmt', label: 'Grade Down Ded.', type: 'currency', totalMode: 'sum', getValue: r => Number(r.gradeDownAmt || 0) }
    ];

    const summaryColumns: EnterpriseTableColumn<typeof brokerSummary[number]>[] = [
      { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
      { key: 'broker', label: 'Master Broker', clickable: true, getValue: r => r.broker },
      { key: 'mrCount', label: 'Insp MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
      { key: 'gdMrs', label: 'Grade Down MRs', type: 'count', totalMode: 'sum', getValue: r => r.gdMrs },
      { key: 'recMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.recMt },
      { key: 'gdMt', label: 'Grade Down MT', type: 'mt', totalMode: 'sum', getValue: r => r.gdMt },
      { key: 'avgGdPct', label: 'Avg Grade Down %', type: 'percent', grandTotalValue: avgGdAll, getValue: r => r.avgGdPct },
      { key: 'dedAmt', label: 'Grade Down Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.dedAmt }
    ];

    return {
      kpis: [
        { label: 'Grade Down Lots', value: formatCount(affectedGd.length), tone: 'text-[#D94B5A]', onClick: () => onOpenDrillDown({ type: 'grade_down_detail', title: 'GRADE DOWN AFFECTED LOTS', reportingPeriod: reportingPeriodLabel, records: millInsp, initialMode: 'affected' }) },
        { label: 'Total Inspected Lots', value: formatCount(millInsp.length), onClick: () => onOpenDrillDown({ type: 'grade_down_detail', title: 'ALL INSPECTED LOTS', reportingPeriod: reportingPeriodLabel, records: millInsp, initialMode: 'all' }) },
        { label: 'Grade Down Quantity MT', value: `${formatQuantityMT(affectedGd.reduce((s, r) => s + r.receivedMt, 0))} MT` },
        { label: 'Weighted Avg Grade Down %', value: formatPercent(avgGdAll) },
        { label: 'Grade Down Incidence %', value: formatPercent(millInsp.length > 0 ? (affectedGd.length / millInsp.length) * 100 : 0) },
        { label: 'Grade Down Deduction', value: formatCurrencyINR(millInsp.reduce((s, r) => s + Number(r.gradeDownAmt || 0), 0), financialUnit), tone: 'text-[#DC2626]' }
      ],
      filterPills: (
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'affected', label: `Grade Down Affected (${affectedGd.length})` },
            { id: 'all', label: `All Inspected Lots (${millInsp.length})` }
          ].map(btn => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setGdFilter(btn.id as any)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                gdFilter === btn.id
                  ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                  : 'bg-[#FFFFFF] text-[#262626] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB]'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      ),
      charts: (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2">
            <FullDatasetVerticalColumnChart
              title="Master Broker Wise Grade Down Deduction"
              data={brokerSummary.map(b => ({ name: b.broker, value: Number(b.dedAmt.toFixed(2)), label: formatCurrencyINR(b.dedAmt, financialUnit), payload: b }))}
              valueFormatter={v => formatCurrencyINR(v, financialUnit)}
              primaryColor="#D94B5A"
              onBarClick={item => item.payload && onOpenDrillDown({ type: 'grade_down_detail', title: `${item.name} — GRADE DOWN DETAILS`, reportingPeriod: reportingPeriodLabel, records: item.payload.records, initialMode: 'affected' })}
            />
          </div>
          <VerticalHistogramChart title="Grade Down % Distribution" bins={gdBins} />
        </div>
      ),
      registerTitle: `Grade Down Wise Report (${formatCount(activeGd.length)})`,
      columns,
      rows: activeGd,
      summaryColumns,
      summaryRows: brokerSummary,
      defaultSortKey: 'gradeDownAmt',
      onRowClick: r => pushMr(r.mrNo, r.poNo),
      onSummaryRowClick: r => onOpenDrillDown({ type: 'grade_down_detail', title: `${r.broker} — GRADE DOWN DETAILS`, reportingPeriod: reportingPeriodLabel, records: r.records, initialMode: 'affected' })
    };
  }, [
    id,
    txns,
    advanceMrs,
    apmcDetails,
    deliveryClaims,
    shortExcess,
    millInsp,
    outstandingFilter,
    advanceFilter,
    apmcFilter,
    claimFilter,
    seFilter,
    gdFilter,
    todayIso,
    financialUnit,
    reportingPeriodLabel
  ]);

  const activeColumns = viewMode === 'register' ? model.columns : model.summaryColumns;
  const activeRows = viewMode === 'register' ? model.rows : model.summaryRows;
  const activeTitle =
    viewMode === 'register'
      ? model.registerTitle
      : `${report.title} — Master Broker Summary (${formatCount(model.summaryRows.length)})`;

  useEffect(() => {
    onExportReady({
      filenameBase: `${report.id}_${viewMode}`,
      reportName: activeTitle,
      columns: activeColumns as ReportExportColumn<any>[],
      rows: activeRows
    });
  }, [report.id, viewMode, activeTitle, activeColumns, activeRows, onExportReady]);

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {model.kpis.map(k => (
          <button
            key={k.label}
            type="button"
            disabled={!k.onClick}
            onClick={k.onClick}
            className={`bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5 text-left transition-colors ${
              k.onClick ? 'hover:border-[#D94B5A] hover:bg-[#FFFCFB] cursor-pointer' : 'cursor-default'
            }`}
          >
            <div className="text-xs font-semibold text-[#64748B] truncate">{k.label}</div>
            <div className={`text-xl font-bold tabular-nums mt-1 truncate ${k.tone || 'text-[#111111]'}`}>
              {k.value}
            </div>
            {k.sub && <div className="text-[11px] text-[#64748B] truncate mt-0.5">{k.sub}</div>}
          </button>
        ))}
      </div>

      {/* Status Filter Pills + View Mode Toggle */}
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        {model.filterPills}

        <div className="inline-flex items-center bg-[#FFFCFB] border border-[#FBCFCB] rounded-lg p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('register')}
            className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
              viewMode === 'register'
                ? 'bg-[#D94B5A] text-white'
                : 'text-[#404040] hover:text-[#D94B5A]'
            }`}
          >
            Detailed Register ({formatCount(model.rows.length)})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('broker_summary')}
            className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
              viewMode === 'broker_summary'
                ? 'bg-[#D94B5A] text-white'
                : 'text-[#404040] hover:text-[#D94B5A]'
            }`}
          >
            Master Broker Summary ({formatCount(model.summaryRows.length)})
          </button>
        </div>
      </div>

      {/* Operational Charts */}
      {model.charts}

      {/* Full Operational Register / Summary Table */}
      <EnterpriseDataTable
        title={activeTitle}
        columns={activeColumns}
        rows={activeRows}
        financialUnit={financialUnit}
        exportFileName={`${report.id}_${viewMode}`}
        exportMeta={{ reportName: activeTitle, reportingPeriod: reportingPeriodLabel }}
        defaultSortKey={viewMode === 'register' ? model.defaultSortKey : undefined}
        onRowClick={viewMode === 'register' ? model.onRowClick : model.onSummaryRowClick}
      />
    </div>
  );
};
