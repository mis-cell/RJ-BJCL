import React, { useEffect, useMemo } from 'react';
import {
  Briefcase,
  Package,
  Truck,
  Clock,
  IndianRupee,
  TrendingUp,
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  Award,
  Percent,
  ShieldAlert,
  ArrowRight
} from 'lucide-react';
import {
  FinancialUnit,
  ReportExportColumn,
  SystemReportDataset,
  calculateMasterBrokerPurchaseContribution,
  groupTransactionsByDimension,
  formatCount,
  formatCurrencyINR,
  formatAxisCurrencyINR,
  formatMonthLabel,
  formatQuantityMT,
  formatRateINR,
  formatPercent
} from '../../services/systemReportEngine';
import {
  AreaTreemapChart,
  GroupedVerticalColumnChart,
  HalfDoughnutProgress,
  ModernDoughnutChart
} from './EnterpriseCharts';
import { MasterBrokerRankingChart } from '../reports/charts/MasterBrokerRankingChart';
import { DrillDownNode } from './EnterpriseDrillDownModal';

export interface ActiveReportExportPayload {
  filenameBase: string;
  reportName: string;
  columns: ReportExportColumn<any>[];
  rows: any[];
}

interface ExecutiveOverviewViewProps {
  dataset: SystemReportDataset;
  financialUnit: FinancialUnit;
  reportingPeriodLabel: string;
  onOpenDrillDown: (node: DrillDownNode) => void;
  onExportReady: (payload: ActiveReportExportPayload) => void;
}

