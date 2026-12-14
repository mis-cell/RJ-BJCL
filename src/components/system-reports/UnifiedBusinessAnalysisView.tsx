import React, { useMemo, useState } from 'react';
import { ChevronRight, ArrowUpDown, Award, ShieldCheck, Droplets, Clock } from 'lucide-react';
import {
  SystemReportDataset,
  ReportTransactionLine,
  PaymentOperationsVoucher,
  groupTransactionsByDimension,
  calculateMillInspectionRankings,
  isDirectBrokerName
} from '../../services/systemReportEngine';
import { TreemapChart } from '../reports/charts/TreemapChart';
import { KpiSparklineCard } from '../reports/charts/KpiSparklineCard';
import { PortraitBarColumnChart } from '../reports/charts/PortraitBarColumnChart';
import { PortraitComboChart } from '../reports/charts/PortraitComboChart';
import { BrokerPremiumDetailsModal } from './BrokerPremiumDetailsModal';

export type UnifiedAnalysisMode = 'business' | 'ranking' | 'premium';
type DimensionType = 'broker' | 'supplier' | 'agency' | 'area' | 'grade' | 'month';
type RankingPartType = 'contribution' | 'low_grade_down' | 'low_moisture' | 'low_delivery_penalty';

interface UnifiedBusinessAnalysisViewProps {
  dataset: SystemReportDataset;
  mode: UnifiedAnalysisMode;
  onDrillDown: (title: string, txns: ReportTransactionLine[]) => void;
}

function formatIndianCurrencyShort(value: number): string {
  const num = Number(value || 0);
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 10000000) {
    return `${sign}₹${(abs / 10000000).toFixed(2)} Cr`;
  }
  if (abs >= 100000) {
    return `${sign}₹${(abs / 100000).toFixed(2)} L`;
  }
  if (abs >= 1000) {
    return `${sign}₹${(abs / 1000).toFixed(1)} K`;
  }
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

function paymentVoucherToTxnLine(v: PaymentOperationsVoucher): ReportTransactionLine {
  const qtyMt = v.quantityQtl / 10;
  return {
    txnId: v.id,
    saudaNo: v.poNo,
    poNo: v.poNo,
    mrNo: v.mrNo,
    voucherNo: v.voucherNo,
    date: v.date,
    month: v.month,
    financialYear: v.financialYear,
    supplier: v.supplier,
    broker: v.broker,
    agency: v.agency,
    area: v.area,
    grade: v.grade,
    quantityMT: qtyMt,
    purchaseRate: 0,
    baseRate: 0,
    rateVariance: 0,
    rateVariancePct: 0,
    grossPurchaseValue: v.payableAmount,
    baseRateValue: v.payableAmount,
    premiumRate: v.premiumRatePerQtl,
    premiumAmount: v.premiumAmount,
    premiumPct: v.payableAmount > 0 ? (v.premiumAmount / v.payableAmount) * 100 : 0,
    deductionAmount: v.deductionAmount,
    deductionPct: v.payableAmount > 0 ? (v.deductionAmount / v.payableAmount) * 100 : 0,
    moisturePct: 0,
    gradeDownQty: 0,
    effectiveCost: v.payableAmount + v.premiumAmount - v.deductionAmount,
    realizationRate: 0,
    realizationValue: 0,
    grossProfit: 0,
    profitPct: 0,
    profitStatus: 'BREAK-EVEN',
    saudaStatus: 'COMPLETED',
    arrivalStatus: 'COMPLETED',
    inspectionStatus: 'COMPLETED',
    paymentStatus: v.paidAmount > 0 ? 'PAID' : 'PENDING',
    settlementStatus: 'SETTLED',
    arrivedWeightMT: qtyMt,
    pendingWeightMT: 0,
    paidAmount: v.paidAmount,
    pendingPayable: Math.max(0, v.payableAmount - v.paidAmount),
    claimAmount: 0,
    claimSettled: 0,
    isDelayed: false,
    isAbnormal: false,
    abnormalReasons: []
  };
}

