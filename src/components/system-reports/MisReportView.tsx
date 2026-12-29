import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardCheck,
  Clock,
  Droplets,
  IndianRupee,
  Layers,
  LayoutDashboard,
  Scale
} from 'lucide-react';
import {
  FinancialUnit,
  ReportExportColumn,
  SystemReportDataset,
  formatCount,
  formatCurrencyINR,
  formatMonthLabel,
  formatPercent,
  formatQuantityMT,
  isDirectBrokerName,
  resolveConsolidatedBrokerBucket
} from '../../services/systemReportEngine';
import { EnterpriseDataTable, EnterpriseTableColumn } from './EnterpriseDataTable';
import { DrillDownNode } from './EnterpriseDrillDownModal';
import { ActiveReportExportPayload } from './ExecutiveOverviewView';

interface MisReportViewProps {
  dataset: SystemReportDataset;
  financialUnit: FinancialUnit;
  reportingPeriodLabel: string;
  onOpenDrillDown: (node: DrillDownNode) => void;
  onExportReady: (payload: ActiveReportExportPayload) => void;
}

type MisSectionId =
  | 'executive_mis'
  | 'procurement_mis'
  | 'arrival_insp_mis'
  | 'quality_mis'
  | 'financial_mis'
  | 'claims_mis'
  | 'dimension_mis';

type MisDimension = 'master_broker' | 'supplier' | 'area' | 'agency' | 'grade' | 'month';

const EPS = 0.001;
const isTxnOpen = (t: SystemReportDataset['filtered'][number]) => !t.isClosed && t.saudaStatus !== 'COMPLETED';