export const ExecutiveOverviewView: React.FC<ExecutiveOverviewViewProps> = ({
  dataset,
  financialUnit,
  reportingPeriodLabel,
  onOpenDrillDown,
  onExportReady
}) => {
  const txns = dataset.filtered;
  const payOps = dataset.filteredPaymentOperations || [];
  const millInsp = dataset.filteredMillInspections || [];
  const finalMrs = dataset.filteredFinalArrivalMrs || [];
  const tempArrivals = dataset.filteredTemporaryArrivals || [];
  const advanceMrs = dataset.filteredAdvanceEligibleMrs || [];
  const settlements = dataset.filteredSettlementRegister || [];
  const shortExcess = dataset.filteredShortExcessItems || [];
  const exceptions = dataset.filteredAuditExceptions || [];

  // Row 1 & Row 2 authoritative metrics
  const kpis = useMemo(() => {
    const poSet = new Set<string>();
    let contractQty = 0;
    let purchaseValue = 0;
    let arrivedMtFromTxns = 0;
    let pendingMt = 0;
    let overdueCount = 0;
    let overdueMt = 0;
    const overdueTxns: typeof txns = [];

    txns.forEach(t => {
      if (t.poNo && t.poNo !== '-' && t.poNo !== 'Pending P.O.') poSet.add(t.poNo.trim().toUpperCase());
      contractQty += t.quantityMT;
      purchaseValue += t.grossPurchaseValue;
      arrivedMtFromTxns += t.arrivedWeightMT;
      pendingMt += t.pendingWeightMT;
      if (t.isDelayed && t.pendingWeightMT > 0.01) {
        overdueCount += 1;
        overdueMt += t.pendingWeightMT;
        overdueTxns.push(t);
      }
    });

    const receivedQty = arrivedMtFromTxns > 0 ? arrivedMtFromTxns : finalMrs.reduce((s, f) => s + Number(f.receivedMt || 0), 0);
    const weightedAvgRate = contractQty > 0 ? purchaseValue / (contractQty * 10) : 0;

    const payableAmount = payOps.reduce((s, p) => s + p.payableAmount, 0);
    const paymentMade = payOps.reduce((s, p) => s + p.paidAmount, 0);
    const outstandingPayment = Math.max(0, payableAmount - paymentMade);
    const totalPremium = payOps.reduce((s, p) => s + p.premiumAmount, 0);

    const inspDedTotal = millInsp.reduce((s, m) => s + Number(m.totalDeductionAmt || 0), 0);
    const seDedTotal = shortExcess.reduce((s, item) => s + item.deductionAmount, 0);
    const totalDeduction = inspDedTotal + seDedTotal;
    const effectivePurchaseCost = Math.max(0, purchaseValue + totalPremium - totalDeduction);

    return {
      totalPoCount: poSet.size || txns.length,
      contractQty,
      receivedQty,
      pendingMt,
      weightedAvgRate,
      purchaseValue,
      payableAmount,
      paymentMade,
      outstandingPayment,
      totalPremium,
      totalDeduction,
      effectivePurchaseCost,
      overdueCount,
      overdueMt,
      overdueTxns
    };
  }, [txns, payOps, finalMrs, millInsp, shortExcess]);

  // Row 3: Monthly Purchase vs Received Quantity
  const monthlyProcurement = useMemo(() => {
    const grouped = groupTransactionsByDimension(txns, 'month');
    return grouped
      .filter(g => g.key !== 'Missing Date')
      .map(g => ({
        monthKey: g.key,
        monthLabel: formatMonthLabel(g.key),
        purchaseMt: Number(g.quantityMT.toFixed(3)),
        receivedMt: Number(g.arrivedMT.toFixed(3)),
        transactions: g.transactions
      }));
  }, [txns]);

  // Row 4: Master Broker Purchase Contribution (strictly broker_gropu Main Brokers) + Area Treemap
  const brokerContribution = useMemo(() => {
    const map = dataset.brokerGroupMap || {};
    const mainKeys = new Set<string>();
    Object.values(map).forEach(entry => {
      const k = String(entry?.mainBroker || '').trim().toUpperCase();
      if (k) mainKeys.add(k);
    });
    if (mainKeys.size === 0) {
      return calculateMasterBrokerPurchaseContribution(txns, millInsp);
    }
    const groupedTxns = txns.filter(t => mainKeys.has(String(t.broker || '').trim().toUpperCase()));
    const groupedInsp = millInsp.filter(m => mainKeys.has(String(m.broker || '').trim().toUpperCase()));
    return calculateMasterBrokerPurchaseContribution(groupedTxns, groupedInsp);
  }, [txns, millInsp, dataset.brokerGroupMap]);

  const areaContribution = useMemo(() => {
    const grouped = groupTransactionsByDimension(txns, 'area');
    return grouped.map(g => ({
      name: g.key,
      value: g.purchaseValue,
      meta: {
        'Purchase MT': `${formatQuantityMT(g.quantityMT)} MT`,
        'PO Count': formatCount(g.poCount),
        'Share %': formatPercent(g.businessSharePct)
      },
      payload: g
    }));
  }, [txns]);

  // Row 5: Monthly Paid vs Outstanding Stacked Columns + Deduction Category Doughnut
  const monthlyPayments = useMemo(() => {
    const map = new Map<string, { monthKey: string; paid: number; outstanding: number; vouchers: typeof payOps }>();
    payOps.forEach(p => {
      const m = p.month || 'Missing Date';
      if (m === 'Missing Date') return;
      if (!map.has(m)) map.set(m, { monthKey: m, paid: 0, outstanding: 0, vouchers: [] });
      const b = map.get(m)!;
      b.paid += p.paidAmount;
      b.outstanding += Math.max(0, p.payableAmount - p.paidAmount);
      b.vouchers.push(p);
    });
    return Array.from(map.values())
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
      .map(m => ({
        monthKey: m.monthKey,
        monthLabel: formatMonthLabel(m.monthKey),
        paid: m.paid,
        outstanding: m.outstanding,
        vouchers: m.vouchers
      }));
  }, [payOps]);

  const deductionBreakdown = useMemo(() => {
    let moisture = 0;
    let gradeDown = 0;
    let dustNcvOther = 0;
    millInsp.forEach(m => {
      moisture += Number(m.moistureDeductionAmt || 0);
      gradeDown += Number(m.gradeDownAmt || 0);
      dustNcvOther +=
        Number(m.dustDeductionAmt || 0) +
        Number(m.ncvDeductionAmt || 0) +
        Number(m.habijabiDeductionAmt || 0) +
        Number(m.chattaDeductionAmt || 0) +
        Number(m.ropeDeductionAmt || 0) +
        Number(m.ctDeductionAmt || 0) +
        Number(m.otherDeductionAmt || 0);
    });
    const weight = shortExcess.reduce((s, r) => s + Number(r.weightDeductionAmt || 0), 0);
    const rate = shortExcess.reduce((s, r) => s + Number(r.rateDeductionAmt || 0), 0);
    return [
      { name: 'Moisture Deduction', value: moisture, color: '#D94B5A' },
      { name: 'Grade Down Deduction', value: gradeDown, color: '#D69E18' },
      { name: 'Dust / NCV / Quality', value: dustNcvOther, color: '#F06D6C' },
      { name: 'Short Weight Deduction', value: weight, color: '#F5B942' },
      { name: 'Rate Deduction', value: rate, color: '#DC2626' }
    ];
  }, [millInsp, shortExcess]);

  // Row 7 Action Required Counts
  const actionPending = useMemo(() => {
    const pendingArrivalTxns = txns.filter(t => t.pendingWeightMT > 0.01);
    const pendingInspMrs = finalMrs.filter(f => !f.hasMillInspection);
    const unpaidAdvMrs = advanceMrs.filter(a => a.pendingAdvanceAmt > 1);
    const unpaidPayVouchers = payOps.filter(p => p.payableAmount - p.paidAmount > 1);
    const pendingSettInsp = millInsp.filter(m => !m.hasSettlement);
    return {
      pendingArrivalTxns,
      pendingArrivalMt: pendingArrivalTxns.reduce((s, t) => s + t.pendingWeightMT, 0),
      pendingInspMrs,
      unpaidAdvMrs,
      unpaidAdvAmt: unpaidAdvMrs.reduce((s, a) => s + a.pendingAdvanceAmt, 0),
      unpaidPayVouchers,
      unpaidPayAmt: unpaidPayVouchers.reduce((s, p) => s + Math.max(0, p.payableAmount - p.paidAmount), 0),
      pendingSettInsp,
      exceptions
    };
  }, [txns, finalMrs, advanceMrs, payOps, millInsp, exceptions]);

  // Register clean Master Broker export when on Executive Overview
  useEffect(() => {
    const cols: ReportExportColumn<typeof brokerContribution[number]>[] = [
      { key: 'rank', label: 'Rank', align: 'center', getValue: r => r.rank },
      { key: 'brokerName', label: 'Master Broker', getValue: r => r.brokerName },
      { key: 'poCount', label: 'PO Count', type: 'count', totalMode: 'sum', getValue: r => r.poCount },
      { key: 'purchaseQtyMt', label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: r => r.purchaseQtyMt },
      { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
      { key: 'pendingMt', label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.pendingMt },
      { key: 'avgPurchaseRate', label: 'Avg Rate', type: 'rate', getValue: r => r.avgPurchaseRate },
      { key: 'purchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.purchaseValue },
      { key: 'qtyContributionPct', label: 'Qty Contribution %', type: 'percent', grandTotalValue: 100, getValue: r => r.qtyContributionPct }
    ];
    onExportReady({
      filenameBase: 'executive_overview_summary',
      reportName: 'Executive Overview — Master Broker Purchase Summary',
      columns: cols,
      rows: brokerContribution
    });
  }, [brokerContribution, onExportReady]);

  const procurementCompletionPct = kpis.contractQty > 0 ? (kpis.receivedQty / kpis.contractQty) * 100 : 0;

  const row1Cards = [
    {
      label: 'Total Purchase Orders',
      value: formatCount(kpis.totalPoCount),
      sub: `${formatCount(txns.length)} Order Lines`,
      icon: Briefcase,
      accent: 'text-[#D94B5A] bg-[#FDE7E6]',
      onClick: () =>
        onOpenDrillDown({
          type: 'transactions',
          title: 'TOTAL PURCHASE ORDERS — COMPLETE REGISTER',
          reportingPeriod: reportingPeriodLabel,
          records: txns
        })
    },
    {
      label: 'Contract Quantity MT',
      value: `${formatQuantityMT(kpis.contractQty)} MT`,
      sub: 'Total Contracted Volume',
      icon: Package,
      accent: 'text-[#D94B5A] bg-[#FDE7E6]',
      onClick: () =>
        onOpenDrillDown({
          type: 'transactions',
          title: 'CONTRACT QUANTITY DETAILS',
          reportingPeriod: reportingPeriodLabel,
          records: txns
        })
    },
    {
      label: 'Received Quantity MT',
      value: `${formatQuantityMT(kpis.receivedQty)} MT`,
      sub: `${formatCount(finalMrs.length)} Final Arrival MRs`,
      icon: Truck,
      accent: 'text-[#166534] bg-[#DCFCE7]',
      onClick: () =>
        onOpenDrillDown({
          type: 'final_arrivals',
          title: 'RECEIVED QUANTITY — FINAL ARRIVAL MRS',
          reportingPeriod: reportingPeriodLabel,
          records: finalMrs
        })
    },
    {
      label: 'Outstanding Quantity MT',
      value: `${formatQuantityMT(kpis.pendingMt)} MT`,
      sub: `${formatCount(actionPending.pendingArrivalTxns.length)} Pending POs`,
      icon: Clock,
      accent: 'text-[#92400E] bg-[#FFF2CC]',
      onClick: () =>
        onOpenDrillDown({
          type: 'transactions',
          title: 'OUTSTANDING QUANTITY — PENDING PO BALANCES',
          reportingPeriod: reportingPeriodLabel,
          records: actionPending.pendingArrivalTxns
        })
    },
    {
      label: 'Weighted Avg Rate',
      value: formatRateINR(kpis.weightedAvgRate),
      sub: 'Per Quintal',
      icon: TrendingUp,
      accent: 'text-[#92400E] bg-[#FFF2CC]',
      onClick: () =>
        onOpenDrillDown({
          type: 'transactions',
          title: 'WEIGHTED AVERAGE PURCHASE RATE DETAILS',
          reportingPeriod: reportingPeriodLabel,
          records: txns
        })
    },
    {
      label: 'Total Purchase Value',
      value: formatCurrencyINR(kpis.purchaseValue, financialUnit),
      sub: 'Gross Contract Value',
      icon: IndianRupee,
      accent: 'text-[#D94B5A] bg-[#FDE7E6]',
      onClick: () =>
        onOpenDrillDown({
          type: 'transactions',
          title: 'TOTAL PURCHASE VALUE — CONTRACT REGISTER',
          reportingPeriod: reportingPeriodLabel,
          records: txns
        })
    }
  ];

  const row2Cards = [
    {
      label: 'Payable Amount',
      value: formatCurrencyINR(kpis.payableAmount, financialUnit),
      sub: `${formatCount(payOps.length)} Payment Vouchers`,
      icon: CreditCard,
      accent: 'text-[#171717] bg-[#FFFCFB] border border-[#E5E7EB]',
      onClick: () =>
        onOpenDrillDown({
          type: 'payment_vouchers',
          title: 'PAYABLE AMOUNT — PAYMENT VOUCHERS',
          reportingPeriod: reportingPeriodLabel,
          vouchers: payOps
        })
    },
    {
      label: 'Payment Made',
      value: formatCurrencyINR(kpis.paymentMade, financialUnit),
      sub: 'Disbursed to Suppliers',
      icon: CheckCircle2,
      accent: 'text-[#166534] bg-[#DCFCE7]',
      onClick: () =>
        onOpenDrillDown({
          type: 'payment_vouchers',
          title: 'PAYMENT MADE — DISBURSED VOUCHERS',
          reportingPeriod: reportingPeriodLabel,
          vouchers: payOps.filter(p => p.paidAmount > 0)
        })
    },
    {
      label: 'Outstanding Payment',
      value: formatCurrencyINR(kpis.outstandingPayment, financialUnit),
      sub: `${formatCount(actionPending.unpaidPayVouchers.length)} Unpaid Obligations`,
      icon: AlertTriangle,
      accent: 'text-[#92400E] bg-[#FFF2CC]',
      onClick: () =>
        onOpenDrillDown({
          type: 'payment_vouchers',
          title: 'OUTSTANDING PAYMENT — UNPAID OBLIGATIONS',
          reportingPeriod: reportingPeriodLabel,
          vouchers: actionPending.unpaidPayVouchers
        })
    },
    {
      label: 'Total Premium',
      value: formatCurrencyINR(kpis.totalPremium, financialUnit),
      sub: 'Quality / Grade Premium',
      icon: Percent,
      accent: 'text-[#92400E] bg-[#FFF2CC]',
      onClick: () =>
        onOpenDrillDown({
          type: 'payment_vouchers',
          title: 'TOTAL PREMIUM — APPLICABLE VOUCHERS',
          reportingPeriod: reportingPeriodLabel,
          vouchers: payOps.filter(p => p.premiumAmount > 0)
        })
    },
    {
      label: 'Total Deduction',
      value: formatCurrencyINR(kpis.totalDeduction, financialUnit),
      sub: 'Quality + Short/Excess',
      icon: ShieldAlert,
      accent: 'text-[#991B1B] bg-[#FEE2E2]',
      onClick: () =>
        onOpenDrillDown({
          type: 'moisture_detail',
          title: 'QUALITY & INSPECTION DEDUCTION DETAILS',
          reportingPeriod: reportingPeriodLabel,
          records: millInsp.filter(m => Number(m.totalDeductionAmt || 0) > 0)
        })
    },
    {
      label: 'Effective Purchase Cost',
      value: formatCurrencyINR(kpis.effectivePurchaseCost, financialUnit),
      sub: 'Purchase + Premium − Deduction',
      icon: Award,
      accent: 'text-[#D94B5A] bg-[#FDE7E6]',
      onClick: () =>
        onOpenDrillDown({
          type: 'transactions',
          title: 'EFFECTIVE PURCHASE COST — UNDERLYING ORDERS',
          reportingPeriod: reportingPeriodLabel,
          records: txns
        })
    }
  ];

  const lifecycleStages = [
    {
      label: '1. Sauda',
      count: new Set(txns.map(t => t.saudaNo).filter(s => s && s !== '-')).size,
      sub: 'Contracts',
      onClick: () =>
        onOpenDrillDown({
          type: 'transactions',
          title: 'STAGE 1: SAUDA CONTRACTS',
          reportingPeriod: reportingPeriodLabel,
          records: txns
        })
    },
    {
      label: '2. Purchase Order',
      count: kpis.totalPoCount,
      sub: `${formatQuantityMT(kpis.contractQty, 1)} MT`,
      onClick: () =>
        onOpenDrillDown({
          type: 'transactions',
          title: 'STAGE 2: PURCHASE ORDERS',
          reportingPeriod: reportingPeriodLabel,
          records: txns
        })
    },
    {
      label: '3. Arrival (MR)',
      count: finalMrs.length,
      sub: `${formatQuantityMT(kpis.receivedQty, 1)} MT`,
      onClick: () =>
        onOpenDrillDown({
          type: 'final_arrivals',
          title: 'STAGE 3: FINAL ARRIVAL MRS',
          reportingPeriod: reportingPeriodLabel,
          records: finalMrs
        })
    },
    {
      label: '4. Mill Inspection',
      count: millInsp.length,
      sub: `${formatQuantityMT(millInsp.reduce((s, m) => s + m.receivedMt, 0), 1)} MT`,
      onClick: () =>
        onOpenDrillDown({
          type: 'moisture_detail',
          title: 'STAGE 4: MILL INSPECTION LOTS',
          reportingPeriod: reportingPeriodLabel,
          records: millInsp
        })
    },
    {
      label: '5. Payment',
      count: payOps.length,
      sub: formatCurrencyINR(kpis.paymentMade, financialUnit),
      onClick: () =>
        onOpenDrillDown({
          type: 'payment_vouchers',
          title: 'STAGE 5: PAYMENT VOUCHERS',
          reportingPeriod: reportingPeriodLabel,
          vouchers: payOps
        })
    },
    {
      label: '6. Settlement',
      count: settlements.length,
      sub: formatCurrencyINR(settlements.reduce((s, st) => s + st.netPayableAmt, 0), financialUnit),
      onClick: () =>
        onOpenDrillDown({
          type: 'settlement_mrs',
          title: 'STAGE 6: SETTLED MRS',
          reportingPeriod: reportingPeriodLabel,
          records: settlements
        })
    }
  ];

  const actionCards = [
    {
      label: 'Overdue Purchase Orders',
      count: formatCount(kpis.overdueCount),
      detail: `${formatQuantityMT(kpis.overdueMt)} MT`,
      tone: 'text-[#DC2626]',
      onClick: () =>
        onOpenDrillDown({
          type: 'transactions',
          title: 'OVERDUE PURCHASE ORDERS',
          reportingPeriod: reportingPeriodLabel,
          records: kpis.overdueTxns
        })
    },
    {
      label: 'Pending Arrival',
      count: formatCount(actionPending.pendingArrivalTxns.length),
      detail: `${formatQuantityMT(actionPending.pendingArrivalMt)} MT`,
      tone: 'text-[#D69E18]',
      onClick: () =>
        onOpenDrillDown({
          type: 'transactions',
          title: 'PENDING ARRIVAL — OPEN PO BALANCES',
          reportingPeriod: reportingPeriodLabel,
          records: actionPending.pendingArrivalTxns
        })
    },
    {
      label: 'Pending Inspection',
      count: formatCount(actionPending.pendingInspMrs.length),
      detail: `${formatCount(tempArrivals.filter(t => !t.isPromoted).length)} In-Transit`,
      tone: 'text-[#D69E18]',
      onClick: () =>
        onOpenDrillDown({
          type: 'final_arrivals',
          title: 'PENDING MILL INSPECTION — ELIGIBLE MRS',
          reportingPeriod: reportingPeriodLabel,
          records: actionPending.pendingInspMrs
        })
    },
    {
      label: 'Pending Advance',
      count: formatCount(actionPending.unpaidAdvMrs.length),
      detail: formatCurrencyINR(actionPending.unpaidAdvAmt, financialUnit),
      tone: 'text-[#D94B5A]',
      onClick: () =>
        onOpenDrillDown({
          type: 'advance_mrs',
          title: 'PENDING ADVANCE ELIGIBLE MRS',
          reportingPeriod: reportingPeriodLabel,
          records: actionPending.unpaidAdvMrs
        })
    },
    {
      label: 'Pending Payment',
      count: formatCount(actionPending.unpaidPayVouchers.length),
      detail: formatCurrencyINR(actionPending.unpaidPayAmt, financialUnit),
      tone: 'text-[#D69E18]',
      onClick: () =>
        onOpenDrillDown({
          type: 'payment_vouchers',
          title: 'PENDING PAYMENT VOUCHERS',
          reportingPeriod: reportingPeriodLabel,
          vouchers: actionPending.unpaidPayVouchers
        })
    },
    {
      label: 'Pending Settlement',
      count: formatCount(actionPending.pendingSettInsp.length),
      detail: 'Unsettled Inspected MRs',
      tone: 'text-[#D94B5A]',
      onClick: () =>
        onOpenDrillDown({
          type: 'moisture_detail',
          title: 'PENDING SETTLEMENT — UNSETTLED INSPECTIONS',
          reportingPeriod: reportingPeriodLabel,
          records: actionPending.pendingSettInsp
        })
    },
    {
      label: 'Unresolved Mismatch',
      count: formatCount(actionPending.exceptions.length),
      detail: 'Audit Exceptions',
      tone: 'text-[#DC2626]',
      onClick: () =>
        onOpenDrillDown({
          type: 'audit_exceptions',
          title: 'UNRESOLVED MISMATCH & AUDIT EXCEPTIONS',
          reportingPeriod: reportingPeriodLabel,
          records: actionPending.exceptions
        })
    }
  ];


  return (
    <div className="space-y-4">
      {/* ROW 1 — PROCUREMENT KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {row1Cards.map(card => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              className="bg-[#FFFFFF] border border-[#E5E7EB] hover:border-[#D94B5A] rounded-xl p-3.5 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#64748B] truncate">{card.label}</span>
                <span className={`p-1.5 rounded-lg shrink-0 ${card.accent}`}>
                  <Icon className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="text-[22px] font-bold text-[#171717] tabular-nums leading-tight truncate">
                {card.value}
              </div>
              <div className="text-[11px] text-[#64748B] tabular-nums truncate">{card.sub}</div>
            </button>
          );
        })}
      </div>

      {/* ROW 2 — FINANCIAL KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {row2Cards.map(card => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              className="bg-[#FFFFFF] border border-[#E5E7EB] hover:border-[#D94B5A] rounded-xl p-3.5 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#64748B] truncate">{card.label}</span>
                <span className={`p-1.5 rounded-lg shrink-0 ${card.accent}`}>
                  <Icon className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="text-[22px] font-bold text-[#171717] tabular-nums leading-tight truncate">
                {card.value}
              </div>
              <div className="text-[11px] text-[#64748B] tabular-nums truncate">{card.sub}</div>
            </button>
          );
        })}
      </div>

      {/* ROW 3 — MONTHLY PURCHASE VS RECEIVED + PROCUREMENT COMPLETION */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        <div className="lg:col-span-2">
          <GroupedVerticalColumnChart
            title="Monthly Purchase vs Received Quantity (MT)"
            data={monthlyProcurement}
            xKey="monthLabel"
            series={[
              { dataKey: 'purchaseMt', label: 'Purchase MT', color: '#D94B5A' },
              { dataKey: 'receivedMt', label: 'Received MT', color: '#D69E18' }
            ]}
            valueFormatter={(v) => `${formatQuantityMT(v)} MT`}
            yAxisFormatter={(v) => `${v} MT`}
            onCategoryClick={(row) =>
              onOpenDrillDown({
                type: 'transactions',
                title: `${row.monthLabel} — MONTHLY PROCUREMENT DETAILS`,
                reportingPeriod: row.monthLabel,
                records: row.transactions || []
              })
            }
          />
        </div>
        <div>
          <HalfDoughnutProgress
            title="Procurement Completion"
            percentage={procurementCompletionPct}
            primaryLabel="Received MT"
            primaryValue={`${formatQuantityMT(kpis.receivedQty)} MT`}
            secondaryLabel="Outstanding MT"
            secondaryValue={`${formatQuantityMT(kpis.pendingMt)} MT`}
            onClick={() =>
              onOpenDrillDown({
                type: 'transactions',
                title: 'OUTSTANDING PO BALANCES',
                reportingPeriod: reportingPeriodLabel,
                records: actionPending.pendingArrivalTxns
              })
            }
          />
        </div>
      </div>

      {/* ROW 4 — MASTER BROKER PURCHASE CONTRIBUTION + AREA TREEMAP */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        <div className="lg:col-span-2">
          <MasterBrokerRankingChart
            data={brokerContribution}
            financialUnit={financialUnit}
            onBrokerSelect={(row, metric) =>
              onOpenDrillDown({
                type: 'broker_contribution',
                title: `${row.brokerName} — PURCHASE CONTRIBUTION DETAILS`,
                reportingPeriod: reportingPeriodLabel,
                row,
                selectedMetricLabel:
                  metric === 'valueContributionPct'
                    ? 'Value Contribution %'
                    : metric === 'receivedContributionPct'
                      ? 'Received Contribution %'
                      : 'Quantity Contribution %'
              })
            }
          />
        </div>
        <div>
          <AreaTreemapChart
            title="Area Wise Purchase Contribution"
            items={areaContribution}
            valueFormatter={(v) => formatCurrencyINR(v, financialUnit)}
            height={360}
            onItemClick={(item) =>
              onOpenDrillDown({
                type: 'transactions',
                title: `${item.name} — AREA PURCHASE TRANSACTIONS`,
                reportingPeriod: reportingPeriodLabel,
                records: item.payload?.transactions || []
              })
            }
          />
        </div>
      </div>

      {/* ROW 5 — PAYMENT VS OUTSTANDING + DEDUCTION CATEGORY BREAKDOWN */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        <GroupedVerticalColumnChart
          title="Payment vs Outstanding"
          data={monthlyPayments}
          xKey="monthLabel"
          stacked
          series={[
            { dataKey: 'paid', label: 'Payment Made', color: '#16A34A' },
            { dataKey: 'outstanding', label: 'Outstanding Payable', color: '#D94B5A' }
          ]}
          valueFormatter={(v) => formatCurrencyINR(v, financialUnit)}
          yAxisFormatter={(v) => formatAxisCurrencyINR(v, financialUnit)}
          onCategoryClick={(row) =>
            onOpenDrillDown({
              type: 'payment_vouchers',
              title: `${row.monthLabel} — PAYMENT VOUCHERS`,
              reportingPeriod: row.monthLabel,
              vouchers: row.vouchers || []
            })
          }
        />

        <ModernDoughnutChart
          title="Deduction Category Analysis"
          slices={deductionBreakdown}
          centerValue={formatCurrencyINR(kpis.totalDeduction, financialUnit)}
          centerLabel="Total Deductions"
          valueFormatter={(v) => formatCurrencyINR(v, financialUnit)}
          onSliceClick={(slice) => {
            if (slice.name.includes('Moisture')) {
              onOpenDrillDown({
                type: 'moisture_detail',
                title: 'MOISTURE DEDUCTION DETAILS',
                reportingPeriod: reportingPeriodLabel,
                records: millInsp.filter(m => Number(m.moistureDeductionAmt || 0) > 0),
                initialMode: 'deduction'
              });
            } else if (slice.name.includes('Grade Down')) {
              onOpenDrillDown({
                type: 'grade_down_detail',
                title: 'GRADE DOWN DEDUCTION DETAILS',
                reportingPeriod: reportingPeriodLabel,
                records: millInsp,
                initialMode: 'affected'
              });
            } else if (slice.name.includes('Weight') || slice.name.includes('Rate')) {
              onOpenDrillDown({
                type: 'short_excess',
                title: `${slice.name.toUpperCase()} — PO DETAILS`,
                reportingPeriod: reportingPeriodLabel,
                records: shortExcess.filter(s => s.deductionAmount > 0)
              });
            } else {
              onOpenDrillDown({
                type: 'quality_param_detail',
                title: 'QUALITY DEDUCTION DETAILS',
                reportingPeriod: reportingPeriodLabel,
                param: 'consolidated',
                records: millInsp.filter(m => Number(m.totalDeductionAmt || 0) > 0)
              });
            }
          }}
        />
      </div>

      {/* ROW 6 — PROCUREMENT LIFECYCLE */}
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-4 space-y-3">
        <h3 className="text-[14px] font-bold text-[#171717] uppercase tracking-tight">
          Procurement Lifecycle
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {lifecycleStages.map((st, idx) => (
            <button
              key={st.label}
              type="button"
              onClick={st.onClick}
              className="relative bg-[#FFFCFB] hover:bg-[#FDE7E6] border border-[#E5E7EB] hover:border-[#D94B5A] rounded-xl p-3 text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-bold text-[#171717]">{st.label}</span>
                {idx < lifecycleStages.length - 1 && (
                  <ArrowRight className="w-3.5 h-3.5 text-[#64748B] hidden xl:block" />
                )}
              </div>
              <div className="text-xl font-bold text-[#D94B5A] tabular-nums mt-1">
                {formatCount(st.count)}
              </div>
              <div className="text-[11px] text-[#64748B] tabular-nums truncate mt-0.5">{st.sub}</div>
            </button>
          ))}
        </div>
      </div>

      {/* ROW 7 — ACTION REQUIRED */}
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-4 space-y-3">
        <h3 className="text-[14px] font-bold text-[#171717] uppercase tracking-tight">
          Action Required
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2.5">
          {actionCards.map(ac => (
            <button
              key={ac.label}
              type="button"
              onClick={ac.onClick}
              className="bg-[#FFFCFB] hover:bg-[#FFF2CC] border border-[#E5E7EB] hover:border-[#F5B942] rounded-xl p-3 text-left transition-colors cursor-pointer"
            >
              <div className="text-[11px] font-semibold text-[#64748B] truncate">{ac.label}</div>
              <div className={`text-xl font-bold tabular-nums mt-1 ${ac.tone}`}>{ac.count}</div>
              <div className="text-[11px] text-[#262626] tabular-nums truncate mt-0.5">{ac.detail}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