export const UnifiedBusinessAnalysisView: React.FC<UnifiedBusinessAnalysisViewProps> = ({
  dataset,
  mode,
  onDrillDown
}) => {
  const { filtered } = dataset;
  const filteredMillInspections = dataset.filteredMillInspections || [];
  const filteredPaymentOperations = dataset.filteredPaymentOperations || [];

  // Business Analysis state (Report 2)
  const [dimension, setDimension] = useState<DimensionType>('broker');
  const [stackedMode, setStackedMode] = useState<'delivery' | 'quality'>('delivery');
  const [sortBy, setSortBy] = useState<'value' | 'qty' | 'delivery' | 'premium' | 'deduction'>('value');

  // Broker Ranking state (Report 3): Master Broker wise + 4-part selector
  const [rankingPart, setRankingPart] = useState<RankingPartType>('contribution');

  // Master Broker Rankings strictly from Mill Inspection (always Master Broker, never supplier fallback)
  const brokerMillRankings = useMemo(
    () =>
      calculateMillInspectionRankings(filteredMillInspections, 'broker', {
        useSupplierForDirectBroker: false
      }),
    [filteredMillInspections]
  );

  // Premium modal state (Report 4)
  const [selectedPremiumBroker, setSelectedPremiumBroker] = useState<{ name: string; txns: ReportTransactionLine[] } | null>(null);

  const groupedData = useMemo(() => {
    const raw = groupTransactionsByDimension(filtered, dimension, {
      useSupplierForDirectBroker: false
    });
    return [...raw].sort((a, b) => {
      if (dimension === 'month') return a.key.localeCompare(b.key);
      if (sortBy === 'qty') return b.quantityMT - a.quantityMT;
      if (sortBy === 'delivery') return b.deliveryPct - a.deliveryPct;
      if (sortBy === 'premium') return b.premiumAmount - a.premiumAmount;
      if (sortBy === 'deduction') return b.deductionAmount - a.deductionAmount;
      return b.purchaseValue - a.purchaseValue;
    });
  }, [filtered, dimension, sortBy]);

  // =========================================================================
  // REPORT 2 DATA: SAUDA CHECK POINT TO MILL INSPECTION (MASTER BROKER WISE)
  // =========================================================================
  const groupedBarData = useMemo(() => {
    const slice = dimension === 'month' ? groupedData : groupedData.slice(0, 8);
    return slice.map(g => ({
      name: g.key,
      fullName: g.key,
      contractedMT: Number(g.quantityMT.toFixed(2)),
      receivedMT: Number(g.arrivedMT.toFixed(2)),
      sharePct: Number(g.businessSharePct.toFixed(1)),
      purchaseValue: g.purchaseValue,
      deals: g.txnCount
    }));
  }, [groupedData, dimension]);

  const businessTreemapData = useMemo(() => {
    return groupedData
      .filter(g => g.purchaseValue > 0)
      .slice(0, 14)
      .map(g => ({
        name: g.key,
        size: Math.round(g.purchaseValue),
        sharePct: g.businessSharePct,
        secondaryLabel: `${g.quantityMT.toFixed(1)} MT · ${g.txnCount} POs`
      }));
  }, [groupedData]);

  const stackedColumnData = useMemo(() => {
    const sortedByMt = [...brokerMillRankings]
      .sort((a, b) => b.totalMt - a.totalMt)
      .slice(0, 8);

    return sortedByMt.map(b => {
      const cleanPct = Number(b.cleanRatePct.toFixed(1));
      const defectPct = Number(Math.max(0, 100 - cleanPct).toFixed(1));
      return {
        name: b.key,
        fullName: b.key,
        deliverySharePct: Number(b.mtSharePct.toFixed(1)),
        valueSharePct: Number(b.valueSharePct.toFixed(1)),
        cleanPct,
        defectPct,
        mrCount: b.mrCount,
        totalMt: b.totalMt
      };
    });
  }, [brokerMillRankings]);

  // =========================================================================
  // REPORT 3 DATA: MASTER BROKER RANKING (4 PARTS + TOTAL PURCHASE SHARE)
  // =========================================================================
  const rankingByPart = useMemo(() => {
    const list = [...brokerMillRankings];
    if (rankingPart === 'contribution') {
      return list.sort((a, b) => b.estimatedValue - a.estimatedValue || b.totalMt - a.totalMt);
    }
    if (rankingPart === 'low_grade_down') {
      return list.sort((a, b) => a.avgGradeDown - b.avgGradeDown || b.totalMt - a.totalMt);
    }
    if (rankingPart === 'low_moisture') {
      return list.sort((a, b) => a.avgExcessMoisture - b.avgExcessMoisture || a.avgMoisture - b.avgMoisture || b.totalMt - a.totalMt);
    }
    return list.sort((a, b) => a.totalDeliveryPenaltyAmt - b.totalDeliveryPenaltyAmt || a.avgDeliveryDelayDays - b.avgDeliveryDelayDays || b.totalMt - a.totalMt);
  }, [brokerMillRankings, rankingPart]);

  const totalPurchaseShareList = useMemo(
    () => [...brokerMillRankings].sort((a, b) => b.estimatedValue - a.estimatedValue || b.totalMt - a.totalMt),
    [brokerMillRankings]
  );

  const rankingTotals = useMemo(() => {
    const totalMrs = brokerMillRankings.reduce((s, r) => s + r.mrCount, 0);
    const totalMt = brokerMillRankings.reduce((s, r) => s + r.totalMt, 0);
    const totalValue = brokerMillRankings.reduce((s, r) => s + r.estimatedValue, 0);
    const totalPenalty = brokerMillRankings.reduce((s, r) => s + r.totalDeliveryPenaltyAmt, 0);
    const avgGd = totalMt > 0 ? brokerMillRankings.reduce((s, r) => s + r.avgGradeDown * r.totalMt, 0) / totalMt : 0;
    const avgMoist = totalMt > 0 ? brokerMillRankings.reduce((s, r) => s + r.avgMoisture * r.totalMt, 0) / totalMt : 0;
    return { totalMrs, totalMt, totalValue, totalPenalty, avgGd, avgMoist };
  }, [brokerMillRankings]);

  const rankingMonthlySparklines = useMemo(() => {
    const map = new Map<string, { mrs: number; mt: number; value: number; penalty: number }>();
    filteredMillInspections.forEach(r => {
      if (!r.month) return;
      const cur = map.get(r.month) || { mrs: 0, mt: 0, value: 0, penalty: 0 };
      cur.mrs += 1;
      cur.mt += r.receivedMt;
      cur.value += r.estimatedValue;
      cur.penalty += Number(r.deliveryPenaltyAmount || 0);
      map.set(r.month, cur);
    });
    const sorted = Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
    return {
      mrs: sorted.map(([label, v]) => ({ label, value: v.mrs })),
      mt: sorted.map(([label, v]) => ({ label, value: Number(v.mt.toFixed(1)) })),
      value: sorted.map(([label, v]) => ({ label, value: Number((v.value / 100000).toFixed(1)) })),
      penalty: sorted.map(([label, v]) => ({ label, value: Math.round(v.penalty) }))
    };
  }, [filteredMillInspections]);

  const rankingTreemapData = useMemo(() => {
    return totalPurchaseShareList
      .filter(b => b.estimatedValue > 0)
      .slice(0, 16)
      .map(b => ({
        name: b.key,
        size: Math.round(b.estimatedValue),
        sharePct: b.valueSharePct,
        secondaryLabel: `${b.totalMt.toFixed(1)} MT · ${b.mrCount} MRs`
      }));
  }, [totalPurchaseShareList]);

  const rankingComboData = useMemo(() => {
    return rankingByPart.slice(0, 8).map(b => ({
      name: b.key,
      fullName: b.key,
      receivedMT: Number(b.totalMt.toFixed(2)),
      valueCr: Number((b.estimatedValue / 10000000).toFixed(2)),
      sharePct: Number(b.valueSharePct.toFixed(1)),
      avgGradeDown: Number(b.avgGradeDown.toFixed(2)),
      avgExcessMoisture: Number(b.avgExcessMoisture.toFixed(2)),
      avgMoisture: Number(b.avgMoisture.toFixed(1)),
      deliveryPenaltyK: Number((b.totalDeliveryPenaltyAmt / 1000).toFixed(1)),
      mrCount: b.mrCount
    }));
  }, [rankingByPart]);

  const rankingStackedMetricData = useMemo(() => {
    return totalPurchaseShareList.slice(0, 8).map(b => ({
      name: b.key,
      fullName: b.key,
      gradeDownPct: Number(b.avgGradeDown.toFixed(2)),
      excessMoistPct: Number(b.avgExcessMoisture.toFixed(2)),
      penaltyPct: Number(b.deliveryPenaltyRatePct.toFixed(2)),
      mtSharePct: Number(b.mtSharePct.toFixed(1)),
      cleanPct: Number(b.cleanRatePct.toFixed(1))
    }));
  }, [totalPurchaseShareList]);

  const drillDownMasterBroker = (brokerName: string) => {
    const targetUpper = brokerName.trim().toUpperCase();
    const subTxns = filtered.filter(t => {
      if (targetUpper === 'DIRECT' || targetUpper === 'DIRECT / UNASSIGNED') {
        return isDirectBrokerName(t.broker);
      }
      return String(t.broker || 'Direct').trim().toUpperCase() === targetUpper;
    });
    onDrillDown(`MASTER BROKER: ${brokerName}`, subTxns);
  };

  // =========================================================================
  // REPORT 4 DATA: STRICTLY FROM PAYMENT OPERATIONS (payment_master + payment_details)
  // =========================================================================
  const paymentSummaryTotals = useMemo(() => {
    let payable = 0;
    let paid = 0;
    let premium = 0;
    let deduction = 0;
    filteredPaymentOperations.forEach(p => {
      payable += Number(p.payableAmount || 0);
      paid += Number(p.paidAmount || 0);
      premium += Number(p.premiumAmount || 0);
      deduction += Number(p.deductionAmount || 0);
    });
    return { payable, paid, premium, deduction };
  }, [filteredPaymentOperations]);

  const monthlyPremiumTrend = useMemo(() => {
    const map = new Map<string, { premSum: number; qtlSum: number; count: number }>();
    filteredPaymentOperations.forEach(p => {
      if (!p.month || p.premiumAmount <= 0) return;
      const cur = map.get(p.month) || { premSum: 0, qtlSum: 0, count: 0 };
      cur.premSum += p.premiumAmount;
      cur.qtlSum += p.quantityQtl > 0 ? p.quantityQtl : (p.premiumRatePerQtl > 0 ? p.premiumAmount / p.premiumRatePerQtl : 1);
      cur.count += 1;
      map.set(p.month, cur);
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, v]) => ({
        month,
        avgPremPerQtl: v.qtlSum > 0 ? Number((v.premSum / v.qtlSum).toFixed(1)) : 0,
        totalPremLakh: Number((v.premSum / 100000).toFixed(2)),
        vouchersWithPrem: v.count
      }));
  }, [filteredPaymentOperations]);

  const brokerPremiumRows = useMemo(() => {
    const map = new Map<string, {
      key: string;
      voucherCount: number;
      mrSet: Set<string>;
      quantityQtl: number;
      premiumAmount: number;
      payableAmount: number;
      vouchers: PaymentOperationsVoucher[];
    }>();

    filteredPaymentOperations.forEach((p, idx) => {
      if (Number(p.premiumAmount || 0) <= 0) return;
      const bDisplay = (p.broker && p.broker.trim() && p.broker.trim() !== '-')
        ? p.broker.trim()
        : 'Direct';
      const bKey = bDisplay.toUpperCase();
      if (!map.has(bKey)) {
        map.set(bKey, {
          key: bDisplay,
          voucherCount: 0,
          mrSet: new Set<string>(),
          quantityQtl: 0,
          premiumAmount: 0,
          payableAmount: 0,
          vouchers: []
        });
      }
      const g = map.get(bKey)!;
      g.voucherCount += 1;
      g.mrSet.add(p.mrNo || p.voucherNo || `PAY-${idx}`);
      g.quantityQtl += Number(p.quantityQtl || 0);
      g.premiumAmount += Number(p.premiumAmount || 0);
      g.payableAmount += Number(p.payableAmount || 0);
      g.vouchers.push(p);
    });

    return Array.from(map.values())
      .map(g => ({
        ...g,
        mrCount: g.mrSet.size || g.voucherCount,
        quantityMT: g.quantityQtl / 10,
        avgPremPerQtl: g.quantityQtl > 0 ? g.premiumAmount / g.quantityQtl : 0
      }))
      .sort((a, b) => b.premiumAmount - a.premiumAmount);
  }, [filteredPaymentOperations]);

  const premiumTreemapData = useMemo(() => {
    const totalPrem = brokerPremiumRows.reduce((s, r) => s + r.premiumAmount, 0);
    return brokerPremiumRows.slice(0, 14).map(b => ({
      name: b.key,
      size: Math.round(b.premiumAmount),
      sharePct: totalPrem > 0 ? (b.premiumAmount / totalPrem) * 100 : 0,
      secondaryLabel: `${b.mrCount} MRs · ₹${b.avgPremPerQtl.toFixed(1)}/Qtl`
    }));
  }, [brokerPremiumRows]);

  // =========================================================================
  // RENDER MODE 1: BUSINESS & DIMENSIONAL ANALYSIS (REPORT 2)
  // =========================================================================
  if (mode === 'business') {
    return (
      <div className="space-y-5 font-sans">
        {/* Dimension Selector Header */}
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-900">
              Business &amp; Dimensional Analysis (Master Broker Wise)
            </h3>
            <p className="text-[11px] text-slate-500">
              Sauda Check Point contracted volume reconciled directly against Mill Inspection receipts
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'broker', label: 'Master Broker' },
              { id: 'supplier', label: 'Supplier' },
              { id: 'agency', label: 'Agency' },
              { id: 'area', label: 'Area' },
              { id: 'grade', label: 'Grade' },
              { id: 'month', label: 'Month' }
            ] as Array<{ id: DimensionType; label: string }>).map(d => (
              <button
                type="button"
                key={d.id}
                onClick={() => setDimension(d.id)}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                  dimension === d.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        {/* ROW 1: Portrait 3-Column Analytics Grid (Column / Combo, Treemap Share, Stacked Column) */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <PortraitBarColumnChart
            title={`Contracted vs Received MT (${dimension === 'broker' ? 'MASTER BROKER' : dimension.toUpperCase()})`}
            subtitle="Sauda Check Point (Contracted MT) vs Mill Inspection (Received MT)"
            data={groupedBarData}
            categoryKey="name"
            variant="column"
            height={340}
            series={[
              { dataKey: 'contractedMT', name: 'Contracted MT', color: '#D94B5A' },
              { dataKey: 'receivedMT', name: 'Received MT', color: '#0f766e' }
            ]}
            valueFormatter={(val) => `${Number(val).toFixed(2)} MT`}
            tickFormatter={(v) => `${v}`}
          />

          <TreemapChart
            title={`${dimension === 'broker' ? 'Master Broker' : dimension.toUpperCase()} Share in Total Purchase`}
            subtitle="Proportional purchase value contribution across active deals"
            data={businessTreemapData}
            valueFormatter={(val) => formatIndianCurrencyShort(val)}
            height={340}
          />

          <PortraitBarColumnChart
            title="Mill Inspection Mix (Master Broker)"
            subtitle={
              stackedMode === 'delivery'
                ? 'Received MT Share % vs Rest across top Master Brokers'
                : 'Clean vs Defect-Flagged MR % across top Master Brokers'
            }
            data={stackedColumnData}
            categoryKey="name"
            variant="stacked_column"
            height={340}
            valueFormatter={(val) => `${Number(val).toFixed(1)}%`}
            tickFormatter={(v) => `${v}%`}
            series={
              stackedMode === 'delivery'
                ? [
                    { dataKey: 'deliverySharePct', name: 'Master Broker MT Share %', color: '#0f766e', stackId: 'mix' },
                    { dataKey: 'valueSharePct', name: 'Value Share %', color: '#2563eb' }
                  ]
                : [
                    { dataKey: 'cleanPct', name: 'Clean MRs %', color: '#0f766e', stackId: 'qual' },
                    { dataKey: 'defectPct', name: 'Flagged MRs %', color: '#D94B5A', stackId: 'qual' }
                  ]
            }
            rightSlot={
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
                <button
                  type="button"
                  onClick={() => setStackedMode('delivery')}
                  className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                    stackedMode === 'delivery' ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  Share %
                </button>
                <button
                  type="button"
                  onClick={() => setStackedMode('quality')}
                  className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                    stackedMode === 'quality' ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  Quality %
                </button>
              </div>
            }
          />
        </div>

        {/* UNIFIED DIMENSIONAL LEDGER TABLE */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-black uppercase text-slate-900">
                {dimension === 'broker' ? 'MASTER BROKER' : dimension.toUpperCase()} WISE BUSINESS LEDGER ({groupedData.length})
              </span>
              <span className="text-[11px] text-slate-500 ml-2">Sauda Check Point contracted vs Mill Inspection received · Click row to drill down</span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px]">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-slate-500 font-semibold">Sort:</span>
              {(['value', 'qty', 'delivery', 'premium', 'deduction'] as const).map(k => (
                <button
                  type="button"
                  key={k}
                  onClick={() => setSortBy(k)}
                  className={`px-2 py-0.5 rounded font-bold capitalize cursor-pointer ${
                    sortBy === k ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white font-bold uppercase text-[10px] tracking-wider">
                  <th className="p-2.5 w-10 text-center">#</th>
                  <th className="p-2.5">{dimension === 'broker' ? 'MASTER BROKER' : dimension.toUpperCase()}</th>
                  <th className="p-2.5 text-right">SCP POs</th>
                  <th className="p-2.5 text-right">Contract MT</th>
                  <th className="p-2.5 text-right">Mill Insp MT</th>
                  <th className="p-2.5 text-right">Purchase Share %</th>
                  <th className="p-2.5 text-right">Delivery %</th>
                  <th className="p-2.5 text-right">Avg Rate</th>
                  <th className="p-2.5 text-right">Premium (₹)</th>
                  <th className="p-2.5 text-right">Short/Exc Ded (₹)</th>
                  <th className="p-2.5 text-right">Gross Value (₹)</th>
                  <th className="p-2.5 text-center w-8"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-[11px] text-slate-700">
                {groupedData.map((row, idx) => {
                  const rowTxns = filtered.filter(t => {
                    if (dimension === 'broker') {
                      const target = row.key.trim().toUpperCase();
                      if (target === 'DIRECT' || target === 'DIRECT / UNASSIGNED') return isDirectBrokerName(t.broker);
                      return String(t.broker || 'Direct').trim().toUpperCase() === target;
                    }
                    if (dimension === 'supplier') {
                      return String(t.supplier || 'UNASSIGNED').trim().toUpperCase() === row.key.trim().toUpperCase();
                    }
                    return String(t[dimension] || 'UNASSIGNED') === row.key;
                  });
                  return (
                    <tr
                      key={row.key}
                      onClick={() => onDrillDown(`${dimension === 'broker' ? 'MASTER BROKER' : dimension.toUpperCase()}: ${row.key}`, rowTxns)}
                      className="hover:bg-slate-50 transition cursor-pointer"
                    >
                      <td className="p-2.5 text-center text-slate-400">{idx + 1}</td>
                      <td className="p-2.5 font-sans font-bold text-slate-900 max-w-[220px] truncate" title={row.key}>
                        {row.key}
                      </td>
                      <td className="p-2.5 text-right">{row.txnCount}</td>
                      <td className="p-2.5 text-right font-bold text-slate-900">{row.quantityMT.toFixed(2)}</td>
                      <td className="p-2.5 text-right text-teal-700 font-bold">{row.arrivedMT.toFixed(2)}</td>
                      <td className="p-2.5 text-right font-bold text-[#D94B5A]">{row.businessSharePct.toFixed(2)}%</td>
                      <td className="p-2.5 text-right">{row.deliveryPct.toFixed(1)}%</td>
                      <td className="p-2.5 text-right">₹{Math.round(row.avgPurchaseRate).toLocaleString('en-IN')}</td>
                      <td className="p-2.5 text-right text-amber-700">
                        {row.premiumAmount > 0 ? `₹${Math.round(row.premiumAmount).toLocaleString('en-IN')}` : '—'}
                      </td>
                      <td className="p-2.5 text-right text-rose-700">
                        {row.deductionAmount > 0 ? `₹${Math.round(row.deductionAmount).toLocaleString('en-IN')}` : '—'}
                      </td>
                      <td className="p-2.5 text-right font-bold text-slate-900">
                        ₹{Math.round(row.purchaseValue).toLocaleString('en-IN')}
                      </td>
                      <td className="p-2.5 text-center text-slate-400">
                        <ChevronRight className="w-4 h-4 mx-auto" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // RENDER MODE 2: MASTER BROKER RANKING (REPORT 3)
  // 4-Part Ranking (Total Contribution, Low Grade Down %, Low Moisture, Low Delivery Penalty)
  // + Master Broker Share in Total Purchase + Portrait Charts Only
  // =========================================================================
  if (mode === 'ranking') {
    const partConfigs: Record<RankingPartType, {
      title: string;
      comboTitle: string;
      comboBarKey: string;
      comboBarName: string;
      comboBarColor: string;
      comboLineKey: string;
      comboLineName: string;
      comboLineColor: string;
      leftFmt: (v: number) => string;
      rightFmt: (v: number) => string;
      valFmt: (v: number, name: string) => string;
    }> = {
      contribution: {
        title: 'Total Contribution',
        comboTitle: 'Top Master Brokers — Total Contribution',
        comboBarKey: 'receivedMT',
        comboBarName: 'Received MT',
        comboBarColor: '#0f766e',
        comboLineKey: 'sharePct',
        comboLineName: 'Purchase Share %',
        comboLineColor: '#D94B5A',
        leftFmt: (v) => `${v}`,
        rightFmt: (v) => `${v}%`,
        valFmt: (v, name) => (name.includes('%') ? `${Number(v).toFixed(2)}%` : `${Number(v).toFixed(2)} MT`)
      },
      low_grade_down: {
        title: 'Low Grade Down %',
        comboTitle: 'Top Master Brokers — Low Grade Down %',
        comboBarKey: 'avgGradeDown',
        comboBarName: 'Avg Grade Down %',
        comboBarColor: '#2563eb',
        comboLineKey: 'receivedMT',
        comboLineName: 'Received MT',
        comboLineColor: '#0f766e',
        leftFmt: (v) => `${v}%`,
        rightFmt: (v) => `${v} MT`,
        valFmt: (v, name) => (name.includes('%') ? `${Number(v).toFixed(2)}%` : `${Number(v).toFixed(2)} MT`)
      },
      low_moisture: {
        title: 'Low Moisture',
        comboTitle: 'Top Master Brokers — Low Moisture',
        comboBarKey: 'avgExcessMoisture',
        comboBarName: 'Excess Moisture %',
        comboBarColor: '#0284c7',
        comboLineKey: 'avgMoisture',
        comboLineName: 'Avg Moisture %',
        comboLineColor: '#d97706',
        leftFmt: (v) => `${v}%`,
        rightFmt: (v) => `${v}%`,
        valFmt: (v) => `${Number(v).toFixed(2)}%`
      },
      low_delivery_penalty: {
        title: 'Low Delivery Penalty',
        comboTitle: 'Top Master Brokers — Low Delivery Penalty',
        comboBarKey: 'deliveryPenaltyK',
        comboBarName: 'Delivery Penalty (₹ K)',
        comboBarColor: '#7c3aed',
        comboLineKey: 'receivedMT',
        comboLineName: 'Received MT',
        comboLineColor: '#0f766e',
        leftFmt: (v) => `₹${v}K`,
        rightFmt: (v) => `${v} MT`,
        valFmt: (v, name) => (name.includes('Penalty') ? `₹${Number(v).toFixed(1)} K` : `${Number(v).toFixed(2)} MT`)
      }
    };

    const activeCfg = partConfigs[rankingPart];

    return (
      <div className="space-y-5 font-sans">
        {/* KPI Sparkline Row (44. KPI Sparkline Chart) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiSparklineCard
            title="Master Brokers Active"
            value={`${brokerMillRankings.length}`}
            subtitle={`${rankingTotals.totalMrs.toLocaleString('en-IN')} Insp MRs`}
            sparkData={rankingMonthlySparklines.mrs}
            accentColor="#0f766e"
          />
          <KpiSparklineCard
            title="Total Received MT"
            value={`${rankingTotals.totalMt.toLocaleString('en-IN', { maximumFractionDigits: 2 })} MT`}
            subtitle="Mill Inspection Volume"
            sparkData={rankingMonthlySparklines.mt}
            accentColor="#2563eb"
          />
          <KpiSparklineCard
            title="Total Purchase Value"
            value={formatIndianCurrencyShort(rankingTotals.totalValue)}
            subtitle={`Avg GD ${rankingTotals.avgGd.toFixed(2)}% · Moist ${rankingTotals.avgMoist.toFixed(1)}%`}
            sparkData={rankingMonthlySparklines.value}
            accentColor="#D94B5A"
            dark
          />
          <KpiSparklineCard
            title="Total Delivery Penalty"
            value={formatIndianCurrencyShort(rankingTotals.totalPenalty)}
            subtitle="Late Delivery Claim Impact"
            sparkData={rankingMonthlySparklines.penalty}
            accentColor="#7c3aed"
          />
        </div>

        {/* 4-Part Master Broker Ranking Selector */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
          <span className="text-xs font-black uppercase tracking-wider text-slate-900">
            Master Broker Ranking Basis (4 Parts)
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'contribution', label: '1. Total Contribution', icon: Award },
              { id: 'low_grade_down', label: '2. Low Grade Down %', icon: ShieldCheck },
              { id: 'low_moisture', label: '3. Low Moisture', icon: Droplets },
              { id: 'low_delivery_penalty', label: '4. Low Delivery Penalty', icon: Clock }
            ] as Array<{ id: RankingPartType; label: string; icon: React.ComponentType<{ className?: string }> }>).map(part => {
              const Icon = part.icon;
              const isActive = rankingPart === part.id;
              return (
                <button
                  key={part.id}
                  type="button"
                  onClick={() => setRankingPart(part.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#D94B5A] text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{part.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Portrait Charts Grid (15. Treemap + 09. Combo + 07. Stacked Column) */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Chart 1: 15. Treemap Chart — Master Broker Share in Total Purchase */}
          <TreemapChart
            title="Master Broker Share in Total Purchase"
            subtitle="Purchase value & share % per Master Broker"
            data={rankingTreemapData}
            valueFormatter={(val) => formatIndianCurrencyShort(val)}
            height={350}
            onItemClick={(item) => drillDownMasterBroker(item.name)}
          />

          {/* Chart 2: 09. Combo Chart — 4-Part Ranking Leaders */}
          <PortraitComboChart
            title={activeCfg.comboTitle}
            subtitle={`Sorted by ${activeCfg.title} (Master Broker wise)`}
            data={rankingComboData}
            categoryKey="name"
            barKey={activeCfg.comboBarKey}
            barName={activeCfg.comboBarName}
            barColor={activeCfg.comboBarColor}
            lineKey={activeCfg.comboLineKey}
            lineName={activeCfg.comboLineName}
            lineColor={activeCfg.comboLineColor}
            leftTickFormatter={activeCfg.leftFmt}
            rightTickFormatter={activeCfg.rightFmt}
            valueFormatter={activeCfg.valFmt}
            height={350}
            onItemClick={(row) => row?.fullName && drillDownMasterBroker(String(row.fullName))}
          />

          {/* Chart 3: 07. Stacked Column Chart — Grade Down %, Excess Moisture %, Delivery Penalty % */}
          <PortraitBarColumnChart
            title="Defect & Penalty Profile (Top Master Brokers)"
            subtitle="Grade Down %, Excess Moisture % & Delivery Penalty % stacked"
            data={rankingStackedMetricData}
            categoryKey="name"
            variant="stacked_column"
            height={350}
            series={[
              { dataKey: 'gradeDownPct', name: 'Grade Down %', color: '#D94B5A', stackId: 'risk' },
              { dataKey: 'excessMoistPct', name: 'Excess Moist %', color: '#0284c7', stackId: 'risk' },
              { dataKey: 'penaltyPct', name: 'Delivery Penalty %', color: '#7c3aed', stackId: 'risk' }
            ]}
            valueFormatter={(val) => `${Number(val).toFixed(2)}%`}
            tickFormatter={(v) => `${v}%`}
            onBarClick={(row) => row?.fullName && drillDownMasterBroker(String(row.fullName))}
          />
        </div>

        {/* ROW 3: Ranked Broker Mill Inspection Performance Ledger (STRICTLY 4 COLUMNS) + Master Broker Purchase Share Breakdown */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* STRICT 4-COLUMN LEDGER: Rank, Broker Name, Insp MRs, Received MT */}
          <div className="xl:col-span-6 bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase text-slate-900">
                Ranked Broker Mill Inspection Performance Ledger ({rankingByPart.length})
              </span>
              <span className="text-[11px] font-bold text-[#D94B5A]">
                {activeCfg.title}
              </span>
            </div>
            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-900 text-white font-bold uppercase text-[10px]">
                  <tr>
                    <th className="p-2.5 w-14 text-center">Rank</th>
                    <th className="p-2.5">Broker Name</th>
                    <th className="p-2.5 text-right">Insp MRs</th>
                    <th className="p-2.5 text-right">Received MT</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-[11px] text-slate-700">
                  {rankingByPart.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-10 text-center text-slate-400 font-sans">
                        No Mill Inspection records match the active filters.
                      </td>
                    </tr>
                  ) : (
                    rankingByPart.map((item, idx) => (
                      <tr
                        key={item.key}
                        onClick={() => drillDownMasterBroker(item.key)}
                        className="hover:bg-slate-50 transition cursor-pointer"
                      >
                        <td className="p-2.5 text-center text-slate-500 font-bold">#{idx + 1}</td>
                        <td className="p-2.5 font-sans font-bold text-slate-900 max-w-[230px] truncate" title={item.key}>
                          {item.key}
                        </td>
                        <td className="p-2.5 text-right font-semibold">{item.mrCount}</td>
                        <td className="p-2.5 text-right font-bold text-teal-800">{item.totalMt.toFixed(2)} MT</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Master Broker Share in Total Purchase + 4-Part Metric Comparison */}
          <div className="xl:col-span-6 bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase text-slate-900">
                Master Broker Share in Total Purchase &amp; 4-Part Summary ({totalPurchaseShareList.length})
              </span>
              <span className="text-[11px] font-mono font-bold text-slate-600">
                Total: {formatIndianCurrencyShort(rankingTotals.totalValue)}
              </span>
            </div>
            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-900 text-white font-bold uppercase text-[10px]">
                  <tr>
                    <th className="p-2.5 w-10 text-center">#</th>
                    <th className="p-2.5">Master Broker</th>
                    <th className="p-2.5 text-right">Purchase Share %</th>
                    <th className="p-2.5 text-right">GD %</th>
                    <th className="p-2.5 text-right">Moist %</th>
                    <th className="p-2.5 text-right">Del. Penalty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-[11px] text-slate-700">
                  {totalPurchaseShareList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-10 text-center text-slate-400 font-sans">
                        No Master Broker purchase data found.
                      </td>
                    </tr>
                  ) : (
                    totalPurchaseShareList.map((item, idx) => (
                      <tr
                        key={item.key}
                        onClick={() => drillDownMasterBroker(item.key)}
                        className="hover:bg-slate-50 transition cursor-pointer"
                      >
                        <td className="p-2.5 text-center text-slate-400 font-bold">{idx + 1}</td>
                        <td className="p-2.5 font-sans font-bold text-slate-900 max-w-[170px] truncate" title={item.key}>
                          {item.key}
                        </td>
                        <td className="p-2.5 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <span className="font-bold text-[#D94B5A]">{item.valueSharePct.toFixed(2)}%</span>
                            <div className="w-14 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                              <div
                                className="h-full bg-[#D94B5A] rounded-full"
                                style={{ width: `${Math.min(100, item.valueSharePct * 2.2)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className={`p-2.5 text-right font-semibold ${item.avgGradeDown > 5 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {item.avgGradeDown.toFixed(2)}%
                        </td>
                        <td className={`p-2.5 text-right font-semibold ${item.avgExcessMoisture > 0.2 ? 'text-rose-700' : 'text-slate-700'}`}>
                          {item.avgMoisture.toFixed(1)}%
                        </td>
                        <td className={`p-2.5 text-right font-semibold ${item.totalDeliveryPenaltyAmt > 0 ? 'text-purple-800' : 'text-slate-400'}`}>
                          {item.totalDeliveryPenaltyAmt > 0 ? formatIndianCurrencyShort(item.totalDeliveryPenaltyAmt) : '₹0'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // RENDER MODE 3: PREMIUM & COST ANALYSIS (REPORT 4) — MASTER BROKER WISE
  // =========================================================================
  return (
    <div className="space-y-5 font-sans">
      {/* Row 1: KPI Sparkline Cards (44. KPI Sparkline Chart) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiSparklineCard
          title="Total Payable"
          value={formatIndianCurrencyShort(paymentSummaryTotals.payable)}
          subtitle={`${filteredPaymentOperations.length} Payment Vouchers`}
          sparkData={monthlyPremiumTrend.map(m => ({ label: m.month, value: m.totalPremLakh }))}
          accentColor="#0f766e"
        />
        <KpiSparklineCard
          title="Total Disbursed"
          value={formatIndianCurrencyShort(paymentSummaryTotals.paid)}
          subtitle="Paid Amount · Payment Ops"
          sparkData={monthlyPremiumTrend.map(m => ({ label: m.month, value: m.vouchersWithPrem }))}
          accentColor="#2563eb"
        />
        <KpiSparklineCard
          title="Total Premium Paid"
          value={formatIndianCurrencyShort(paymentSummaryTotals.premium)}
          subtitle={`${brokerPremiumRows.length} Master Brokers`}
          sparkData={monthlyPremiumTrend.map(m => ({ label: m.month, value: m.avgPremPerQtl }))}
          accentColor="#d97706"
          dark
        />
        <KpiSparklineCard
          title="Total Deductions"
          value={formatIndianCurrencyShort(paymentSummaryTotals.deduction)}
          subtitle="Payment Operations Less Amt"
          sparkData={monthlyPremiumTrend.map(m => ({ label: m.month, value: m.totalPremLakh }))}
          accentColor="#D94B5A"
        />
      </div>

      {/* Row 2: Portrait Charts Grid (09. Combo Chart + 15. Treemap Chart) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <PortraitComboChart
          title="Monthly Premium Trend (Avg ₹/Qtl & Total ₹ Lakh)"
          subtitle="Weighted monthly premium rate & payout strictly from Payment Operations"
          data={monthlyPremiumTrend}
          categoryKey="month"
          barKey="totalPremLakh"
          barName="Total Premium (₹ Lakh)"
          barColor="#d97706"
          lineKey="avgPremPerQtl"
          lineName="Avg Premium (₹/Qtl)"
          lineColor="#0f766e"
          leftTickFormatter={(v) => `₹${v}L`}
          rightTickFormatter={(v) => `₹${v}`}
          valueFormatter={(val, name) =>
            name.includes('Qtl') ? `₹${Number(val).toFixed(1)}/Qtl` : `₹${Number(val).toFixed(2)} L`
          }
          height={330}
        />

        <TreemapChart
          title="Master Broker Share in Total Premium"
          subtitle="Proportional premium allocation across Master Brokers"
          data={premiumTreemapData}
          valueFormatter={(val) => formatIndianCurrencyShort(val)}
          height={330}
          onItemClick={(item) => {
            const matched = brokerPremiumRows.find(b => b.key === item.name);
            if (matched) {
              setSelectedPremiumBroker({
                name: matched.key,
                txns: matched.vouchers.map(paymentVoucherToTxnLine)
              });
            }
          }}
        />
      </div>

      {/* Row 3: Master Broker Premium Ledger (Payment Operations) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <span className="text-xs font-black uppercase text-slate-900">
            Master Broker-Wise Premium Ledger ({brokerPremiumRows.length} Master Brokers)
          </span>
          <span className="text-[11px] font-mono font-bold text-amber-800">
            Total: ₹{Math.round(paymentSummaryTotals.premium).toLocaleString('en-IN')}
          </span>
        </div>
        <div className="overflow-x-auto max-h-[340px]">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-900 text-white font-bold uppercase text-[10px]">
              <tr>
                <th className="p-2.5">Master Broker</th>
                <th className="p-2.5 text-right">MRs / Vouchers</th>
                <th className="p-2.5 text-right">Qty (MT)</th>
                <th className="p-2.5 text-right">Avg ₹/Qtl</th>
                <th className="p-2.5 text-right">Total Premium (₹)</th>
                <th className="p-2.5 text-center">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-[11px]">
              {brokerPremiumRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400 font-sans">
                    No premium payments recorded in Payment Operations for the selected filter range.
                  </td>
                </tr>
              ) : (
                brokerPremiumRows.map(b => (
                  <tr
                    key={b.key}
                    onClick={() =>
                      setSelectedPremiumBroker({
                        name: b.key,
                        txns: b.vouchers.map(paymentVoucherToTxnLine)
                      })
                    }
                    className="hover:bg-amber-50/40 cursor-pointer transition"
                  >
                    <td className="p-2.5 font-sans font-bold text-slate-900">{b.key}</td>
                    <td className="p-2.5 text-right">{b.mrCount}</td>
                    <td className="p-2.5 text-right">{b.quantityMT.toFixed(2)} MT</td>
                    <td className="p-2.5 text-right text-slate-600">
                      {b.avgPremPerQtl > 0 ? `₹${b.avgPremPerQtl.toFixed(1)}` : '—'}
                    </td>
                    <td className="p-2.5 text-right font-bold text-amber-800">
                      +₹{Math.round(b.premiumAmount).toLocaleString('en-IN')}
                    </td>
                    <td className="p-2.5 text-center font-sans text-[#D94B5A] font-bold">Inspect</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedPremiumBroker && (
        <BrokerPremiumDetailsModal
          broker={selectedPremiumBroker.name}
          transactions={selectedPremiumBroker.txns}
          onClose={() => setSelectedPremiumBroker(null)}
        />
      )}
    </div>
  );
};
