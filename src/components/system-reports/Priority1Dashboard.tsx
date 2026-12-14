import React, { useMemo, useState } from 'react';
import { Table2, Info } from 'lucide-react';
import { SystemReportDataset, ReportTransactionLine, groupTransactionsByDimension } from '../../services/systemReportEngine';
import { DrillDownViewMode } from './DrillDownModal';
import { AllPoReportView } from './AllPoReportView';
import { KpiSparklineCard } from '../reports/charts/KpiSparklineCard';
import { TreemapChart } from '../reports/charts/TreemapChart';
import { PortraitComboChart } from '../reports/charts/PortraitComboChart';
import { PortraitBarColumnChart } from '../reports/charts/PortraitBarColumnChart';

interface Priority1DashboardProps {
  dataset: SystemReportDataset;
  onDrillDown: (title: string, txns: ReportTransactionLine[], viewMode?: DrillDownViewMode) => void;
}

function formatInrShort(value: number): string {
  const abs = Math.abs(value || 0);
  if (abs >= 10000000) return `₹${(value / 10000000).toFixed(2)} Cr`;
  if (abs >= 100000) return `₹${(value / 100000).toFixed(2)} L`;
  return `₹${Math.round(value).toLocaleString('en-IN')}`;
}

export const Priority1Dashboard: React.FC<Priority1DashboardProps> = ({
  dataset,
  onDrillDown
}) => {
  const { metrics, filtered } = dataset;
  const eo = dataset.executiveOverview || {
    contractedVolumeMT: metrics.totalQuantityMT,
    scpPoCount: metrics.totalPOCount,
    paymentPayableAmt: metrics.totalPurchaseValue,
    paymentVoucherCount: 0,
    paymentPaidAmt: metrics.totalPayment,
    paymentPremiumAmt: metrics.totalPremium,
    paymentPremiumMrCount: metrics.premiumMRCount,
    shortExcessDeductionAmt: metrics.totalDeduction,
    shortExcessPoCount: 0,
    scpInMillInspectionUniqueCount: filtered.filter(t => t.hasInspection).length,
    scpTotalSaudaCount: filtered.length,
    scpUniqueSuppliers: metrics.totalSupplierCount,
    scpUniqueBrokers: metrics.totalBrokerCount,
    scpUniqueAgencies: metrics.totalAgencyCount,
    scpUniqueAreas: metrics.totalAreaCount,
    scpUniqueGrades: metrics.totalGradeCount,
    pendingArrivalCount: filtered.filter(t => !t.hasInspection).length,
    inspectionPendingCount: metrics.millInspectionPendingCount,
    settlementPendingCount: metrics.settlementPendingCount
  };
  const [showAllPoRegister, setShowAllPoRegister] = useState(false);
  const [showFormulaGuide, setShowFormulaGuide] = useState(false);

  // Monthly Trend Data (Combo Chart + KPI Sparklines)
  const monthlyTrendData = useMemo(() => {
    const grouped = groupTransactionsByDimension(filtered, 'month');
    return grouped
      .filter(g => g.key && g.key !== 'UNASSIGNED')
      .map(g => ({
        month: g.key,
        contractedMT: Number(g.quantityMT.toFixed(2)),
        receivedMT: Number(g.arrivedMT.toFixed(2)),
        pendingMT: Number(Math.max(0, g.quantityMT - g.arrivedMT).toFixed(2)),
        valueCr: Number((g.purchaseValue / 10000000).toFixed(2)),
        paidCr: Number((g.paidAmount / 10000000).toFixed(2)),
        premiumK: Number((g.premiumAmount / 1000).toFixed(1)),
        deductionK: Number((g.deductionAmount / 1000).toFixed(1)),
        inspCount: g.txnCount
      }));
  }, [filtered]);

  // Master Broker Purchase Share (15. Treemap Chart)
  const masterBrokerTreemap = useMemo(() => {
    const grouped = groupTransactionsByDimension(filtered, 'broker', {
      useSupplierForDirectBroker: false
    });
    const totalVal = grouped.reduce((s, g) => s + g.purchaseValue, 0);
    return grouped
      .filter(g => g.purchaseValue > 0)
      .slice(0, 15)
      .map(g => ({
        name: g.key,
        size: Math.round(g.purchaseValue),
        sharePct: totalVal > 0 ? (g.purchaseValue / totalVal) * 100 : 0,
        secondaryLabel: `${g.quantityMT.toFixed(1)} MT · ${g.txnCount} POs`
      }));
  }, [filtered]);

  // Master Broker Volume Fulfillment Mix (07. Stacked Column Chart)
  const fulfillmentStackedData = useMemo(() => {
    const grouped = groupTransactionsByDimension(filtered, 'broker', {
      useSupplierForDirectBroker: false
    });
    return grouped
      .slice(0, 8)
      .map(g => {
        const rec = Math.max(0, Number(g.arrivedMT.toFixed(2)));
        const pending = Math.max(0, Number((g.quantityMT - rec).toFixed(2)));
        return {
          name: g.key,
          fullName: g.key,
          receivedMT: rec,
          pendingMT: pending
        };
      });
  }, [filtered]);

  return (
    <div className="space-y-5 font-sans">
      {/* Formula Transparency Toggle */}
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
          Executive Summary · {eo.scpPoCount} Active Sauda Check Point Contracts (Void/Cancelled Excluded)
        </span>
        <button
          type="button"
          onClick={() => setShowFormulaGuide(prev => !prev)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 cursor-pointer transition"
        >
          <Info className="w-3.5 h-3.5 text-[#D94B5A]" />
          <span>{showFormulaGuide ? 'Hide Card Calculation Logic' : 'How Cards Are Calculated'}</span>
        </button>
      </div>

      {showFormulaGuide && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs text-xs space-y-2">
          <div className="font-black uppercase tracking-wider text-slate-900 text-[11px]">
            Executive Overview — Authoritative Card Formula &amp; Section Mapping
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600 uppercase text-[10px]">
                <tr>
                  <th className="p-2">Card / Metric</th>
                  <th className="p-2">Exact Logic</th>
                  <th className="p-2">Authoritative Section / Table</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                <tr>
                  <td className="p-2 font-bold text-slate-900">Contracted Volume</td>
                  <td className="p-2 font-mono">SUM(total_contract_mt) across active Sauda Check Point POs only</td>
                  <td className="p-2">Sauda Check Point (sauda_check_point)</td>
                </tr>
                <tr>
                  <td className="p-2 font-bold text-slate-900">Purchase Value</td>
                  <td className="p-2 font-mono">SUM(Payable Amt) across active Payment Operations vouchers</td>
                  <td className="p-2">Payment Operations (payment_master)</td>
                </tr>
                <tr>
                  <td className="p-2 font-bold text-slate-900">Disbursed Payment</td>
                  <td className="p-2 font-mono">SUM(Paid Amount) across active Payment Operations vouchers</td>
                  <td className="p-2">Payment Operations (payment_master)</td>
                </tr>
                <tr>
                  <td className="p-2 font-bold text-slate-900">Total Premium</td>
                  <td className="p-2 font-mono">SUM(Premium) &amp; unique MRs with premium from Payment Operations</td>
                  <td className="p-2">Payment Operations (payment_master, payment_details)</td>
                </tr>
                <tr>
                  <td className="p-2 font-bold text-slate-900">Total Short &amp; Excess Deductions</td>
                  <td className="p-2 font-mono">SUM(Extra &amp; Short Weight &amp; Rate Settlement deductions) per PO</td>
                  <td className="p-2">Sauda Check Point (Extra &amp; Short Weight &amp; Rate Settlement)</td>
                </tr>
                <tr>
                  <td className="p-2 font-bold text-slate-900">Flagged Deals (SCP vs Mill Insp.)</td>
                  <td className="p-2 font-mono">Unique Sauda Check Point Saudas present in Mill Inspection / Total SCP Saudas</td>
                  <td className="p-2">Sauda Check Point ∩ Mill Inspection</td>
                </tr>
                <tr>
                  <td className="p-2 font-bold text-slate-900">Suppliers / Master Brokers / Areas / Grades</td>
                  <td className="p-2 font-mono">COUNT(DISTINCT entity) strictly from Sauda Check Point</td>
                  <td className="p-2">Sauda Check Point (sauda_check_point)</td>
                </tr>
                <tr>
                  <td className="p-2 font-bold text-slate-900">Agencies</td>
                  <td className="p-2 font-mono">COUNT(DISTINCT AGENCY Name) from Purchase Order Details (Items Table Matrix)</td>
                  <td className="p-2">Purchase Order Details (sauda_check_point_details)</td>
                </tr>
                <tr>
                  <td className="p-2 font-bold text-slate-900">Pending Arrival</td>
                  <td className="p-2 font-mono">COUNT(DISTINCT P.O. No.) in Sauda Check Point NOT present in Mill Inspection</td>
                  <td className="p-2">Sauda Check Point − Mill Inspection</td>
                </tr>
                <tr>
                  <td className="p-2 font-bold text-slate-900">Inspection Pending</td>
                  <td className="p-2 font-mono">Final Arrival Count − Mill Inspection Count</td>
                  <td className="p-2">Final Arrival − Mill Inspection</td>
                </tr>
                <tr>
                  <td className="p-2 font-bold text-slate-900">Settlement Pending</td>
                  <td className="p-2 font-mono">COUNT(DISTINCT P.O. No.) in Mill Inspection NOT present in Settlement</td>
                  <td className="p-2">Mill Inspection − Settlement (mr_settlement_master)</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TOP EXECUTIVE KPI SPARKLINE STRIP (44. KPI Sparkline Chart) ================= */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <KpiSparklineCard
          title="Contracted Volume"
          value={`${eo.contractedVolumeMT.toLocaleString('en-IN', { maximumFractionDigits: 2 })} MT`}
          subtitle={`${eo.scpPoCount} POs · ${eo.scpUniqueBrokers} Master Brokers`}
          sparkData={monthlyTrendData.map(m => ({ label: m.month, value: m.contractedMT }))}
          accentColor="#0f766e"
          onClick={() => onDrillDown('Sauda Check Point Contracted Volume', filtered, 'sauda_quantity')}
        />
        <KpiSparklineCard
          title="Purchase Value"
          value={`₹${(eo.paymentPayableAmt / 10000000).toFixed(2)} Cr`}
          subtitle={`${eo.paymentVoucherCount} Payment Vouchers · Payable`}
          sparkData={monthlyTrendData.map(m => ({ label: m.month, value: m.valueCr }))}
          accentColor="#34d399"
          dark
          onClick={() => onDrillDown('Payment Operations — Payable Contracts', filtered)}
        />
        <KpiSparklineCard
          title="Disbursed Payment"
          value={`₹${(eo.paymentPaidAmt / 10000000).toFixed(2)} Cr`}
          subtitle="Paid Amount · Payment Ops"
          sparkData={monthlyTrendData.map(m => ({ label: m.month, value: m.paidCr }))}
          accentColor="#0f766e"
          onClick={() => onDrillDown('Disbursed Payment Contracts', filtered.filter(t => t.paidAmount > 0))}
        />
        <KpiSparklineCard
          title="Total Premium"
          value={`₹${Math.round(eo.paymentPremiumAmt).toLocaleString('en-IN')}`}
          subtitle={`${eo.paymentPremiumMrCount} MRs with premium`}
          sparkData={monthlyTrendData.map(m => ({ label: m.month, value: m.premiumK }))}
          accentColor="#d97706"
          onClick={() => onDrillDown('Premium Paid Contracts', filtered.filter(t => t.premiumAmount > 0))}
        />
        <KpiSparklineCard
          title="Short & Excess Deductions"
          value={`₹${Math.round(eo.shortExcessDeductionAmt).toLocaleString('en-IN')}`}
          subtitle={`${eo.shortExcessPoCount} POs · Extra & Short Wt/Rate`}
          sparkData={monthlyTrendData.map(m => ({ label: m.month, value: m.deductionK }))}
          accentColor="#D94B5A"
          onClick={() => onDrillDown('Short & Excess Weight/Rate Deduction POs', filtered.filter(t => t.deductionAmount > 0))}
        />
        <KpiSparklineCard
          title="Flagged Deals"
          value={`${eo.scpInMillInspectionUniqueCount} / ${eo.scpTotalSaudaCount}`}
          subtitle={`Unique SCP in Mill Insp · ${eo.pendingArrivalCount} open`}
          sparkData={monthlyTrendData.map(m => ({ label: m.month, value: m.inspCount }))}
          accentColor="#e11d48"
          onClick={() => onDrillDown('Sauda Check Point Contracts Present in Mill Inspection', filtered.filter(t => t.hasInspection))}
        />
      </div>

      {/* ================= PRIMARY PORTRAIT CHARTS (15. TREEMAP, 09. COMBO, 07. STACKED COLUMN) ================= */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <TreemapChart
          title="Master Broker Share in Total Purchase"
          subtitle="Proportional contracted purchase value across Master Brokers"
          data={masterBrokerTreemap}
          valueFormatter={(v) => formatInrShort(v)}
          height={330}
          onItemClick={(item) =>
            onDrillDown(
              `Master Broker: ${item.name}`,
              filtered.filter(t => (t.broker || 'Direct').trim().toUpperCase() === item.name.trim().toUpperCase())
            )
          }
        />

        <PortraitComboChart
          title="Monthly Contracted vs Received MT & Value"
          subtitle="Monthly tonnage fulfillment bars paired with Purchase Value (₹ Cr)"
          data={monthlyTrendData}
          categoryKey="month"
          secondaryBarKey="contractedMT"
          secondaryBarName="Contracted MT"
          secondaryBarColor="#D94B5A"
          barKey="receivedMT"
          barName="Received MT"
          barColor="#0f766e"
          lineKey="valueCr"
          lineName="Value (₹ Cr)"
          lineColor="#2563eb"
          leftTickFormatter={(v) => `${v}`}
          rightTickFormatter={(v) => `₹${v}Cr`}
          valueFormatter={(v, name) => (name.includes('Cr') ? `₹${Number(v).toFixed(2)} Cr` : `${Number(v).toFixed(2)} MT`)}
          height={330}
        />

        <PortraitBarColumnChart
          title="Fulfillment Mix by Master Broker"
          subtitle="Received vs Pending MT stacked across top Master Brokers"
          data={fulfillmentStackedData}
          categoryKey="name"
          variant="stacked_column"
          height={330}
          series={[
            { dataKey: 'receivedMT', name: 'Received MT', color: '#0f766e', stackId: 'vol' },
            { dataKey: 'pendingMT', name: 'Pending MT', color: '#d97706', stackId: 'vol' }
          ]}
          valueFormatter={(val) => `${Number(val).toFixed(2)} MT`}
          tickFormatter={(v) => `${v}`}
          onBarClick={(row) => {
            if (!row?.fullName) return;
            onDrillDown(
              `Master Broker: ${row.fullName}`,
              filtered.filter(t => (t.broker || 'Direct').trim().toUpperCase() === String(row.fullName).trim().toUpperCase())
            );
          }}
        />
      </div>

      {/* ================= SOURCING FOOTPRINT & STAGE HEALTH STRIP ================= */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
              Sourcing Footprint &amp; Stage Backlog
            </h4>
            <p className="text-[11px] text-slate-500">Unique entities from Sauda Check Point &amp; live stage backlog counts</p>
          </div>
          <button
            type="button"
            onClick={() => setShowAllPoRegister(prev => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 transition cursor-pointer"
          >
            <Table2 className="w-3.5 h-3.5 text-[#D94B5A]" />
            <span>{showAllPoRegister ? 'Hide Consolidated PO Register' : `Open Consolidated PO Register (${dataset.allPoSummary.totalCount})`}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-xs">
          {[
            { label: 'Suppliers', value: String(eo.scpUniqueSuppliers), sub: 'Unique in SCP', onClick: () => onDrillDown('Unique Sourcing Suppliers (Sauda Check Point)', filtered, 'suppliers') },
            { label: 'Master Brokers', value: String(eo.scpUniqueBrokers), sub: 'Unique Master Brokers', onClick: () => onDrillDown('Unique Sourcing Master Brokers (Sauda Check Point)', filtered, 'brokers') },
            { label: 'Agencies', value: String(eo.scpUniqueAgencies), sub: 'PO Items Matrix Name', onClick: () => onDrillDown('Unique Purchasing Agencies (Purchase Order Details Items Table Matrix)', filtered, 'agencies') },
            { label: 'Areas', value: String(eo.scpUniqueAreas), sub: 'Unique in SCP', onClick: () => onDrillDown('Unique Sourcing Areas (Sauda Check Point)', filtered, 'areas') },
            { label: 'Grades', value: String(eo.scpUniqueGrades), sub: 'Unique in SCP', onClick: () => onDrillDown('Unique Quality Grades (Sauda Check Point)', filtered, 'grades') },
            { label: 'Pending Arrival', value: `${eo.pendingArrivalCount}`, sub: 'SCP PO not in Mill Insp', onClick: () => onDrillDown('Pending Arrival (SCP P.O. Not Present in Mill Inspection)', filtered.filter(t => !t.hasInspection)) },
            { label: 'Inspection Pending', value: `${eo.inspectionPendingCount}`, sub: eo.finalArrivalCount !== undefined && eo.millInspectionCount !== undefined ? `${eo.finalArrivalCount} − ${eo.millInspectionCount} (Final − Insp)` : 'Final Arrival − Mill Insp', onClick: () => onDrillDown('Inspection Pending (Final Arrival − Mill Inspection)', filtered.filter(t => t.hasFinalArrival && !t.hasInspection)) },
            { label: 'Settlement Pending', value: `${eo.settlementPendingCount}`, sub: 'Mill Insp PO not Settled', onClick: () => onDrillDown('Settlement Pending (Mill Inspection P.O. Not in Settlement)', filtered.filter(t => t.hasInspection && t.settlementStatus !== 'SETTLED')) }
          ].map(item => (
            <button
              type="button"
              key={item.label}
              onClick={item.onClick}
              className="text-left p-2.5 rounded-lg border border-slate-200 hover:border-slate-400 bg-slate-50/50 hover:bg-white transition cursor-pointer"
            >
              <span className="text-[10px] font-bold uppercase text-slate-500 block">{item.label}</span>
              <span className="text-base font-black font-mono tabular-nums text-slate-900 mt-0.5 block">{item.value}</span>
              <span className="text-[10px] text-slate-500 block truncate">{item.sub}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ================= OPTIONAL CONSOLIDATED PO REGISTER (NO SEPARATE DUPLICATE TAB) ================= */}
      {showAllPoRegister && (
        <div className="pt-1">
          <AllPoReportView dataset={dataset} />
        </div>
      )}
    </div>
  );
};