export const MisReportView: React.FC<MisReportViewProps> = ({
  dataset,
  financialUnit,
  reportingPeriodLabel,
  onOpenDrillDown,
  onExportReady
}) => {
  const [activeSection, setActiveSection] = useState<MisSectionId>('executive_mis');
  const [dimension, setDimension] = useState<MisDimension>('master_broker');

  const txns = dataset.filtered || [];
  const payOps = dataset.filteredPaymentOperations || [];
  const millInsp = dataset.filteredMillInspections || [];
  const finalMrs = dataset.filteredFinalArrivalMrs || [];
  const tempArrivals = dataset.filteredTemporaryArrivals || [];
  const shortExcess = dataset.filteredShortExcessItems || [];
  const advanceMrs = dataset.filteredAdvanceEligibleMrs || [];
  const apmcDetails = dataset.filteredApmcDetails || [];
  const deliveryClaims = dataset.filteredDeliveryClaims || [];
  const settlements = dataset.filteredSettlementRegister || [];
  const auditExceptions = dataset.filteredAuditExceptions || [];

  const mainBrokerByUpper = useMemo(() => {
    const map = new Map<string, string>();
    if (dataset.brokerGroupMap) {
      Object.values(dataset.brokerGroupMap).forEach(entry => {
        const clean = String(entry?.mainBroker || '').trim();
        if (clean && !isDirectBrokerName(clean) && clean.toUpperCase() !== 'NO BROKER') {
          map.set(clean.toUpperCase(), clean);
        }
      });
    }
    return map;
  }, [dataset.brokerGroupMap]);

  const getMasterBroker = (rawBroker?: string, rawIndBroker?: string, rawSupplier?: string) =>
    resolveConsolidatedBrokerBucket({
      broker: rawBroker,
      individualBroker: rawIndBroker,
      supplier: rawSupplier,
      mainBrokerByUpper,
      groupMode: 'master'
    }).name;

  // Overall authoritative summary across all modules
  const overview = useMemo(() => {
    const poSet = new Set<string>();
    const saudaSet = new Set<string>();
    let openPos = 0;
    let closedPos = 0;
    let overdueOpenPos = 0;
    let contractMt = 0;
    let receivedMt = 0;
    let openPendingMt = 0;
    let excessMt = 0;
    let shortClosedMt = 0;
    let overdueOpenMt = 0;
    let purchaseValue = 0;

    txns.forEach(t => {
      if (t.poNo && t.poNo !== '-' && t.poNo !== 'Pending P.O.') poSet.add(t.poNo.trim().toUpperCase());
      if (t.saudaNo && t.saudaNo !== '-') saudaSet.add(t.saudaNo.trim().toUpperCase());
      const open = isTxnOpen(t);
      const qty = Number(t.quantityMT || 0);
      const arr = Number(t.arrivedWeightMT || 0);
      contractMt += qty;
      receivedMt += arr;
      purchaseValue += Number(t.grossPurchaseValue || 0);

      if (open) {
        openPos += 1;
        const pend = Math.max(0, Number(t.pendingWeightMT || 0));
        openPendingMt += pend;
        if (t.isDelayed) {
          overdueOpenPos += 1;
          overdueOpenMt += pend;
        }
      } else {
        closedPos += 1;
        if (qty > arr + EPS) shortClosedMt += qty - arr;
      }
      if (arr > qty + EPS) excessMt += arr - qty;
    });

    const tempPending = tempArrivals.filter(t => !t.isPromoted);
    const pendingInsp = finalMrs.filter(f => !f.hasMillInspection);
    const finalArrMt = finalMrs.reduce((s, f) => s + Number(f.receivedMt || 0), 0);
    const inspMt = millInsp.reduce((s, m) => s + Number(m.receivedMt || 0), 0);
    const avgMoisture = millInsp.length > 0
      ? millInsp.reduce((s, m) => s + Number(m.actualMoisture || 0), 0) / millInsp.length
      : 0;
    const highMoistureCount = millInsp.filter(m => Number(m.excessMoisture || 0) > 0).length;
    const gradeDownCount = millInsp.filter(m => Number(m.gradeDownPct || 0) > 0).length;
    const inspDedAmt = millInsp.reduce((s, m) => s + Number(m.totalDeductionAmt || 0), 0);

    const payableAmt = payOps.reduce((s, p) => s + Number(p.payableAmount || 0), 0);
    const paidAmt = payOps.reduce((s, p) => s + Number(p.paidAmount || 0), 0);
    const outstandingPayAmt = Math.max(0, payableAmt - paidAmt);
    const premiumAmt = payOps.reduce((s, p) => s + Number(p.premiumAmount || 0), 0);
    const advEligibleAmt = advanceMrs.reduce((s, a) => s + Number(a.eligibleAdvanceAmt || 0), 0);
    const advPaidAmt = advanceMrs.reduce((s, a) => s + Number(a.paidAdvanceAmt || 0), 0);
    const advPendingAmt = advanceMrs.reduce((s, a) => s + Number(a.pendingAdvanceAmt || 0), 0);

    const seDedAmt = shortExcess.reduce((s, r) => s + Number(r.deductionAmount || 0), 0);
    const deliveryClaimAmt = deliveryClaims.reduce((s, d) => s + Number(d.claimAmt || 0), 0);
    const apmcDiffAmt = apmcDetails.reduce((s, a) => s + Number(a.apmcDiff || 0), 0);
    const settledNetAmt = settlements.reduce((s, r) => s + Number(r.netPayableAmt || 0), 0);
    const settledDedAmt = settlements.reduce((s, r) => s + Number(r.totalDeductionAmt || 0), 0);

    return {
      poCount: poSet.size || txns.length,
      saudaCount: saudaSet.size,
      openPos,
      closedPos,
      overdueOpenPos,
      contractMt,
      receivedMt,
      openPendingMt,
      excessMt,
      shortClosedMt,
      overdueOpenMt,
      purchaseValue,
      weightedRate: contractMt > 0 ? purchaseValue / (contractMt * 10) : 0,
      tempTotal: tempArrivals.length,
      tempPendingCount: tempPending.length,
      tempPendingMt: tempPending.reduce((s, t) => s + Number(t.weightMt || 0), 0),
      finalMrCount: finalMrs.length,
      finalArrMt,
      pendingInspCount: pendingInsp.length,
      inspCount: millInsp.length,
      inspMt,
      avgMoisture,
      highMoistureCount,
      gradeDownCount,
      inspDedAmt,
      payableAmt,
      paidAmt,
      outstandingPayAmt,
      premiumAmt,
      advEligibleAmt,
      advPaidAmt,
      advPendingAmt,
      seDedAmt,
      deliveryClaimAmt,
      apmcDiffAmt,
      settledCount: settlements.length,
      settledNetAmt,
      settledDedAmt,
      unsettledInspCount: millInsp.filter(m => !m.hasSettlement).length,
      exceptionCount: auditExceptions.length,
      completionPct: contractMt > 0 ? (receivedMt / contractMt) * 100 : 0,
      effectiveCost: Math.max(0, purchaseValue + premiumAmt - (inspDedAmt + seDedAmt))
    };
  }, [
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
    auditExceptions
  ]);

  // 1. EXECUTIVE MIS — Structured cross-module summary rows
  interface ExecutiveMisRow {
    id: string;
    module: string;
    metric: string;
    countLabel: string;
    qtyMt: number | null;
    amount: number | null;
    shareOrPct: string;
    remarks: string;
    action?: () => void;
  }

  const executiveMisRows: ExecutiveMisRow[] = useMemo(
    () => [
      {
        id: 'proc_contract',
        module: 'Procurement',
        metric: 'Total Contracted Sauda / POs',
        countLabel: `${formatCount(overview.poCount)} POs (${formatCount(overview.saudaCount)} Saudas)`,
        qtyMt: overview.contractMt,
        amount: overview.purchaseValue,
        shareOrPct: `Avg ${formatCurrencyINR(overview.weightedRate, 'INR')}/Qtl`,
        remarks: `${formatCount(overview.openPos)} Open · ${formatCount(overview.closedPos)} Closed`,
        action: () =>
          onOpenDrillDown({
            type: 'transactions',
            title: 'MIS — ALL PURCHASE ORDERS',
            reportingPeriod: reportingPeriodLabel,
            records: txns
          })
      },
      {
        id: 'proc_received',
        module: 'Procurement',
        metric: 'Total Received Quantity',
        countLabel: `${formatCount(overview.finalMrCount)} Final MRs`,
        qtyMt: overview.receivedMt,
        amount: null,
        shareOrPct: formatPercent(overview.completionPct),
        remarks: 'Cumulative received across POs',
        action: () =>
          onOpenDrillDown({
            type: 'final_arrivals',
            title: 'MIS — FINAL ARRIVAL MRs',
            reportingPeriod: reportingPeriodLabel,
            records: finalMrs
          })
      },
      {
        id: 'proc_open_pending',
        module: 'Procurement',
        metric: 'Open PO Pending Balance',
        countLabel: `${formatCount(overview.openPos)} Open POs`,
        qtyMt: overview.openPendingMt,
        amount: null,
        shareOrPct: `${formatCount(overview.overdueOpenPos)} Overdue`,
        remarks: 'Closed POs excluded from pending',
        action: () =>
          onOpenDrillDown({
            type: 'transactions',
            title: 'MIS — OPEN PO PENDING BALANCES',
            reportingPeriod: reportingPeriodLabel,
            records: txns.filter(isTxnOpen),
            viewMode: 'pending_po'
          })
      },
      {
        id: 'proc_excess',
        module: 'Procurement',
        metric: 'Excess Received Quantity',
        countLabel: `${formatCount(txns.filter(t => Number(t.arrivedWeightMT || 0) - Number(t.quantityMT || 0) > EPS).length)} POs`,
        qtyMt: overview.excessMt,
        amount: null,
        shareOrPct: overview.contractMt > 0 ? formatPercent((overview.excessMt / overview.contractMt) * 100) : '0.0%',
        remarks: 'Received above contract MT'
      },
      {
        id: 'proc_short_closed',
        module: 'Procurement',
        metric: 'Closed Shortfall Quantity',
        countLabel: `${formatCount(txns.filter(t => !isTxnOpen(t) && Number(t.quantityMT || 0) - Number(t.arrivedWeightMT || 0) > EPS).length)} POs`,
        qtyMt: overview.shortClosedMt,
        amount: null,
        shareOrPct: overview.contractMt > 0 ? formatPercent((overview.shortClosedMt / overview.contractMt) * 100) : '0.0%',
        remarks: 'Closed short — will not receive again'
      },
      {
        id: 'arr_temp',
        module: 'Arrival',
        metric: 'Temporary Arrivals (In-Transit)',
        countLabel: `${formatCount(overview.tempPendingCount)} Pending / ${formatCount(overview.tempTotal)} Total`,
        qtyMt: overview.tempPendingMt,
        amount: null,
        shareOrPct: overview.tempTotal > 0 ? formatPercent((overview.tempPendingCount / overview.tempTotal) * 100) : '0.0%',
        remarks: 'Not yet promoted to Final Arrival'
      },
      {
        id: 'insp_status',
        module: 'Inspection',
        metric: 'Mill Inspection Coverage',
        countLabel: `${formatCount(overview.inspCount)} Inspected · ${formatCount(overview.pendingInspCount)} Pending`,
        qtyMt: overview.inspMt,
        amount: overview.inspDedAmt,
        shareOrPct: `Avg Moist. ${overview.avgMoisture.toFixed(2)}%`,
        remarks: `${formatCount(overview.highMoistureCount)} High Moisture · ${formatCount(overview.gradeDownCount)} Grade Down`,
        action: () =>
          onOpenDrillDown({
            type: 'moisture_detail',
            title: 'MIS — MILL INSPECTION RECORDS',
            reportingPeriod: reportingPeriodLabel,
            records: millInsp
          })
      },
      {
        id: 'fin_payable',
        module: 'Financial',
        metric: 'Payable Amount',
        countLabel: `${formatCount(payOps.length)} Vouchers`,
        qtyMt: null,
        amount: overview.payableAmt,
        shareOrPct: '100.0%',
        remarks: 'Total payment obligation',
        action: () =>
          onOpenDrillDown({
            type: 'payment_vouchers',
            title: 'MIS — PAYMENT VOUCHERS',
            reportingPeriod: reportingPeriodLabel,
            vouchers: payOps
          })
      },
      {
        id: 'fin_paid',
        module: 'Financial',
        metric: 'Payment Disbursed',
        countLabel: `${formatCount(payOps.filter(p => Number(p.paidAmount || 0) > 0).length)} Paid`,
        qtyMt: null,
        amount: overview.paidAmt,
        shareOrPct: overview.payableAmt > 0 ? formatPercent((overview.paidAmt / overview.payableAmt) * 100) : '0.0%',
        remarks: 'Disbursed to suppliers'
      },
      {
        id: 'fin_out',
        module: 'Financial',
        metric: 'Outstanding Payable',
        countLabel: `${formatCount(payOps.filter(p => p.payableAmount - p.paidAmount > 1).length)} Unpaid`,
        qtyMt: null,
        amount: overview.outstandingPayAmt,
        shareOrPct: overview.payableAmt > 0 ? formatPercent((overview.outstandingPayAmt / overview.payableAmt) * 100) : '0.0%',
        remarks: 'Balance payable to suppliers'
      },
      {
        id: 'fin_adv',
        module: 'Financial',
        metric: 'Advance Payment Status',
        countLabel: `${formatCount(advanceMrs.length)} Eligible MRs`,
        qtyMt: null,
        amount: overview.advPendingAmt,
        shareOrPct: `Paid ${formatCurrencyINR(overview.advPaidAmt, financialUnit)}`,
        remarks: `Eligible ${formatCurrencyINR(overview.advEligibleAmt, financialUnit)}`
      },
      {
        id: 'fin_prem',
        module: 'Financial',
        metric: 'Total Quality / Grade Premium',
        countLabel: `${formatCount(payOps.filter(p => Number(p.premiumAmount || 0) > 0).length)} Vouchers`,
        qtyMt: null,
        amount: overview.premiumAmt,
        shareOrPct: overview.purchaseValue > 0 ? formatPercent((overview.premiumAmt / overview.purchaseValue) * 100) : '0.0%',
        remarks: 'Added to base purchase cost'
      },
      {
        id: 'ded_se',
        module: 'Claims & Ded.',
        metric: 'Short & Excess Deductions',
        countLabel: `${formatCount(shortExcess.length)} POs`,
        qtyMt: null,
        amount: overview.seDedAmt,
        shareOrPct: overview.purchaseValue > 0 ? formatPercent((overview.seDedAmt / overview.purchaseValue) * 100) : '0.0%',
        remarks: 'Weight & rate variation deductions'
      },
      {
        id: 'ded_del',
        module: 'Claims & Ded.',
        metric: 'Delivery Claims & Detention',
        countLabel: `${formatCount(deliveryClaims.filter(d => d.isDelayed).length)} Delayed MRs`,
        qtyMt: null,
        amount: overview.deliveryClaimAmt,
        shareOrPct: `${formatCount(deliveryClaims.length)} Total MRs`,
        remarks: 'Delayed delivery claim amount'
      },
      {
        id: 'ded_apmc',
        module: 'Claims & Ded.',
        metric: 'APMC Variance (Challan vs Actual)',
        countLabel: `${formatCount(apmcDetails.length)} MRs`,
        qtyMt: null,
        amount: overview.apmcDiffAmt,
        shareOrPct: 'Net Difference',
        remarks: 'APMC fee reconciliation'
      },
      {
        id: 'sett_reg',
        module: 'Settlement',
        metric: 'Settlement Register',
        countLabel: `${formatCount(overview.settledCount)} Settled · ${formatCount(overview.unsettledInspCount)} Pending`,
        qtyMt: null,
        amount: overview.settledNetAmt,
        shareOrPct: `Ded. ${formatCurrencyINR(overview.settledDedAmt, financialUnit)}`,
        remarks: `${formatCount(overview.exceptionCount)} Audit Exceptions`,
        action: () =>
          onOpenDrillDown({
            type: 'settlement_mrs',
            title: 'MIS — SETTLEMENT REGISTER',
            reportingPeriod: reportingPeriodLabel,
            records: settlements
          })
      }
    ],
    [
      overview,
      txns,
      finalMrs,
      millInsp,
      payOps,
      advanceMrs,
      shortExcess,
      deliveryClaims,
      apmcDetails,
      settlements,
      financialUnit,
      onOpenDrillDown,
      reportingPeriodLabel
    ]
  );

  // 2. PROCUREMENT & PENDING MIS (Master Broker wise Open vs Closed vs Overdue)
  interface ProcurementMisRow {
    key: string;
    broker: string;
    totalPos: number;
    openPos: number;
    overduePos: number;
    closedPos: number;
    contractMt: number;
    receivedMt: number;
    openPendingMt: number;
    overdueMt: number;
    excessMt: number;
    shortClosedMt: number;
    completionPct: number;
    txns: SystemReportDataset['filtered'];
    openTxns: SystemReportDataset['filtered'];
  }

  const procurementMisRows: ProcurementMisRow[] = useMemo(() => {
    const map = new Map<string, ProcurementMisRow>();
    txns.forEach(t => {
      const name = getMasterBroker(t.broker, t.individualBroker, t.supplier);
      const key = name.toUpperCase();
      if (!map.has(key)) {
        map.set(key, {
          key,
          broker: name,
          totalPos: 0,
          openPos: 0,
          overduePos: 0,
          closedPos: 0,
          contractMt: 0,
          receivedMt: 0,
          openPendingMt: 0,
          overdueMt: 0,
          excessMt: 0,
          shortClosedMt: 0,
          completionPct: 0,
          txns: [],
          openTxns: []
        });
      }
      const r = map.get(key)!;
      const open = isTxnOpen(t);
      const qty = Number(t.quantityMT || 0);
      const arr = Number(t.arrivedWeightMT || 0);
      r.totalPos += 1;
      r.contractMt += qty;
      r.receivedMt += arr;
      r.txns.push(t);
      if (open) {
        const pend = Math.max(0, Number(t.pendingWeightMT || 0));
        r.openPos += 1;
        r.openPendingMt += pend;
        r.openTxns.push(t);
        if (t.isDelayed) {
          r.overduePos += 1;
          r.overdueMt += pend;
        }
      } else {
        r.closedPos += 1;
        if (qty > arr + EPS) r.shortClosedMt += qty - arr;
      }
      if (arr > qty + EPS) r.excessMt += arr - qty;
    });
    return Array.from(map.values())
      .map(r => ({ ...r, completionPct: r.contractMt > 0 ? (r.receivedMt / r.contractMt) * 100 : 0 }))
      .sort((a, z) => z.openPendingMt - a.openPendingMt || z.contractMt - a.contractMt);
  }, [txns, mainBrokerByUpper]);

  // 3. ARRIVAL & INSPECTION MIS
  interface ArrivalInspMisRow {
    key: string;
    broker: string;
    tempCount: number;
    tempPendingCount: number;
    tempMt: number;
    finalMrCount: number;
    finalMt: number;
    inspCount: number;
    pendingInspCount: number;
    inspMt: number;
    varianceMt: number;
    inspCoveragePct: number;
  }

  const arrivalInspMisRows: ArrivalInspMisRow[] = useMemo(() => {
    const map = new Map<string, ArrivalInspMisRow>();
    const ensure = (name: string) => {
      const k = name.toUpperCase();
      if (!map.has(k)) {
        map.set(k, {
          key: k,
          broker: name,
          tempCount: 0,
          tempPendingCount: 0,
          tempMt: 0,
          finalMrCount: 0,
          finalMt: 0,
          inspCount: 0,
          pendingInspCount: 0,
          inspMt: 0,
          varianceMt: 0,
          inspCoveragePct: 0
        });
      }
      return map.get(k)!;
    };

    tempArrivals.forEach(t => {
      const r = ensure(getMasterBroker(t.broker, t.individualBroker, t.supplier));
      r.tempCount += 1;
      if (!t.isPromoted) r.tempPendingCount += 1;
      r.tempMt += Number(t.weightMt || 0);
    });
    finalMrs.forEach(f => {
      const r = ensure(getMasterBroker(f.broker, f.individualBroker, f.supplier));
      r.finalMrCount += 1;
      r.finalMt += Number(f.receivedMt || 0);
      if (!f.hasMillInspection) r.pendingInspCount += 1;
    });
    millInsp.forEach(m => {
      const r = ensure(getMasterBroker(m.broker, m.individualBroker, m.supplier));
      r.inspCount += 1;
      r.inspMt += Number(m.receivedMt || 0);
    });

    return Array.from(map.values())
      .map(r => ({
        ...r,
        varianceMt: r.inspMt - r.finalMt,
        inspCoveragePct: r.finalMrCount > 0 ? (r.inspCount / r.finalMrCount) * 100 : 0
      }))
      .sort((a, z) => z.finalMt - a.finalMt || z.tempMt - a.tempMt);
  }, [tempArrivals, finalMrs, millInsp, mainBrokerByUpper]);

  // 4. QUALITY & MOISTURE MIS
  interface QualityMisRow {
    key: string;
    broker: string;
    mrCount: number;
    receivedMt: number;
    avgMoisture: number;
    excessMoistureMrs: number;
    gradeDownMrs: number;
    avgDust: number;
    avgNcv: number;
    hcrKg: number;
    totalDedAmt: number;
    records: typeof millInsp;
  }

  const qualityMisRows: QualityMisRow[] = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        broker: string;
        mrCount: number;
        receivedMt: number;
        moistSum: number;
        dustSum: number;
        ncvSum: number;
        excessMoistureMrs: number;
        gradeDownMrs: number;
        hcrKg: number;
        totalDedAmt: number;
        records: typeof millInsp;
      }
    >();
    millInsp.forEach(m => {
      const name = getMasterBroker(m.broker, m.individualBroker, m.supplier);
      const key = name.toUpperCase();
      if (!map.has(key)) {
        map.set(key, {
          key,
          broker: name,
          mrCount: 0,
          receivedMt: 0,
          moistSum: 0,
          dustSum: 0,
          ncvSum: 0,
          excessMoistureMrs: 0,
          gradeDownMrs: 0,
          hcrKg: 0,
          totalDedAmt: 0,
          records: []
        });
      }
      const r = map.get(key)!;
      r.mrCount += 1;
      r.receivedMt += Number(m.receivedMt || 0);
      r.moistSum += Number(m.actualMoisture || 0);
      r.dustSum += Number(m.dustPct || 0);
      r.ncvSum += Number(m.ncvPct || 0);
      if (Number(m.excessMoisture || 0) > 0) r.excessMoistureMrs += 1;
      if (Number(m.gradeDownPct || 0) > 0) r.gradeDownMrs += 1;
      r.hcrKg += Number(m.habijabiChattaRopeKg || 0);
      r.totalDedAmt += Number(m.totalDeductionAmt || 0);
      r.records.push(m);
    });
    return Array.from(map.values())
      .map(r => ({
        key: r.key,
        broker: r.broker,
        mrCount: r.mrCount,
        receivedMt: r.receivedMt,
        avgMoisture: r.mrCount > 0 ? r.moistSum / r.mrCount : 0,
        excessMoistureMrs: r.excessMoistureMrs,
        gradeDownMrs: r.gradeDownMrs,
        avgDust: r.mrCount > 0 ? r.dustSum / r.mrCount : 0,
        avgNcv: r.mrCount > 0 ? r.ncvSum / r.mrCount : 0,
        hcrKg: r.hcrKg,
        totalDedAmt: r.totalDedAmt,
        records: r.records
      }))
      .sort((a, z) => z.totalDedAmt - a.totalDedAmt || z.receivedMt - a.receivedMt);
  }, [millInsp, mainBrokerByUpper]);

  // 5. FINANCIAL & PAYMENT MIS
  interface FinancialMisRow {
    key: string;
    broker: string;
    vouchers: number;
    payableAmt: number;
    advancePaidAmt: number;
    paidAmt: number;
    outstandingAmt: number;
    premiumAmt: number;
    deductionAmt: number;
    paidPct: number;
    voucherRows: typeof payOps;
  }

  const financialMisRows: FinancialMisRow[] = useMemo(() => {
    const map = new Map<string, FinancialMisRow>();
    payOps.forEach(p => {
      const name = getMasterBroker(p.broker, p.individualBroker, p.supplier);
      const key = name.toUpperCase();
      if (!map.has(key)) {
        map.set(key, {
          key,
          broker: name,
          vouchers: 0,
          payableAmt: 0,
          advancePaidAmt: 0,
          paidAmt: 0,
          outstandingAmt: 0,
          premiumAmt: 0,
          deductionAmt: 0,
          paidPct: 0,
          voucherRows: []
        });
      }
      const r = map.get(key)!;
      r.vouchers += 1;
      r.payableAmt += Number(p.payableAmount || 0);
      r.advancePaidAmt += Number(p.advancePaidAmt || 0);
      r.paidAmt += Number(p.paidAmount || 0);
      r.outstandingAmt += Math.max(0, Number(p.payableAmount || 0) - Number(p.paidAmount || 0));
      r.premiumAmt += Number(p.premiumAmount || 0);
      r.deductionAmt += Number(p.deductionAmount || 0);
      r.voucherRows.push(p);
    });
    return Array.from(map.values())
      .map(r => ({ ...r, paidPct: r.payableAmt > 0 ? (r.paidAmt / r.payableAmt) * 100 : 0 }))
      .sort((a, z) => z.payableAmt - a.payableAmt);
  }, [payOps, mainBrokerByUpper]);

  // 6. SHORT / EXCESS & CLAIMS MIS
  interface ClaimsMisRow {
    key: string;
    broker: string;
    sePoCount: number;
    seDedAmt: number;
    delayedMrCount: number;
    deliveryClaimAmt: number;
    apmcDiffAmt: number;
    settledCount: number;
    settledDedAmt: number;
    settledNetAmt: number;
    totalClaimsDedAmt: number;
  }

  const claimsMisRows: ClaimsMisRow[] = useMemo(() => {
    const map = new Map<string, ClaimsMisRow>();
    const ensure = (name: string) => {
      const k = name.toUpperCase();
      if (!map.has(k)) {
        map.set(k, {
          key: k,
          broker: name,
          sePoCount: 0,
          seDedAmt: 0,
          delayedMrCount: 0,
          deliveryClaimAmt: 0,
          apmcDiffAmt: 0,
          settledCount: 0,
          settledDedAmt: 0,
          settledNetAmt: 0,
          totalClaimsDedAmt: 0
        });
      }
      return map.get(k)!;
    };

    shortExcess.forEach(s => {
      const r = ensure(getMasterBroker(s.broker, s.individualBroker, s.supplier));
      r.sePoCount += 1;
      r.seDedAmt += Number(s.deductionAmount || 0);
    });
    deliveryClaims.forEach(d => {
      const r = ensure(getMasterBroker(d.broker, d.individualBroker, d.supplier));
      if (d.isDelayed) r.delayedMrCount += 1;
      r.deliveryClaimAmt += Number(d.claimAmt || 0);
    });
    apmcDetails.forEach(a => {
      const r = ensure(getMasterBroker(a.broker, a.individualBroker, a.supplier));
      r.apmcDiffAmt += Number(a.apmcDiff || 0);
    });
    settlements.forEach(st => {
      const r = ensure(getMasterBroker(st.broker, st.individualBroker, st.supplier));
      r.settledCount += 1;
      r.settledDedAmt += Number(st.totalDeductionAmt || 0);
      r.settledNetAmt += Number(st.netPayableAmt || 0);
    });

    return Array.from(map.values())
      .map(r => ({ ...r, totalClaimsDedAmt: r.seDedAmt + r.deliveryClaimAmt }))
      .sort((a, z) => z.totalClaimsDedAmt - a.totalClaimsDedAmt || z.settledNetAmt - a.settledNetAmt);
  }, [shortExcess, deliveryClaims, apmcDetails, settlements, mainBrokerByUpper]);

  // 7. DIMENSION SUMMARY MIS (Switchable)
  interface DimensionMisRow {
    key: string;
    label: string;
    totalPos: number;
    openPos: number;
    closedPos: number;
    contractMt: number;
    receivedMt: number;
    openPendingMt: number;
    excessMt: number;
    purchaseValue: number;
    avgRate: number;
    sharePct: number;
    completionPct: number;
    txns: SystemReportDataset['filtered'];
  }

  const dimensionMisRows: DimensionMisRow[] = useMemo(() => {
    const map = new Map<string, DimensionMisRow>();
    const totalVal = txns.reduce((s, t) => s + Number(t.grossPurchaseValue || 0), 0);

    txns.forEach(t => {
      let label = 'Unspecified';
      if (dimension === 'master_broker') label = getMasterBroker(t.broker, t.individualBroker, t.supplier);
      else if (dimension === 'supplier') label = String(t.supplier || 'Unspecified').trim();
      else if (dimension === 'area') label = String(t.area || 'Unspecified').trim();
      else if (dimension === 'agency') label = String(t.agency || 'Unspecified').trim();
      else if (dimension === 'grade') label = String(t.grade || 'Unspecified').trim();
      else if (dimension === 'month') label = t.month ? formatMonthLabel(t.month) : 'Missing Date';

      const key = dimension === 'month' ? (t.month || 'Missing Date') : label.toUpperCase();
      if (!map.has(key)) {
        map.set(key, {
          key,
          label,
          totalPos: 0,
          openPos: 0,
          closedPos: 0,
          contractMt: 0,
          receivedMt: 0,
          openPendingMt: 0,
          excessMt: 0,
          purchaseValue: 0,
          avgRate: 0,
          sharePct: 0,
          completionPct: 0,
          txns: []
        });
      }
      const r = map.get(key)!;
      const open = isTxnOpen(t);
      const qty = Number(t.quantityMT || 0);
      const arr = Number(t.arrivedWeightMT || 0);
      r.totalPos += 1;
      if (open) {
        r.openPos += 1;
        r.openPendingMt += Math.max(0, Number(t.pendingWeightMT || 0));
      } else {
        r.closedPos += 1;
      }
      if (arr > qty + EPS) r.excessMt += arr - qty;
      r.contractMt += qty;
      r.receivedMt += arr;
      r.purchaseValue += Number(t.grossPurchaseValue || 0);
      r.txns.push(t);
    });

    const rows = Array.from(map.values()).map(r => ({
      ...r,
      avgRate: r.contractMt > 0 ? r.purchaseValue / (r.contractMt * 10) : 0,
      sharePct: totalVal > 0 ? (r.purchaseValue / totalVal) * 100 : 0,
      completionPct: r.contractMt > 0 ? (r.receivedMt / r.contractMt) * 100 : 0
    }));

    return dimension === 'month'
      ? rows.sort((a, z) => a.key.localeCompare(z.key))
      : rows.sort((a, z) => z.purchaseValue - a.purchaseValue);
  }, [txns, dimension, mainBrokerByUpper]);

  // Register active MIS sub-report export payload
  useEffect(() => {
    const dimLabelMap: Record<MisDimension, string> = {
      master_broker: 'Master Broker',
      supplier: 'Supplier',
      area: 'Area',
      agency: 'Agency',
      grade: 'Grade',
      month: 'Month'
    };

    if (activeSection === 'executive_mis') {
      const cols: ReportExportColumn<ExecutiveMisRow>[] = [
        { key: 'module', label: 'Module', getValue: r => r.module },
        { key: 'metric', label: 'MIS Indicator', getValue: r => r.metric },
        { key: 'countLabel', label: 'Volume / Count', getValue: r => r.countLabel },
        { key: 'qtyMt', label: 'Quantity MT', type: 'mt', totalMode: 'none', getValue: r => r.qtyMt },
        { key: 'amount', label: 'Amount', type: 'currency', totalMode: 'none', getValue: r => r.amount },
        { key: 'shareOrPct', label: 'Ratio / Metric', getValue: r => r.shareOrPct },
        { key: 'remarks', label: 'Remarks', getValue: r => r.remarks }
      ];
      onExportReady({
        filenameBase: 'mis_executive_summary',
        reportName: 'MIS Report — Executive Summary',
        columns: cols,
        rows: executiveMisRows
      });
    } else if (activeSection === 'procurement_mis') {
      const cols: ReportExportColumn<ProcurementMisRow>[] = [
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'totalPos', label: 'Total POs', type: 'count', totalMode: 'sum', getValue: r => r.totalPos },
        { key: 'openPos', label: 'Open POs', type: 'count', totalMode: 'sum', getValue: r => r.openPos },
        { key: 'overduePos', label: 'Overdue POs', type: 'count', totalMode: 'sum', getValue: r => r.overduePos },
        { key: 'closedPos', label: 'Closed POs', type: 'count', totalMode: 'sum', getValue: r => r.closedPos },
        { key: 'contractMt', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.contractMt },
        { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
        { key: 'openPendingMt', label: 'Open Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.openPendingMt },
        { key: 'overdueMt', label: 'Overdue MT', type: 'mt', totalMode: 'sum', getValue: r => r.overdueMt },
        { key: 'excessMt', label: 'Excess MT', type: 'mt', totalMode: 'sum', getValue: r => r.excessMt },
        { key: 'shortClosedMt', label: 'Closed Short MT', type: 'mt', totalMode: 'sum', getValue: r => r.shortClosedMt },
        { key: 'completionPct', label: 'Completion %', type: 'percent', getValue: r => r.completionPct }
      ];
      onExportReady({
        filenameBase: 'mis_procurement_pending',
        reportName: 'MIS Report — Procurement & Pending',
        columns: cols,
        rows: procurementMisRows
      });
    } else if (activeSection === 'arrival_insp_mis') {
      const cols: ReportExportColumn<ArrivalInspMisRow>[] = [
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'tempCount', label: 'Temp Arrivals', type: 'count', totalMode: 'sum', getValue: r => r.tempCount },
        { key: 'tempPendingCount', label: 'In-Transit', type: 'count', totalMode: 'sum', getValue: r => r.tempPendingCount },
        { key: 'tempMt', label: 'Temp MT', type: 'mt', totalMode: 'sum', getValue: r => r.tempMt },
        { key: 'finalMrCount', label: 'Final MRs', type: 'count', totalMode: 'sum', getValue: r => r.finalMrCount },
        { key: 'finalMt', label: 'Final Arrival MT', type: 'mt', totalMode: 'sum', getValue: r => r.finalMt },
        { key: 'inspCount', label: 'Inspected MRs', type: 'count', totalMode: 'sum', getValue: r => r.inspCount },
        { key: 'pendingInspCount', label: 'Pending Insp.', type: 'count', totalMode: 'sum', getValue: r => r.pendingInspCount },
        { key: 'inspMt', label: 'Inspected MT', type: 'mt', totalMode: 'sum', getValue: r => r.inspMt },
        { key: 'varianceMt', label: 'Variance MT', type: 'mt', totalMode: 'sum', getValue: r => r.varianceMt },
        { key: 'inspCoveragePct', label: 'Coverage %', type: 'percent', getValue: r => r.inspCoveragePct }
      ];
      onExportReady({
        filenameBase: 'mis_arrival_inspection',
        reportName: 'MIS Report — Arrival & Inspection',
        columns: cols,
        rows: arrivalInspMisRows
      });
    } else if (activeSection === 'quality_mis') {
      const cols: ReportExportColumn<QualityMisRow>[] = [
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'mrCount', label: 'Inspected MRs', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
        { key: 'receivedMt', label: 'Inspected MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
        { key: 'avgMoisture', label: 'Avg Moisture %', type: 'percent', getValue: r => r.avgMoisture },
        { key: 'excessMoistureMrs', label: 'Excess Moist. MRs', type: 'count', totalMode: 'sum', getValue: r => r.excessMoistureMrs },
        { key: 'gradeDownMrs', label: 'Grade Down MRs', type: 'count', totalMode: 'sum', getValue: r => r.gradeDownMrs },
        { key: 'avgDust', label: 'Avg Dust %', type: 'percent', getValue: r => r.avgDust },
        { key: 'avgNcv', label: 'Avg NCV %', type: 'percent', getValue: r => r.avgNcv },
        { key: 'hcrKg', label: 'Habi/Chatta/Rope Kg', type: 'count', totalMode: 'sum', getValue: r => Math.round(r.hcrKg) },
        { key: 'totalDedAmt', label: 'Quality Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.totalDedAmt }
      ];
      onExportReady({
        filenameBase: 'mis_quality_moisture',
        reportName: 'MIS Report — Quality & Moisture',
        columns: cols,
        rows: qualityMisRows
      });
    } else if (activeSection === 'financial_mis') {
      const cols: ReportExportColumn<FinancialMisRow>[] = [
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'vouchers', label: 'Vouchers', type: 'count', totalMode: 'sum', getValue: r => r.vouchers },
        { key: 'payableAmt', label: 'Payable Amount', type: 'currency', totalMode: 'sum', getValue: r => r.payableAmt },
        { key: 'advancePaidAmt', label: 'Advance Paid', type: 'currency', totalMode: 'sum', getValue: r => r.advancePaidAmt },
        { key: 'paidAmt', label: 'Total Paid', type: 'currency', totalMode: 'sum', getValue: r => r.paidAmt },
        { key: 'outstandingAmt', label: 'Outstanding', type: 'currency', totalMode: 'sum', getValue: r => r.outstandingAmt },
        { key: 'premiumAmt', label: 'Premium', type: 'currency', totalMode: 'sum', getValue: r => r.premiumAmt },
        { key: 'deductionAmt', label: 'Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.deductionAmt },
        { key: 'paidPct', label: 'Paid %', type: 'percent', getValue: r => r.paidPct }
      ];
      onExportReady({
        filenameBase: 'mis_financial_payment',
        reportName: 'MIS Report — Financial & Payment',
        columns: cols,
        rows: financialMisRows
      });
    } else if (activeSection === 'claims_mis') {
      const cols: ReportExportColumn<ClaimsMisRow>[] = [
        { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
        { key: 'sePoCount', label: 'S&E POs', type: 'count', totalMode: 'sum', getValue: r => r.sePoCount },
        { key: 'seDedAmt', label: 'Short/Excess Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.seDedAmt },
        { key: 'delayedMrCount', label: 'Delayed MRs', type: 'count', totalMode: 'sum', getValue: r => r.delayedMrCount },
        { key: 'deliveryClaimAmt', label: 'Delivery Claims', type: 'currency', totalMode: 'sum', getValue: r => r.deliveryClaimAmt },
        { key: 'apmcDiffAmt', label: 'APMC Variance', type: 'currency', totalMode: 'sum', getValue: r => r.apmcDiffAmt },
        { key: 'settledCount', label: 'Settled MRs', type: 'count', totalMode: 'sum', getValue: r => r.settledCount },
        { key: 'settledDedAmt', label: 'Settled Ded.', type: 'currency', totalMode: 'sum', getValue: r => r.settledDedAmt },
        { key: 'settledNetAmt', label: 'Net Settled Amt', type: 'currency', totalMode: 'sum', getValue: r => r.settledNetAmt }
      ];
      onExportReady({
        filenameBase: 'mis_claims_settlement',
        reportName: 'MIS Report — Short / Excess, Claims & Settlements',
        columns: cols,
        rows: claimsMisRows
      });
    } else {
      const cols: ReportExportColumn<DimensionMisRow>[] = [
        { key: 'label', label: dimLabelMap[dimension], getValue: r => r.label },
        { key: 'totalPos', label: 'Total POs', type: 'count', totalMode: 'sum', getValue: r => r.totalPos },
        { key: 'openPos', label: 'Open POs', type: 'count', totalMode: 'sum', getValue: r => r.openPos },
        { key: 'closedPos', label: 'Closed POs', type: 'count', totalMode: 'sum', getValue: r => r.closedPos },
        { key: 'contractMt', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.contractMt },
        { key: 'receivedMt', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
        { key: 'openPendingMt', label: 'Open Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.openPendingMt },
        { key: 'excessMt', label: 'Excess MT', type: 'mt', totalMode: 'sum', getValue: r => r.excessMt },
        { key: 'purchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.purchaseValue },
        { key: 'avgRate', label: 'Avg Rate/Qtl', type: 'rate', getValue: r => r.avgRate },
        { key: 'sharePct', label: 'Share %', type: 'percent', grandTotalValue: 100, getValue: r => r.sharePct },
        { key: 'completionPct', label: 'Comp. %', type: 'percent', getValue: r => r.completionPct }
      ];
      onExportReady({
        filenameBase: `mis_dimension_${dimension}`,
        reportName: `MIS Report — ${dimLabelMap[dimension]} Wise Breakdown`,
        columns: cols,
        rows: dimensionMisRows
      });
    }
  }, [
    activeSection,
    dimension,
    executiveMisRows,
    procurementMisRows,
    arrivalInspMisRows,
    qualityMisRows,
    financialMisRows,
    claimsMisRows,
    dimensionMisRows,
    onExportReady
  ]);

  const sections: Array<{ id: MisSectionId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'executive_mis', label: 'Executive MIS', icon: LayoutDashboard },
    { id: 'procurement_mis', label: 'Procurement & Pending', icon: Clock },
    { id: 'arrival_insp_mis', label: 'Arrival & Inspection', icon: ClipboardCheck },
    { id: 'quality_mis', label: 'Quality & Moisture', icon: Droplets },
    { id: 'financial_mis', label: 'Financial & Payment', icon: IndianRupee },
    { id: 'claims_mis', label: 'Claims & Settlement', icon: Scale },
    { id: 'dimension_mis', label: 'Dimension Wise MIS', icon: Layers }
  ];

  // Table columns per section
  const executiveColumns: EnterpriseTableColumn<ExecutiveMisRow>[] = [
    {
      key: 'module',
      label: 'Module',
      lockedVisible: true,
      totalMode: 'none',
      getValue: r => r.module,
      renderCell: r => <span className="font-semibold text-[#D94B5A] whitespace-nowrap">{r.module}</span>
    },
    {
      key: 'metric',
      label: 'MIS Indicator',
      lockedVisible: true,
      totalMode: 'none',
      getValue: r => r.metric,
      clickable: true,
      onClick: r => r.action?.(),
      renderCell: r => (
        <span className={`font-semibold text-[#171717] ${r.action ? 'hover:text-[#D94B5A] cursor-pointer' : ''}`}>
          {r.metric}
        </span>
      )
    },
    { key: 'countLabel', label: 'Volume / Count', totalMode: 'none', getValue: r => r.countLabel },
    {
      key: 'qtyMt',
      label: 'Quantity MT',
      type: 'mt',
      align: 'right',
      totalMode: 'none',
      getValue: r => r.qtyMt,
      renderCell: r => (
        <span className="tabular-nums text-[#171717]">
          {r.qtyMt === null ? '—' : formatQuantityMT(r.qtyMt)}
        </span>
      )
    },
    {
      key: 'amount',
      label: 'Amount',
      type: 'currency',
      align: 'right',
      totalMode: 'none',
      getValue: r => r.amount,
      renderCell: r => (
        <span className="tabular-nums text-[#171717] font-medium">
          {r.amount === null ? '—' : formatCurrencyINR(r.amount, financialUnit)}
        </span>
      )
    },
    { key: 'shareOrPct', label: 'Ratio / Metric', align: 'right', totalMode: 'none', getValue: r => r.shareOrPct },
    { key: 'remarks', label: 'Notes', totalMode: 'none', getValue: r => r.remarks }
  ];

  const procurementColumns: EnterpriseTableColumn<ProcurementMisRow>[] = [
    {
      key: 'broker',
      label: 'Master Broker',
      lockedVisible: true,
      totalMode: 'none',
      getValue: r => r.broker,
      clickable: true,
      onClick: r =>
        onOpenDrillDown({
          type: 'transactions',
          title: `${r.broker} — PROCUREMENT MIS POs`,
          reportingPeriod: reportingPeriodLabel,
          records: r.txns
        })
    },
    { key: 'totalPos', label: 'Total POs', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.totalPos },
    {
      key: 'openPos',
      label: 'Open POs',
      type: 'count',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.openPos,
      clickable: true,
      onClick: r => {
        if (r.openTxns.length === 0) return;
        onOpenDrillDown({
          type: 'transactions',
          title: `${r.broker} — OPEN PENDING POs`,
          reportingPeriod: reportingPeriodLabel,
          records: r.openTxns,
          viewMode: 'pending_po'
        });
      },
      renderCell: r => (
        <span className={`tabular-nums font-semibold ${r.openPos > 0 ? 'text-[#B45309]' : 'text-[#94A3B8]'}`}>
          {formatCount(r.openPos)}
        </span>
      )
    },
    {
      key: 'overduePos',
      label: 'Overdue POs',
      type: 'count',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.overduePos,
      renderCell: r => (
        <span className={`tabular-nums ${r.overduePos > 0 ? 'text-[#DC2626] font-semibold' : 'text-[#94A3B8]'}`}>
          {formatCount(r.overduePos)}
        </span>
      )
    },
    { key: 'closedPos', label: 'Closed POs', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.closedPos },
    { key: 'contractMt', label: 'Contract MT', type: 'mt', align: 'right', totalMode: 'sum', getValue: r => r.contractMt },
    { key: 'receivedMt', label: 'Received MT', type: 'mt', align: 'right', totalMode: 'sum', getValue: r => r.receivedMt },
    {
      key: 'openPendingMt',
      label: 'Open Pending MT',
      type: 'mt',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.openPendingMt,
      renderCell: r => (
        <span className={`tabular-nums font-semibold ${r.openPendingMt > EPS ? 'text-[#B45309]' : 'text-[#94A3B8]'}`}>
          {formatQuantityMT(r.openPendingMt)}
        </span>
      )
    },
    {
      key: 'overdueMt',
      label: 'Overdue MT',
      type: 'mt',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.overdueMt,
      renderCell: r => (
        <span className={`tabular-nums ${r.overdueMt > EPS ? 'text-[#DC2626] font-medium' : 'text-[#94A3B8]'}`}>
          {formatQuantityMT(r.overdueMt)}
        </span>
      )
    },
    {
      key: 'excessMt',
      label: 'Excess MT',
      type: 'mt',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.excessMt,
      renderCell: r => (
        <span className={`tabular-nums font-medium ${r.excessMt > EPS ? 'text-[#166534]' : 'text-[#94A3B8]'}`}>
          {r.excessMt > EPS ? `+${formatQuantityMT(r.excessMt)}` : '0.000'}
        </span>
      )
    },
    { key: 'shortClosedMt', label: 'Closed Short MT', type: 'mt', align: 'right', totalMode: 'sum', getValue: r => r.shortClosedMt },
    {
      key: 'completionPct',
      label: 'Comp. %',
      type: 'percent',
      align: 'right',
      totalMode: 'none',
      grandTotalValue: overview.completionPct,
      getValue: r => r.completionPct
    }
  ];

  const arrivalInspColumns: EnterpriseTableColumn<ArrivalInspMisRow>[] = [
    { key: 'broker', label: 'Master Broker', lockedVisible: true, totalMode: 'none', getValue: r => r.broker },
    { key: 'tempCount', label: 'Temp Arrivals', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.tempCount },
    {
      key: 'tempPendingCount',
      label: 'In-Transit',
      type: 'count',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.tempPendingCount,
      renderCell: r => (
        <span className={`tabular-nums font-semibold ${r.tempPendingCount > 0 ? 'text-[#B45309]' : 'text-[#94A3B8]'}`}>
          {formatCount(r.tempPendingCount)}
        </span>
      )
    },
    { key: 'tempMt', label: 'Temp MT', type: 'mt', align: 'right', totalMode: 'sum', getValue: r => r.tempMt },
    { key: 'finalMrCount', label: 'Final MRs', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.finalMrCount },
    { key: 'finalMt', label: 'Final Arrival MT', type: 'mt', align: 'right', totalMode: 'sum', getValue: r => r.finalMt },
    { key: 'inspCount', label: 'Inspected MRs', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.inspCount },
    {
      key: 'pendingInspCount',
      label: 'Pending Insp.',
      type: 'count',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.pendingInspCount,
      renderCell: r => (
        <span className={`tabular-nums font-semibold ${r.pendingInspCount > 0 ? 'text-[#DC2626]' : 'text-[#94A3B8]'}`}>
          {formatCount(r.pendingInspCount)}
        </span>
      )
    },
    { key: 'inspMt', label: 'Inspected MT', type: 'mt', align: 'right', totalMode: 'sum', getValue: r => r.inspMt },
    {
      key: 'varianceMt',
      label: 'Variance MT',
      type: 'mt',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.varianceMt
    },
    {
      key: 'inspCoveragePct',
      label: 'Coverage %',
      type: 'percent',
      align: 'right',
      totalMode: 'none',
      grandTotalValue: overview.finalMrCount > 0 ? (overview.inspCount / overview.finalMrCount) * 100 : 0,
      getValue: r => r.inspCoveragePct
    }
  ];

  const qualityColumns: EnterpriseTableColumn<QualityMisRow>[] = [
    {
      key: 'broker',
      label: 'Master Broker',
      lockedVisible: true,
      totalMode: 'none',
      getValue: r => r.broker,
      clickable: true,
      onClick: r =>
        onOpenDrillDown({
          type: 'moisture_detail',
          title: `${r.broker} — QUALITY & MOISTURE INSPECTIONS`,
          reportingPeriod: reportingPeriodLabel,
          records: r.records
        })
    },
    { key: 'mrCount', label: 'Inspected MRs', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.mrCount },
    { key: 'receivedMt', label: 'Inspected MT', type: 'mt', align: 'right', totalMode: 'sum', getValue: r => r.receivedMt },
    {
      key: 'avgMoisture',
      label: 'Avg Moisture %',
      type: 'percent',
      align: 'right',
      totalMode: 'none',
      grandTotalValue: overview.avgMoisture,
      getValue: r => r.avgMoisture
    },
    {
      key: 'excessMoistureMrs',
      label: 'Excess Moist. MRs',
      type: 'count',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.excessMoistureMrs,
      renderCell: r => (
        <span className={`tabular-nums ${r.excessMoistureMrs > 0 ? 'text-[#B45309] font-semibold' : 'text-[#94A3B8]'}`}>
          {formatCount(r.excessMoistureMrs)}
        </span>
      )
    },
    {
      key: 'gradeDownMrs',
      label: 'Grade Down MRs',
      type: 'count',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.gradeDownMrs,
      renderCell: r => (
        <span className={`tabular-nums ${r.gradeDownMrs > 0 ? 'text-[#DC2626] font-semibold' : 'text-[#94A3B8]'}`}>
          {formatCount(r.gradeDownMrs)}
        </span>
      )
    },
    { key: 'avgDust', label: 'Avg Dust %', type: 'percent', align: 'right', totalMode: 'none', getValue: r => r.avgDust },
    { key: 'avgNcv', label: 'Avg NCV %', type: 'percent', align: 'right', totalMode: 'none', getValue: r => r.avgNcv },
    { key: 'hcrKg', label: 'Habi/Chatta/Rope Kg', type: 'count', align: 'right', totalMode: 'sum', getValue: r => Math.round(r.hcrKg) },
    { key: 'totalDedAmt', label: 'Quality Deduction', type: 'currency', align: 'right', totalMode: 'sum', getValue: r => r.totalDedAmt }
  ];

  const financialColumns: EnterpriseTableColumn<FinancialMisRow>[] = [
    {
      key: 'broker',
      label: 'Master Broker',
      lockedVisible: true,
      totalMode: 'none',
      getValue: r => r.broker,
      clickable: true,
      onClick: r =>
        onOpenDrillDown({
          type: 'payment_vouchers',
          title: `${r.broker} — PAYMENT VOUCHERS`,
          reportingPeriod: reportingPeriodLabel,
          vouchers: r.voucherRows
        })
    },
    { key: 'vouchers', label: 'Vouchers', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.vouchers },
    { key: 'payableAmt', label: 'Payable Amount', type: 'currency', align: 'right', totalMode: 'sum', getValue: r => r.payableAmt },
    { key: 'advancePaidAmt', label: 'Advance Paid', type: 'currency', align: 'right', totalMode: 'sum', getValue: r => r.advancePaidAmt },
    { key: 'paidAmt', label: 'Total Paid', type: 'currency', align: 'right', totalMode: 'sum', getValue: r => r.paidAmt },
    {
      key: 'outstandingAmt',
      label: 'Outstanding',
      type: 'currency',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.outstandingAmt,
      renderCell: r => (
        <span className={`tabular-nums font-semibold ${r.outstandingAmt > 1 ? 'text-[#B45309]' : 'text-[#94A3B8]'}`}>
          {formatCurrencyINR(r.outstandingAmt, financialUnit)}
        </span>
      )
    },
    { key: 'premiumAmt', label: 'Premium', type: 'currency', align: 'right', totalMode: 'sum', getValue: r => r.premiumAmt },
    { key: 'deductionAmt', label: 'Deduction', type: 'currency', align: 'right', totalMode: 'sum', getValue: r => r.deductionAmt },
    {
      key: 'paidPct',
      label: 'Paid %',
      type: 'percent',
      align: 'right',
      totalMode: 'none',
      grandTotalValue: overview.payableAmt > 0 ? (overview.paidAmt / overview.payableAmt) * 100 : 0,
      getValue: r => r.paidPct
    }
  ];

  const claimsColumns: EnterpriseTableColumn<ClaimsMisRow>[] = [
    { key: 'broker', label: 'Master Broker', lockedVisible: true, totalMode: 'none', getValue: r => r.broker },
    { key: 'sePoCount', label: 'S&E POs', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.sePoCount },
    { key: 'seDedAmt', label: 'Short/Excess Ded.', type: 'currency', align: 'right', totalMode: 'sum', getValue: r => r.seDedAmt },
    { key: 'delayedMrCount', label: 'Delayed MRs', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.delayedMrCount },
    { key: 'deliveryClaimAmt', label: 'Delivery Claims', type: 'currency', align: 'right', totalMode: 'sum', getValue: r => r.deliveryClaimAmt },
    { key: 'apmcDiffAmt', label: 'APMC Variance', type: 'currency', align: 'right', totalMode: 'sum', getValue: r => r.apmcDiffAmt },
    { key: 'settledCount', label: 'Settled MRs', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.settledCount },
    { key: 'settledDedAmt', label: 'Settled Ded.', type: 'currency', align: 'right', totalMode: 'sum', getValue: r => r.settledDedAmt },
    { key: 'settledNetAmt', label: 'Net Settled Amt', type: 'currency', align: 'right', totalMode: 'sum', getValue: r => r.settledNetAmt }
  ];

  const dimensionColumns: EnterpriseTableColumn<DimensionMisRow>[] = [
    {
      key: 'label',
      label:
        dimension === 'master_broker'
          ? 'Master Broker'
          : dimension === 'supplier'
            ? 'Supplier'
            : dimension === 'area'
              ? 'Area'
              : dimension === 'agency'
                ? 'Agency'
                : dimension === 'grade'
                  ? 'Grade'
                  : 'Month',
      lockedVisible: true,
      totalMode: 'none',
      getValue: r => r.label,
      clickable: true,
      onClick: r =>
        onOpenDrillDown({
          type: 'transactions',
          title: `${r.label} — MIS DETAILS`,
          reportingPeriod: reportingPeriodLabel,
          records: r.txns
        })
    },
    { key: 'totalPos', label: 'Total POs', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.totalPos },
    { key: 'openPos', label: 'Open POs', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.openPos },
    { key: 'closedPos', label: 'Closed POs', type: 'count', align: 'right', totalMode: 'sum', getValue: r => r.closedPos },
    { key: 'contractMt', label: 'Contract MT', type: 'mt', align: 'right', totalMode: 'sum', getValue: r => r.contractMt },
    { key: 'receivedMt', label: 'Received MT', type: 'mt', align: 'right', totalMode: 'sum', getValue: r => r.receivedMt },
    {
      key: 'openPendingMt',
      label: 'Open Pending MT',
      type: 'mt',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.openPendingMt,
      renderCell: r => (
        <span className={`tabular-nums font-semibold ${r.openPendingMt > EPS ? 'text-[#B45309]' : 'text-[#94A3B8]'}`}>
          {formatQuantityMT(r.openPendingMt)}
        </span>
      )
    },
    {
      key: 'excessMt',
      label: 'Excess MT',
      type: 'mt',
      align: 'right',
      totalMode: 'sum',
      getValue: r => r.excessMt,
      renderCell: r => (
        <span className={`tabular-nums font-medium ${r.excessMt > EPS ? 'text-[#166534]' : 'text-[#94A3B8]'}`}>
          {r.excessMt > EPS ? `+${formatQuantityMT(r.excessMt)}` : '0.000'}
        </span>
      )
    },
    { key: 'purchaseValue', label: 'Purchase Value', type: 'currency', align: 'right', totalMode: 'sum', getValue: r => r.purchaseValue },
    {
      key: 'avgRate',
      label: 'Avg Rate/Qtl',
      type: 'rate',
      align: 'right',
      totalMode: 'none',
      grandTotalValue: overview.weightedRate,
      getValue: r => r.avgRate
    },
    {
      key: 'sharePct',
      label: 'Share %',
      type: 'percent',
      align: 'right',
      totalMode: 'none',
      grandTotalValue: 100,
      getValue: r => r.sharePct
    },
    {
      key: 'completionPct',
      label: 'Comp. %',
      type: 'percent',
      align: 'right',
      totalMode: 'none',
      grandTotalValue: overview.completionPct,
      getValue: r => r.completionPct
    }
  ];

  return (
    <div className="space-y-3">
      {/* Top MIS Sub-Tab Strip — single horizontal line */}
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl px-2.5 py-2 flex items-center gap-1.5 overflow-x-auto">
        {sections.map(sec => {
          const isActive = activeSection === sec.id;
          const Icon = sec.icon;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSection(sec.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                isActive
                  ? 'bg-[#171717] text-white border-[#171717]'
                  : 'bg-[#FFFFFF] text-[#334155] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB] hover:text-[#D94B5A]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : 'text-[#D94B5A]'}`} />
              <span>{sec.label}</span>
            </button>
          );
        })}
      </div>

      {/* Unified KPI Snapshot Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-2.5">
          <div className="text-[11px] font-semibold text-[#64748B]">Contract MT</div>
          <div className="text-base font-bold text-[#171717] tabular-nums mt-0.5">
            {formatQuantityMT(overview.contractMt)} MT
          </div>
          <div className="text-[10px] text-[#64748B] tabular-nums">
            {formatCount(overview.poCount)} POs ({formatCount(overview.openPos)} Open)
          </div>
        </div>
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-2.5">
          <div className="text-[11px] font-semibold text-[#64748B]">Received MT</div>
          <div className="text-base font-bold text-[#166534] tabular-nums mt-0.5">
            {formatQuantityMT(overview.receivedMt)} MT
          </div>
          <div className="text-[10px] text-[#64748B] tabular-nums">
            {formatPercent(overview.completionPct)} Completion
          </div>
        </div>
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-2.5">
          <div className="text-[11px] font-semibold text-[#92400E]">Open Pending MT</div>
          <div className="text-base font-bold text-[#B45309] tabular-nums mt-0.5">
            {formatQuantityMT(overview.openPendingMt)} MT
          </div>
          <div className="text-[10px] text-[#64748B] tabular-nums">
            {formatCount(overview.overdueOpenPos)} Overdue Open
          </div>
        </div>
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-2.5">
          <div className="text-[11px] font-semibold text-[#64748B]">Effective Cost</div>
          <div className="text-base font-bold text-[#171717] tabular-nums mt-0.5">
            {formatCurrencyINR(overview.effectiveCost, financialUnit)}
          </div>
          <div className="text-[10px] text-[#64748B] tabular-nums">
            Avg {formatCurrencyINR(overview.weightedRate, 'INR')}/Qtl
          </div>
        </div>
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-2.5">
          <div className="text-[11px] font-semibold text-[#64748B]">Paid / Payable</div>
          <div className="text-base font-bold text-[#171717] tabular-nums mt-0.5">
            {formatCurrencyINR(overview.paidAmt, financialUnit)}
          </div>
          <div className="text-[10px] text-[#64748B] tabular-nums">
            Out. {formatCurrencyINR(overview.outstandingPayAmt, financialUnit)}
          </div>
        </div>
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-2.5">
          <div className="text-[11px] font-semibold text-[#64748B]">Quality & Claims Ded.</div>
          <div className="text-base font-bold text-[#B91C1C] tabular-nums mt-0.5">
            {formatCurrencyINR(overview.inspDedAmt + overview.seDedAmt + overview.deliveryClaimAmt, financialUnit)}
          </div>
          <div className="text-[10px] text-[#64748B] tabular-nums">
            {formatCount(overview.settledCount)} Settled · {formatCount(overview.pendingInspCount)} Uninspected
          </div>
        </div>
      </div>

      {/* Active MIS Section Table */}
      {activeSection === 'executive_mis' && (
        <EnterpriseDataTable<ExecutiveMisRow>
          title="Executive MIS Summary (All Modules)"
          columns={executiveColumns}
          rows={executiveMisRows}
          financialUnit={financialUnit}
          exportFileName="mis_executive_summary"
          exportMeta={{
            reportName: 'MIS Report — Executive Summary',
            reportingPeriod: reportingPeriodLabel,
            orientation: 'landscape'
          }}
          defaultPageSize={50}
          getRowKey={r => r.id}
        />
      )}

      {activeSection === 'procurement_mis' && (
        <EnterpriseDataTable<ProcurementMisRow>
          title="Procurement & Pending MIS (Master Broker Wise — Open POs Only)"
          columns={procurementColumns}
          rows={procurementMisRows}
          financialUnit={financialUnit}
          exportFileName="mis_procurement_pending"
          exportMeta={{
            reportName: 'MIS Report — Procurement & Pending',
            reportingPeriod: reportingPeriodLabel,
            orientation: 'landscape'
          }}
          defaultSortKey="openPendingMt"
          defaultSortDir="desc"
          defaultPageSize={50}
          getRowKey={r => r.key}
        />
      )}

      {activeSection === 'arrival_insp_mis' && (
        <EnterpriseDataTable<ArrivalInspMisRow>
          title="Arrival & Mill Inspection MIS"
          columns={arrivalInspColumns}
          rows={arrivalInspMisRows}
          financialUnit={financialUnit}
          exportFileName="mis_arrival_inspection"
          exportMeta={{
            reportName: 'MIS Report — Arrival & Inspection',
            reportingPeriod: reportingPeriodLabel,
            orientation: 'landscape'
          }}
          defaultSortKey="finalMt"
          defaultSortDir="desc"
          defaultPageSize={50}
          getRowKey={r => r.key}
        />
      )}

      {activeSection === 'quality_mis' && (
        <EnterpriseDataTable<QualityMisRow>
          title="Quality, Moisture & Grade Down MIS"
          columns={qualityColumns}
          rows={qualityMisRows}
          financialUnit={financialUnit}
          exportFileName="mis_quality_moisture"
          exportMeta={{
            reportName: 'MIS Report — Quality & Moisture',
            reportingPeriod: reportingPeriodLabel,
            orientation: 'landscape'
          }}
          defaultSortKey="totalDedAmt"
          defaultSortDir="desc"
          defaultPageSize={50}
          getRowKey={r => r.key}
        />
      )}

      {activeSection === 'financial_mis' && (
        <EnterpriseDataTable<FinancialMisRow>
          title="Financial & Payment MIS"
          columns={financialColumns}
          rows={financialMisRows}
          financialUnit={financialUnit}
          exportFileName="mis_financial_payment"
          exportMeta={{
            reportName: 'MIS Report — Financial & Payment',
            reportingPeriod: reportingPeriodLabel,
            orientation: 'landscape'
          }}
          defaultSortKey="payableAmt"
          defaultSortDir="desc"
          defaultPageSize={50}
          getRowKey={r => r.key}
        />
      )}

      {activeSection === 'claims_mis' && (
        <EnterpriseDataTable<ClaimsMisRow>
          title="Short / Excess, Delivery Claims, APMC & Settlement MIS"
          columns={claimsColumns}
          rows={claimsMisRows}
          financialUnit={financialUnit}
          exportFileName="mis_claims_settlement"
          exportMeta={{
            reportName: 'MIS Report — Short / Excess, Claims & Settlements',
            reportingPeriod: reportingPeriodLabel,
            orientation: 'landscape'
          }}
          defaultSortKey="seDedAmt"
          defaultSortDir="desc"
          defaultPageSize={50}
          getRowKey={r => r.key}
        />
      )}

      {activeSection === 'dimension_mis' && (
        <EnterpriseDataTable<DimensionMisRow>
          title="Dimension Wise MIS Breakdown"
          columns={dimensionColumns}
          rows={dimensionMisRows}
          financialUnit={financialUnit}
          exportFileName={`mis_dimension_${dimension}`}
          exportMeta={{
            reportName: `MIS Report — ${dimension.replace('_', ' ').toUpperCase()} Wise`,
            reportingPeriod: reportingPeriodLabel,
            orientation: 'landscape'
          }}
          defaultSortKey={dimension === 'month' ? 'label' : 'purchaseValue'}
          defaultSortDir={dimension === 'month' ? 'asc' : 'desc'}
          defaultPageSize={50}
          getRowKey={r => r.key}
          toolbarExtra={
            <div className="flex items-center gap-1 overflow-x-auto">
              {([
                { id: 'master_broker', label: 'Master Broker' },
                { id: 'supplier', label: 'Supplier' },
                { id: 'area', label: 'Area' },
                { id: 'agency', label: 'Agency' },
                { id: 'grade', label: 'Grade' },
                { id: 'month', label: 'Month' }
              ] as Array<{ id: MisDimension; label: string }>).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDimension(opt.id)}
                  className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    dimension === opt.id
                      ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                      : 'bg-[#FFFFFF] text-[#334155] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB] hover:text-[#D94B5A]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          }
        />
      )}
    </div>
  );
};
