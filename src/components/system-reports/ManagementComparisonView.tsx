import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, ArrowDownRight, Minus } from 'lucide-react';
import {
  FinancialUnit,
  ReportExportColumn,
  SystemReportDataset,
  calculatePeriodComparison,
  getFinancialYearBounds,
  getTodayISODate,
  groupTransactionsByDimension,
  formatCount,
  formatCurrencyINR,
  formatDisplayDate,
  formatMonthLabel,
  formatPercent,
  formatQuantityMT,
  formatRateINR,
  convertAmountByUnit,
  getUnitSuffix
} from '../../services/systemReportEngine';
import { GroupedVerticalColumnChart, FullDatasetVerticalColumnChart } from './EnterpriseCharts';
import { EnterpriseDataTable, EnterpriseTableColumn } from './EnterpriseDataTable';
import { DrillDownNode } from './EnterpriseDrillDownModal';
import { ActiveReportExportPayload } from './ExecutiveOverviewView';

interface ManagementComparisonViewProps {
  subjectKey: 'daily_management' | 'monthly_performance' | 'fy_summary' | 'period_comparison';
  dataset: SystemReportDataset;
  financialUnit: FinancialUnit;
  reportingPeriodLabel: string;
  onOpenDrillDown: (node: DrillDownNode) => void;
  onExportReady: (payload: ActiveReportExportPayload) => void;
}

const shiftIsoDays = (iso: string, delta: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
};

