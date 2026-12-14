import React, { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { SystemReportDataset, ReportTransactionLine, groupTransactionsByDimension } from '../../services/systemReportEngine';
import { KpiSparklineCard } from '../reports/charts/KpiSparklineCard';
import { PortraitComboChart } from '../reports/charts/PortraitComboChart';
import { PortraitBarColumnChart } from '../reports/charts/PortraitBarColumnChart';
import { TreemapChart } from '../reports/charts/TreemapChart';

interface Priority3OperationsProps {
  dataset: SystemReportDataset;
  onDrillDown: (title: string, txns: ReportTransactionLine[]) => void;
  defaultSubTab?: 'pipeline' | 'quality' | 'payment';
}

export const Priority3Operations: React.FC<Priority3OperationsProps> = ({
  dataset,
  onDrillDown
}) => {
  const { filtered } = dataset;
  const dashboardPipeline = dataset.dashboardPipeline;
  const filteredMillInspections = dataset.filteredMillInspections || [];
  const [stageFilter, setStageFilter] = useState<'all' | 'pending_arrival' | 'pending_insp' | 'pending_pay' | 'pending_sett' | 'exception'>('all');

  const totalPos = filtered.length;

  const stageMetrics = useMemo(() => {
    const pct = (n: number, base: number) => (base > 0 ? Number(((n / base) * 100).toFixed(1)) : 0);

    // 1. PO Lifecycle Conversion Stages — identical full pipeline numbers as Main Dashboard
    const scpCount = dashboardPipeline ? dashboardPipeline.saudaCheckPointContracts : totalPos;
    const tempCount = dashboardPipeline ? dashboardPipeline.temporaryArrivalsCount : filtered.filter(t => t.hasAmadArrival).length;
    const finalCount = dashboardPipeline ? dashboardPipeline.finalArrivalsCount : filtered.filter(t => t.hasFinalArrival).length;
    const inspCount = dashboardPipeline ? dashboardPipeline.millInspectionCount : filteredMillInspections.length;
    const payCount = dashboardPipeline ? dashboardPipeline.paymentVouchersCount : filtered.filter(t => t.paidAmount > 0).length;
    const settCount = dashboardPipeline ? dashboardPipeline.settlementCount : filtered.filter(t => t.settlementStatus === 'SETTLED').length;

    const funnelStages = [
      { id: 'sauda', stage: 'SCP', fullName: 'Sauda Check Point', volume: scpCount, conversionPct: 100 },
      { id: 'temp_arrival', stage: 'Temp Arr', fullName: 'Temporary Arrival', volume: tempCount, conversionPct: pct(tempCount, Math.max(1, scpCount)) },
      { id: 'receipt', stage: 'Final Arr', fullName: 'Final Arrival', volume: finalCount, conversionPct: pct(finalCount, Math.max(1, tempCount)) },
      { id: 'inspection', stage: 'Mill Insp', fullName: 'Mill Inspection', volume: inspCount, conversionPct: pct(inspCount, Math.max(1, finalCount)) },
      { id: 'payment', stage: 'Payment', fullName: 'Payment Operations', volume: payCount, conversionPct: pct(payCount, Math.max(1, inspCount)) },
      { id: 'settlement', stage: 'Settled', fullName: 'MR Settlement', volume: settCount, conversionPct: pct(settCount, Math.max(1, payCount)) }
    ];

    // 2. Completed vs Pending POs by Stage — strictly from Sauda Check Point (dataset.filtered)
    const receiptDone = filtered.filter(t => t.hasFinalArrival || t.arrivedWeightMT > 0).length;
    const inspDone = filtered.filter(t => t.hasInspection || t.inspectionStatus === 'COMPLETED').length;
    const payDone = filtered.filter(t => t.paymentStatus === 'PAID' || t.paidAmount > 0).length;
    const settDone = filtered.filter(t => t.settlementStatus === 'SETTLED').length;

    const stackedStageCounts = [
      { stage: 'Receipt', fullName: 'Final Arrival Receipt', completed: receiptDone, pending: Math.max(0, totalPos - receiptDone) },
      { stage: 'Mill Insp', fullName: 'Mill Inspection', completed: inspDone, pending: Math.max(0, totalPos - inspDone) },
      { stage: 'Payment', fullName: 'Payment', completed: payDone, pending: Math.max(0, totalPos - payDone) },
      { stage: 'Settlement', fullName: 'Settlement', completed: settDone, pending: Math.max(0, totalPos - settDone) }
    ];

    // 3. Quality exceptions count from Mill Inspection
    const flaggedPoSet = new Set<string>();
    filteredMillInspections.forEach(m => {
      const hasDefect =
        m.excessMoisture > 0.05 ||
        m.gradeDownPct > 0.05 ||
        m.dustPct >= 1.5 ||
        m.ncvPct >= 1.5 ||
        m.habijabiChattaRopeKg > 0 ||
        m.hasMismatch;
      if (hasDefect && m.poNo && m.poNo !== '-') {
        flaggedPoSet.add(m.poNo.trim().toUpperCase());
      }
    });

    let inspectedException = 0;
    filtered.forEach(t => {
      const pk = (t.poNo || '').trim().toUpperCase();
      if (t.hasInspection && (flaggedPoSet.has(pk) || t.hasMismatch || t.isAbnormal)) {
        inspectedException += 1;
      }
    });

    return {
      funnelStages,
      stackedStageCounts,
      receiptDone,
      inspDone,
      payDone,
      settDone,
      exceptionCount: inspectedException
    };
  }, [filtered, totalPos, dashboardPipeline, filteredMillInspections]);

  // Master Broker Pending PO Tonnage Treemap
  const masterBrokerPendingTreemap = useMemo(() => {
    const grouped = groupTransactionsByDimension(filtered, 'broker', {
      useSupplierForDirectBroker: false
    });
    const withPending = grouped
      .map(g => {
        const pendingMT = Math.max(0, g.quantityMT - g.arrivedMT);
        return {
          name: g.key,
          size: Number(pendingMT.toFixed(2)),
          secondaryLabel: `${g.txnCount} POs · ${g.deliveryPct.toFixed(0)}% recd`
        };
      })
      .filter(x => x.size > 0)
      .sort((a, b) => b.size - a.size)
      .slice(0, 14);
    const totalPending = withPending.reduce((s, r) => s + r.size, 0);
    return withPending.map(item => ({
      ...item,
      sharePct: totalPending > 0 ? (item.size / totalPending) * 100 : 0
    }));
  }, [filtered]);

  // Monthly Sparklines for Stage KPI Cards
  const stageSparklines = useMemo(() => {
    const grouped = groupTransactionsByDimension(filtered, 'month');
    return grouped
      .filter(g => g.key && g.key !== 'UNASSIGNED')
      .map(g => ({
        label: g.key,
        pos: g.txnCount,
        arrived: Number(g.arrivedMT.toFixed(1)),
        paid: Number((g.paidAmount / 100000).toFixed(1)),
        value: Number((g.purchaseValue / 100000).toFixed(1))
      }));
  }, [filtered]);

  const visibleDeals = useMemo(() => {
    return filtered.filter(t => {
      if (stageFilter === 'pending_arrival') return !t.hasInspection;
      if (stageFilter === 'pending_insp') return !t.hasInspection;
      if (stageFilter === 'pending_pay') return t.paymentStatus !== 'PAID';
      if (stageFilter === 'pending_sett') return t.settlementStatus !== 'SETTLED';
      if (stageFilter === 'exception') return t.isAbnormal || t.hasMismatch;
      return true;
    });
  }, [filtered, stageFilter]);

  return (
    <div className="space-y-5 font-sans">
      {/* ROW 1: KPI Sparkline Strip (44. KPI Sparkline Chart) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiSparklineCard
          title="Receipt Completed"
          value={`${stageMetrics.receiptDone} / ${totalPos}`}
          subtitle={`${Math.max(0, totalPos - stageMetrics.receiptDone)} POs pending arrival`}
          sparkData={stageSparklines.map(s => ({ label: s.label, value: s.arrived }))}
          accentColor="#0284c7"
          onClick={() => setStageFilter('pending_arrival')}
        />
        <KpiSparklineCard
          title="Mill Inspection Done"
          value={`${stageMetrics.inspDone} / ${totalPos}`}
          subtitle={`${Math.max(0, totalPos - stageMetrics.inspDone)} POs pending inspection`}
          sparkData={stageSparklines.map(s => ({ label: s.label, value: s.pos }))}
          accentColor="#0f766e"
          onClick={() => setStageFilter('pending_insp')}
        />
        <KpiSparklineCard
          title="Payment Completed"
          value={`${stageMetrics.payDone} / ${totalPos}`}
          subtitle={`${Math.max(0, totalPos - stageMetrics.payDone)} POs pending payment`}
          sparkData={stageSparklines.map(s => ({ label: s.label, value: s.paid }))}
          accentColor="#d97706"
          onClick={() => setStageFilter('pending_pay')}
        />
        <KpiSparklineCard
          title="Settlement Closed"
          value={`${stageMetrics.settDone} / ${totalPos}`}
          subtitle={`${stageMetrics.exceptionCount} quality exceptions flagged`}
          sparkData={stageSparklines.map(s => ({ label: s.label, value: s.value }))}
          accentColor="#7c3aed"
          dark
          onClick={() => setStageFilter('pending_sett')}
        />
      </div>

      {/* ROW 2: Portrait 3-Column Pipeline Charts (09. Combo + 07. Stacked Column + 15. Treemap) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <PortraitComboChart
          title="PO Lifecycle Stage & Conversion %"
          subtitle="SCP → Temp → Final → Mill Insp → Payment → Settlement"
          data={stageMetrics.funnelStages}
          categoryKey="stage"
          barKey="volume"
          barName="Records"
          barColor="#0f172a"
          lineKey="conversionPct"
          lineName="Stage Conversion %"
          lineColor="#D94B5A"
          leftTickFormatter={(v) => `${v}`}
          rightTickFormatter={(v) => `${v}%`}
          valueFormatter={(v, name) => (name.includes('%') ? `${Number(v).toFixed(1)}%` : `${v} records`)}
          height={320}
          onItemClick={(row) => {
            if (row.id === 'receipt' || row.id === 'temp_arrival') setStageFilter('pending_arrival');
            else if (row.id === 'inspection') setStageFilter('pending_insp');
            else if (row.id === 'payment') setStageFilter('pending_pay');
            else if (row.id === 'settlement') setStageFilter('pending_sett');
            else setStageFilter('all');
          }}
        />

        <PortraitBarColumnChart
          title="Completed vs Pending POs by Stage"
          subtitle={`Sauda Check Point (${totalPos} POs) tracked across checkpoints`}
          data={stageMetrics.stackedStageCounts}
          categoryKey="stage"
          variant="stacked_column"
          height={320}
          series={[
            { dataKey: 'completed', name: 'Completed POs', color: '#0f766e', stackId: 'st' },
            { dataKey: 'pending', name: 'Pending POs', color: '#f59e0b', stackId: 'st' }
          ]}
          valueFormatter={(val) => `${val} POs`}
          tickFormatter={(v) => `${v}`}
        />

        <TreemapChart
          title="Master Broker Pending Backlog (MT)"
          subtitle="Share of unreceived balance MT across Master Brokers"
          data={masterBrokerPendingTreemap}
          valueFormatter={(v) => `${Number(v).toFixed(2)} MT`}
          height={320}
          onItemClick={(item) =>
            onDrillDown(
              `Pending Backlog — Master Broker: ${item.name}`,
              filtered.filter(t => (t.broker || 'Direct').trim().toUpperCase() === item.name.trim().toUpperCase() && !t.hasInspection)
            )
          }
        />
      </div>

      {/* STAGE-WISE DEAL TRACKER TABLE */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-xs font-black uppercase text-slate-900">
              Sauda Check Point Lifecycle Register ({visibleDeals.length} POs)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {[
              { id: 'all' as const, label: `All (${totalPos})` },
              { id: 'pending_arrival' as const, label: `Pending Mill Insp` },
              { id: 'pending_pay' as const, label: `Pending Payment` },
              { id: 'pending_sett' as const, label: `Pending Settlement` },
              { id: 'exception' as const, label: `Exceptions (${stageMetrics.exceptionCount})` }
            ].map(tab => (
              <button
                type="button"
                key={tab.id}
                onClick={() => setStageFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                  stageFilter === tab.id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto max-h-[480px]">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-900 text-white font-bold uppercase text-[10px]">
              <tr>
                <th className="p-2.5">Date</th>
                <th className="p-2.5">PO No</th>
                <th className="p-2.5">Supplier / Master Broker</th>
                <th className="p-2.5 text-right">Contract MT</th>
                <th className="p-2.5 text-right">Mill Insp MT</th>
                <th className="p-2.5 text-right">Pending MT</th>
                <th className="p-2.5 text-center">Receipt</th>
                <th className="p-2.5 text-center">Inspection</th>
                <th className="p-2.5 text-center">Payment</th>
                <th className="p-2.5 text-center">Settlement</th>
                <th className="p-2.5 text-center w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-[11px] text-slate-700">
              {visibleDeals.slice(0, 120).map((t, idx) => (
                <tr
                  key={t.txnId || idx}
                  onClick={() => onDrillDown(`Checkpoint Audit: ${t.poNo}`, [t])}
                  className="hover:bg-slate-50 transition cursor-pointer"
                >
                  <td className="p-2.5 whitespace-nowrap text-slate-500">{t.date || '—'}</td>
                  <td className="p-2.5 font-bold text-slate-900">{t.poNo}</td>
                  <td className="p-2.5 font-sans max-w-[180px] truncate">
                    <span className="font-bold text-slate-900 block truncate">{t.supplier}</span>
                    <span className="text-[10px] text-slate-500">{t.broker}</span>
                  </td>
                  <td className="p-2.5 text-right font-bold">{t.quantityMT.toFixed(2)}</td>
                  <td className="p-2.5 text-right font-bold text-teal-700">{t.arrivedWeightMT.toFixed(2)}</td>
                  <td className="p-2.5 text-right font-bold text-amber-700">{t.pendingWeightMT.toFixed(2)}</td>
                  <td className="p-2.5 text-center font-sans text-[10px] font-bold">
                    <span className={t.arrivalStatus === 'COMPLETED' ? 'text-teal-700' : t.arrivalStatus === 'IN_TRANSIT' ? 'text-blue-700' : 'text-slate-400'}>
                      {t.arrivalStatus}
                    </span>
                  </td>
                  <td className="p-2.5 text-center font-sans text-[10px] font-bold">
                    <span className={t.hasInspection ? 'text-teal-700' : 'text-amber-700'}>
                      {t.hasInspection ? 'COMPLETED' : 'PENDING'}
                    </span>
                  </td>
                  <td className="p-2.5 text-center font-sans text-[10px] font-bold">
                    <span className={t.paymentStatus === 'PAID' ? 'text-teal-700' : t.paymentStatus === 'PARTIAL' ? 'text-amber-700' : 'text-slate-400'}>
                      {t.paymentStatus}
                    </span>
                  </td>
                  <td className="p-2.5 text-center font-sans text-[10px] font-bold">
                    <span className={t.settlementStatus === 'SETTLED' ? 'text-indigo-700' : 'text-slate-400'}>
                      {t.settlementStatus}
                    </span>
                  </td>
                  <td className="p-2.5 text-center text-slate-400">
                    <ChevronRight className="w-4 h-4 mx-auto" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