export const ManagementComparisonView: React.FC<ManagementComparisonViewProps> = ({
  subjectKey,
  dataset,
  financialUnit,
  reportingPeriodLabel,
  onOpenDrillDown,
  onExportReady
}) => {
  const today = getTodayISODate();
  const [dailyDate, setDailyDate] = useState(today);
  const [compPreset, setCompPreset] = useState<'today_yest' | 'week_prev' | 'month_prev' | 'fy_prev' | 'custom'>('month_prev');
  const [curFrom, setCurFrom] = useState(`${today.slice(0, 7)}-01`);
  const [curTo, setCurTo] = useState(today);
  const [prevFrom, setPrevFrom] = useState(() => {
    const dt = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1));
    return dt.toISOString().slice(0, 10);
  });
  const [prevTo, setPrevTo] = useState(() => {
    const dt = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, 0));
    return dt.toISOString().slice(0, 10);
  });

  const txns = dataset.filtered;
  const payOps = dataset.filteredPaymentOperations || [];
  const millInsp = dataset.filteredMillInspections || [];
  const settlements = dataset.filteredSettlementRegister || [];
  const unitSuffix = getUnitSuffix(financialUnit);

  // DAILY MANAGEMENT REPORT
  const dailySummary = useMemo(() => {
    const openingTxns = txns.filter(t => t.date && t.date < dailyDate && t.pendingWeightMT > 0.01);
    const dayTxns = txns.filter(t => t.date === dailyDate);
    const dayArrivals = (dataset.filteredFinalArrivalMrs || []).filter(m => m.date === dailyDate);
    const dayInsp = millInsp.filter(m => m.date === dailyDate);
    const dayPay = payOps.filter(p => p.date === dailyDate);
    const daySett = settlements.filter(s => s.date === dailyDate);

    const openingOutMt = openingTxns.reduce((s, t) => s + t.pendingWeightMT, 0);
    const newQtyMt = dayTxns.reduce((s, t) => s + t.quantityMT, 0);
    const newPurchaseVal = dayTxns.reduce((s, t) => s + t.grossPurchaseValue, 0);
    const recQtyMt = dayArrivals.reduce((s, a) => s + Number(a.receivedMt || 0), 0);
    const closingOutMt = Math.max(0, openingOutMt + newQtyMt - recQtyMt);
    const paidAmt = dayPay.reduce((s, p) => s + p.paidAmount, 0);
    const settAmt = daySett.reduce((s, st) => s + st.netPayableAmt, 0);
    const dedAmt = dayInsp.reduce((s, i) => s + Number(i.totalDeductionAmt || 0), 0);

    return {
      openingOutMt,
      newQtyMt,
      newPurchaseVal,
      recQtyMt,
      closingOutMt,
      inspCount: dayInsp.length,
      paidAmt,
      settCount: daySett.length,
      settAmt,
      dedAmt,
      dayTxns,
      dayArrivals,
      dayInsp,
      dayPay,
      daySett
    };
  }, [txns, dataset.filteredFinalArrivalMrs, millInsp, payOps, settlements, dailyDate]);

  // MONTHLY PERFORMANCE DATA
  const monthlyRows = useMemo(() => {
    const grouped = groupTransactionsByDimension(txns, 'month').filter(g => g.key !== 'Missing Date');
    const payByMonth = new Map<string, number>();
    payOps.forEach(p => {
      if (p.month) payByMonth.set(p.month, (payByMonth.get(p.month) || 0) + p.paidAmount);
    });
    return grouped.map(g => {
      const paid = payByMonth.get(g.key) || g.paidAmount;
      const eff = Math.max(0, g.purchaseValue + g.premiumAmount - g.deductionAmount);
      return {
        monthKey: g.key,
        monthLabel: formatMonthLabel(g.key),
        purchaseMt: g.quantityMT,
        receivedMt: g.arrivedMT,
        pendingMt: g.pendingMT,
        avgRate: g.avgPurchaseRate,
        purchaseValue: g.purchaseValue,
        paymentMade: paid,
        premium: g.premiumAmount,
        deduction: g.deductionAmount,
        effectiveCost: eff,
        transactions: g.transactions
      };
    });
  }, [txns, payOps]);

  // FINANCIAL YEAR SUMMARY
  const fyRows = useMemo(() => {
    const map = new Map<string, { fy: string; purchaseMt: number; receivedMt: number; value: number; premium: number; deduction: number; txns: typeof txns }>();
    txns.forEach(t => {
      const fy = t.financialYear || 'Unassigned';
      if (!map.has(fy)) map.set(fy, { fy, purchaseMt: 0, receivedMt: 0, value: 0, premium: 0, deduction: 0, txns: [] });
      const b = map.get(fy)!;
      b.purchaseMt += t.quantityMT;
      b.receivedMt += t.arrivedWeightMT;
      b.value += t.grossPurchaseValue;
      b.premium += t.premiumAmount;
      b.deduction += t.deductionAmount;
      b.txns.push(t);
    });
    const payByFy = new Map<string, number>();
    payOps.forEach(p => {
      const fy = p.financialYear || 'Unassigned';
      payByFy.set(fy, (payByFy.get(fy) || 0) + p.paidAmount);
    });
    return Array.from(map.values())
      .sort((a, b) => a.fy.localeCompare(b.fy))
      .map(r => ({
        fy: r.fy === 'Unassigned' ? 'Unassigned' : `FY ${r.fy}`,
        rawFy: r.fy,
        purchaseMt: r.purchaseMt,
        receivedMt: r.receivedMt,
        avgRate: r.purchaseMt > 0 ? r.value / (r.purchaseMt * 10) : 0,
        purchaseValue: r.value,
        paymentMade: payByFy.get(r.fy) || 0,
        premium: r.premium,
        deduction: r.deduction,
        effectiveCost: Math.max(0, r.value + r.premium - r.deduction),
        transactions: r.txns
      }));
  }, [txns, payOps]);

  // PERIOD COMPARISON
  const activeRanges = useMemo(() => {
    const y = Number(today.slice(0, 4));
    const m = Number(today.slice(5, 7));
    if (compPreset === 'today_yest') {
      const yest = shiftIsoDays(today, -1);
      return { cur: { dateFrom: today, dateTo: today }, prev: { dateFrom: yest, dateTo: yest } };
    }
    if (compPreset === 'week_prev') {
      return { cur: { dateFrom: shiftIsoDays(today, -6), dateTo: today }, prev: { dateFrom: shiftIsoDays(today, -13), dateTo: shiftIsoDays(today, -7) } };
    }
    if (compPreset === 'fy_prev') {
      const fyStartY = m >= 4 ? y : y - 1;
      const curFy = getFinancialYearBounds(`${fyStartY}-${fyStartY + 1}`)!;
      const prevFy = getFinancialYearBounds(`${fyStartY - 1}-${fyStartY}`)!;
      return { cur: { dateFrom: curFy.from, dateTo: curFy.to }, prev: { dateFrom: prevFy.from, dateTo: prevFy.to } };
    }
    if (compPreset === 'custom') {
      return { cur: { dateFrom: curFrom, dateTo: curTo }, prev: { dateFrom: prevFrom, dateTo: prevTo } };
    }
    // month_prev default
    const curMonthStart = `${today.slice(0, 7)}-01`;
    const prevEndDt = new Date(Date.UTC(y, m - 1, 0));
    const prevStartDt = new Date(Date.UTC(y, m - 2, 1));
    return {
      cur: { dateFrom: curMonthStart, dateTo: today },
      prev: { dateFrom: prevStartDt.toISOString().slice(0, 10), dateTo: prevEndDt.toISOString().slice(0, 10) }
    };
  }, [compPreset, today, curFrom, curTo, prevFrom, prevTo]);

  const comparison = useMemo(
    () => calculatePeriodComparison(txns, activeRanges.cur, activeRanges.prev),
    [txns, activeRanges]
  );

  // Register export for active view
  useEffect(() => {
    if (subjectKey === 'monthly_performance') {
      const cols: ReportExportColumn<typeof monthlyRows[number]>[] = [
        { key: 'monthLabel', label: 'Month', getValue: r => r.monthLabel },
        { key: 'purchaseMt', label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: r => r.purchaseMt },
        { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
        { key: 'pendingMt', label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.pendingMt },
        { key: 'avgRate', label: 'Average Rate', type: 'rate', getValue: r => r.avgRate },
        { key: 'purchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.purchaseValue },
        { key: 'paymentMade', label: 'Payment Made', type: 'currency', totalMode: 'sum', getValue: r => r.paymentMade },
        { key: 'premium', label: 'Premium', type: 'currency', totalMode: 'sum', getValue: r => r.premium },
        { key: 'deduction', label: 'Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.deduction },
        { key: 'effectiveCost', label: 'Effective Cost', type: 'currency', totalMode: 'sum', getValue: r => r.effectiveCost }
      ];
      onExportReady({ filenameBase: 'monthly_performance', reportName: 'Monthly Performance Report', columns: cols, rows: monthlyRows });
    } else if (subjectKey === 'fy_summary') {
      const cols: ReportExportColumn<typeof fyRows[number]>[] = [
        { key: 'fy', label: 'Financial Year', getValue: r => r.fy },
        { key: 'purchaseMt', label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: r => r.purchaseMt },
        { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
        { key: 'avgRate', label: 'Average Rate', type: 'rate', getValue: r => r.avgRate },
        { key: 'purchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.purchaseValue },
        { key: 'paymentMade', label: 'Payment Made', type: 'currency', totalMode: 'sum', getValue: r => r.paymentMade },
        { key: 'premium', label: 'Premium', type: 'currency', totalMode: 'sum', getValue: r => r.premium },
        { key: 'deduction', label: 'Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.deduction },
        { key: 'effectiveCost', label: 'Effective Cost', type: 'currency', totalMode: 'sum', getValue: r => r.effectiveCost }
      ];
      onExportReady({ filenameBase: 'financial_year_summary', reportName: 'Financial Year Summary Report', columns: cols, rows: fyRows });
    } else if (subjectKey === 'period_comparison') {
      const cols: ReportExportColumn<typeof comparison.metrics[number]>[] = [
        { key: 'label', label: 'Metric', getValue: r => r.label },
        { key: 'current', label: 'Current Period', getValue: r => r.current },
        { key: 'previous', label: 'Previous Period', getValue: r => r.previous },
        { key: 'diff', label: 'Absolute Diff', getValue: r => r.diff },
        { key: 'pctChange', label: '% Change', type: 'percent', getValue: r => r.pctChange },
        { key: 'direction', label: 'Trend', getValue: r => r.direction.toUpperCase() }
      ];
      onExportReady({ filenameBase: 'period_comparison', reportName: 'Period Comparison Report', columns: cols, rows: comparison.metrics });
    } else {
      const dailyRows = [
        { metric: 'Opening Outstanding (MT)', value: formatQuantityMT(dailySummary.openingOutMt) },
        { metric: 'New Purchase Quantity (MT)', value: formatQuantityMT(dailySummary.newQtyMt) },
        { metric: 'Purchase Value', value: formatCurrencyINR(dailySummary.newPurchaseVal, financialUnit) },
        { metric: 'Received Quantity (MT)', value: formatQuantityMT(dailySummary.recQtyMt) },
        { metric: 'Closing Outstanding (MT)', value: formatQuantityMT(dailySummary.closingOutMt) },
        { metric: 'Inspections Completed', value: formatCount(dailySummary.inspCount) },
        { metric: 'Payment Made', value: formatCurrencyINR(dailySummary.paidAmt, financialUnit) },
        { metric: 'Settlements Completed', value: formatCount(dailySummary.settCount) },
        { metric: 'Deduction Amount', value: formatCurrencyINR(dailySummary.dedAmt, financialUnit) }
      ];
      onExportReady({
        filenameBase: `daily_management_${dailyDate}`,
        reportName: `Daily Management Report (${formatDisplayDate(dailyDate)})`,
        columns: [
          { key: 'metric', label: 'Business Metric', getValue: r => r.metric },
          { key: 'value', label: 'Value', align: 'right', getValue: r => r.value }
        ],
        rows: dailyRows
      });
    }
  }, [subjectKey, monthlyRows, fyRows, comparison.metrics, dailySummary, dailyDate, financialUnit, onExportReady]);

  if (subjectKey === 'daily_management') {
    const cards = [
      { label: 'Opening Outstanding', value: `${formatQuantityMT(dailySummary.openingOutMt)} MT`, onClick: () => onOpenDrillDown({ type: 'transactions', title: 'OPENING OUTSTANDING POs', reportingPeriod: formatDisplayDate(dailyDate), records: txns.filter(t => t.date && t.date < dailyDate && t.pendingWeightMT > 0.01) }) },
      { label: 'New Purchase Quantity', value: `${formatQuantityMT(dailySummary.newQtyMt)} MT`, onClick: () => onOpenDrillDown({ type: 'transactions', title: `NEW PURCHASES — ${formatDisplayDate(dailyDate)}`, reportingPeriod: formatDisplayDate(dailyDate), records: dailySummary.dayTxns }) },
      { label: 'Purchase Value', value: formatCurrencyINR(dailySummary.newPurchaseVal, financialUnit), onClick: () => onOpenDrillDown({ type: 'transactions', title: `PURCHASE VALUE — ${formatDisplayDate(dailyDate)}`, reportingPeriod: formatDisplayDate(dailyDate), records: dailySummary.dayTxns }) },
      { label: 'Received Quantity', value: `${formatQuantityMT(dailySummary.recQtyMt)} MT`, onClick: () => onOpenDrillDown({ type: 'final_arrivals', title: `RECEIVED ARRIVALS — ${formatDisplayDate(dailyDate)}`, reportingPeriod: formatDisplayDate(dailyDate), records: dailySummary.dayArrivals }) },
      { label: 'Closing Outstanding', value: `${formatQuantityMT(dailySummary.closingOutMt)} MT`, onClick: () => onOpenDrillDown({ type: 'transactions', title: 'CLOSING OUTSTANDING BALANCES', reportingPeriod: formatDisplayDate(dailyDate), records: txns.filter(t => t.pendingWeightMT > 0.01) }) },
      { label: 'Inspection Completed', value: formatCount(dailySummary.inspCount), onClick: () => onOpenDrillDown({ type: 'moisture_detail', title: `INSPECTIONS — ${formatDisplayDate(dailyDate)}`, reportingPeriod: formatDisplayDate(dailyDate), records: dailySummary.dayInsp }) },
      { label: 'Payment Made', value: formatCurrencyINR(dailySummary.paidAmt, financialUnit), onClick: () => onOpenDrillDown({ type: 'payment_vouchers', title: `PAYMENTS — ${formatDisplayDate(dailyDate)}`, reportingPeriod: formatDisplayDate(dailyDate), vouchers: dailySummary.dayPay }) },
      { label: 'Settlement Completed', value: formatCount(dailySummary.settCount), onClick: () => onOpenDrillDown({ type: 'settlement_mrs', title: `SETTLEMENTS — ${formatDisplayDate(dailyDate)}`, reportingPeriod: formatDisplayDate(dailyDate), records: dailySummary.daySett }) },
      { label: 'Deduction Amount', value: formatCurrencyINR(dailySummary.dedAmt, financialUnit), onClick: () => onOpenDrillDown({ type: 'moisture_detail', title: `DEDUCTIONS — ${formatDisplayDate(dailyDate)}`, reportingPeriod: formatDisplayDate(dailyDate), records: dailySummary.dayInsp }) }
    ];

    return (
      <div className="space-y-4">
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#171717] uppercase">Daily Activity Snapshot</h3>
            <p className="text-xs text-[#64748B]">Selected Business Date: {formatDisplayDate(dailyDate)}</p>
          </div>
          <input
            type="date"
            value={dailyDate}
            onChange={e => e.target.value && setDailyDate(e.target.value)}
            className="px-3 py-1.5 text-xs border border-[#E5E7EB] focus:border-[#D94B5A] focus:outline-none rounded-lg bg-[#FFFFFF] text-[#171717] font-semibold"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {cards.map(c => (
            <button
              key={c.label}
              type="button"
              onClick={c.onClick}
              className="bg-[#FFFFFF] border border-[#E5E7EB] hover:border-[#D94B5A] hover:bg-[#FFFCFB] rounded-xl p-4 text-left cursor-pointer transition-colors"
            >
              <div className="text-xs font-medium text-[#64748B]">{c.label}</div>
              <div className="text-2xl font-bold text-[#171717] tabular-nums mt-1">{c.value}</div>
            </button>
          ))}
        </div>

        <EnterpriseDataTable
          title={`Daily Purchase Orders (${formatDisplayDate(dailyDate)})`}
          columns={[
            { key: 'poNo', label: 'PO No', getValue: r => r.poNo },
            { key: 'saudaNo', label: 'Sauda No', getValue: r => r.saudaNo },
            { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
            { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
            { key: 'grade', label: 'Grade', getValue: r => r.grade },
            { key: 'quantityMT', label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: r => r.quantityMT },
            { key: 'purchaseRate', label: 'Rate', type: 'rate', getValue: r => r.purchaseRate },
            { key: 'grossPurchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.grossPurchaseValue }
          ]}
          rows={dailySummary.dayTxns}
          financialUnit={financialUnit}
          exportFileName={`daily_pos_${dailyDate}`}
          onRowClick={r => onOpenDrillDown({ type: 'po_detail', title: `PO ${r.poNo} — DETAILS`, poNo: r.poNo })}
        />
      </div>
    );
  }

  if (subjectKey === 'monthly_performance') {
    const cols: EnterpriseTableColumn<typeof monthlyRows[number]>[] = [
      {
        key: 'monthLabel',
        label: 'Month',
        clickable: true,
        onClick: r => onOpenDrillDown({ type: 'transactions', title: `${r.monthLabel} — MONTHLY TRANSACTIONS`, reportingPeriod: r.monthLabel, records: r.transactions }),
        getValue: r => r.monthLabel
      },
      { key: 'purchaseMt', label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: r => r.purchaseMt },
      { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
      { key: 'pendingMt', label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.pendingMt },
      { key: 'avgRate', label: 'Average Rate', type: 'rate', getValue: r => r.avgRate },
      { key: 'purchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.purchaseValue },
      { key: 'paymentMade', label: 'Payment Made', type: 'currency', totalMode: 'sum', getValue: r => r.paymentMade },
      { key: 'premium', label: 'Premium', type: 'currency', totalMode: 'sum', getValue: r => r.premium },
      { key: 'deduction', label: 'Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.deduction },
      { key: 'effectiveCost', label: 'Effective Cost', type: 'currency', totalMode: 'sum', getValue: r => r.effectiveCost }
    ];

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <GroupedVerticalColumnChart
            title="Monthly Purchase vs Received Quantity (MT)"
            data={monthlyRows}
            xKey="monthLabel"
            series={[
              { dataKey: 'purchaseMt', label: 'Purchase MT', color: '#D94B5A' },
              { dataKey: 'receivedMt', label: 'Received MT', color: '#D69E18' }
            ]}
            valueFormatter={v => `${formatQuantityMT(v)} MT`}
            yAxisFormatter={v => `${v} MT`}
            onCategoryClick={row => onOpenDrillDown({ type: 'transactions', title: `${row.monthLabel} — TRANSACTIONS`, reportingPeriod: row.monthLabel, records: row.transactions })}
          />
          <FullDatasetVerticalColumnChart
            title="Monthly Purchase Value"
            data={monthlyRows.map(m => ({ name: m.monthLabel, value: m.purchaseValue, payload: m }))}
            valueFormatter={v => formatCurrencyINR(v, financialUnit)}
            yAxisFormatter={v => `₹${convertAmountByUnit(v, financialUnit).toFixed(0)}${unitSuffix}`}
            primaryColor="#D94B5A"
            enableTreemapToggle={false}
            onBarClick={item => onOpenDrillDown({ type: 'transactions', title: `${item.name} — TRANSACTIONS`, reportingPeriod: item.name, records: item.payload?.transactions || [] })}
          />
        </div>
        <EnterpriseDataTable
          title="Monthly Performance Summary"
          columns={cols}
          rows={monthlyRows}
          financialUnit={financialUnit}
          exportFileName="monthly_performance"
          exportMeta={{ reportName: 'Monthly Performance Report', reportingPeriod: reportingPeriodLabel }}
          onRowClick={r => onOpenDrillDown({ type: 'transactions', title: `${r.monthLabel} — TRANSACTIONS`, reportingPeriod: r.monthLabel, records: r.transactions })}
        />
      </div>
    );
  }

  if (subjectKey === 'fy_summary') {
    const cols: EnterpriseTableColumn<typeof fyRows[number]>[] = [
      {
        key: 'fy',
        label: 'Financial Year',
        clickable: true,
        onClick: r => onOpenDrillDown({ type: 'transactions', title: `${r.fy} — TRANSACTIONS`, reportingPeriod: r.fy, records: r.transactions }),
        getValue: r => r.fy
      },
      { key: 'purchaseMt', label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: r => r.purchaseMt },
      { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
      { key: 'avgRate', label: 'Average Rate', type: 'rate', getValue: r => r.avgRate },
      { key: 'purchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.purchaseValue },
      { key: 'paymentMade', label: 'Payment Made', type: 'currency', totalMode: 'sum', getValue: r => r.paymentMade },
      { key: 'premium', label: 'Premium', type: 'currency', totalMode: 'sum', getValue: r => r.premium },
      { key: 'deduction', label: 'Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.deduction },
      { key: 'effectiveCost', label: 'Effective Cost', type: 'currency', totalMode: 'sum', getValue: r => r.effectiveCost }
    ];
    return (
      <div className="space-y-4">
        <GroupedVerticalColumnChart
          title="Financial Year Purchase vs Received (MT)"
          data={fyRows}
          xKey="fy"
          series={[
            { dataKey: 'purchaseMt', label: 'Purchase MT', color: '#D94B5A' },
            { dataKey: 'receivedMt', label: 'Received MT', color: '#D69E18' }
          ]}
          valueFormatter={v => `${formatQuantityMT(v)} MT`}
          onCategoryClick={row => onOpenDrillDown({ type: 'transactions', title: `${row.fy} — TRANSACTIONS`, reportingPeriod: row.fy, records: row.transactions })}
        />
        <EnterpriseDataTable
          title="Financial Year Summary (Apr 1 – Mar 31)"
          columns={cols}
          rows={fyRows}
          financialUnit={financialUnit}
          exportFileName="fy_summary"
          onRowClick={r => onOpenDrillDown({ type: 'transactions', title: `${r.fy} — TRANSACTIONS`, reportingPeriod: r.fy, records: r.transactions })}
        />
      </div>
    );
  }

  // PERIOD COMPARISON
  const fmtMetric = (unitType: string, val: number) => {
    if (unitType === 'mt') return `${formatQuantityMT(val)} MT`;
    if (unitType === 'currency') return formatCurrencyINR(val, financialUnit);
    if (unitType === 'rate') return formatRateINR(val);
    if (unitType === 'percent') return formatPercent(val);
    return formatCount(val);
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'today_yest', label: 'Today vs Yesterday' },
            { id: 'week_prev', label: 'Current Week vs Prev Week' },
            { id: 'month_prev', label: 'Current Month vs Prev Month' },
            { id: 'fy_prev', label: 'Current FY vs Prev FY' },
            { id: 'custom', label: 'Custom Period vs Custom' }
          ].map(p => (
            <button
              key={p.id}
              type="button"
              onClick={() => setCompPreset(p.id as any)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                compPreset === p.id
                  ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                  : 'bg-[#FFFFFF] text-[#262626] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {compPreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-[#171717]">Current:</span>
            <input type="date" value={curFrom} onChange={e => setCurFrom(e.target.value)} className="px-2 py-1 border border-[#E5E7EB] rounded" />
            <input type="date" value={curTo} onChange={e => setCurTo(e.target.value)} className="px-2 py-1 border border-[#E5E7EB] rounded" />
            <span className="font-semibold text-[#64748B] ml-2">Previous:</span>
            <input type="date" value={prevFrom} onChange={e => setPrevFrom(e.target.value)} className="px-2 py-1 border border-[#E5E7EB] rounded" />
            <input type="date" value={prevTo} onChange={e => setPrevTo(e.target.value)} className="px-2 py-1 border border-[#E5E7EB] rounded" />
          </div>
        )}
      </div>

      <GroupedVerticalColumnChart
        title={`Period Comparison (${formatDisplayDate(activeRanges.cur.dateFrom)}–${formatDisplayDate(activeRanges.cur.dateTo)} vs ${formatDisplayDate(activeRanges.prev.dateFrom)}–${formatDisplayDate(activeRanges.prev.dateTo)})`}
        data={comparison.metrics.filter(m => m.unitType === 'mt')}
        xKey="label"
        series={[
          { dataKey: 'current', label: 'Current Period', color: '#D94B5A' },
          { dataKey: 'previous', label: 'Previous Period', color: '#D69E18' }
        ]}
        valueFormatter={v => `${formatQuantityMT(v)} MT`}
      />

      <EnterpriseDataTable
        title="Period-over-Period Comparison Matrix"
        columns={[
          { key: 'label', label: 'Business Metric', getValue: r => r.label },
          {
            key: 'current',
            label: 'Current Value',
            align: 'right',
            clickable: true,
            onClick: () => onOpenDrillDown({ type: 'transactions', title: 'CURRENT PERIOD TRANSACTIONS', reportingPeriod: `${formatDisplayDate(activeRanges.cur.dateFrom)} to ${formatDisplayDate(activeRanges.cur.dateTo)}`, records: comparison.currentTxns }),
            getValue: r => fmtMetric(r.unitType, r.current)
          },
          {
            key: 'previous',
            label: 'Previous Value',
            align: 'right',
            clickable: true,
            onClick: () => onOpenDrillDown({ type: 'transactions', title: 'PREVIOUS PERIOD TRANSACTIONS', reportingPeriod: `${formatDisplayDate(activeRanges.prev.dateFrom)} to ${formatDisplayDate(activeRanges.prev.dateTo)}`, records: comparison.previousTxns }),
            getValue: r => fmtMetric(r.unitType, r.previous)
          },
          {
            key: 'diff',
            label: 'Absolute Difference',
            align: 'right',
            getValue: r => `${r.diff > 0 ? '+' : ''}${fmtMetric(r.unitType, r.diff)}`
          },
          {
            key: 'pctChange',
            label: '% Change',
            align: 'right',
            type: 'percent',
            getValue: r => r.pctChange
          },
          {
            key: 'direction',
            label: 'Direction',
            align: 'center',
            getValue: r => r.direction.toUpperCase(),
            renderCell: r => (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold ${
                  r.direction === 'up'
                    ? 'bg-[#DCFCE7] text-[#166534]'
                    : r.direction === 'down'
                      ? 'bg-[#FEE2E2] text-[#991B1B]'
                      : 'bg-[#FFFCFB] text-[#64748B] border border-[#E5E7EB]'
                }`}
              >
                {r.direction === 'up' ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : r.direction === 'down' ? (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                ) : (
                  <Minus className="w-3.5 h-3.5" />
                )}
                <span>{r.direction === 'up' ? 'Up' : r.direction === 'down' ? 'Down' : 'Flat'}</span>
              </span>
            )
          }
        ]}
        rows={comparison.metrics}
        financialUnit={financialUnit}
        exportFileName="period_comparison"
        hideSearch
      />
    </div>
  );
};
