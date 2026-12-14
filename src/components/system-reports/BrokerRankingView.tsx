import React, { useEffect, useMemo, useState } from 'react';
import { ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import {
  BrokerGroupSubBrokerRow,
  FinancialUnit,
  MillInspectionRankingRow,
  ReportExportColumn,
  SystemReportDataset,
  UNGROUPED_BROKER_GROUP_LABEL,
  calculateBrokerGroupWiseReport,
  calculateMasterBrokerPurchaseContribution,
  formatCount,
  formatCurrencyINR,
  formatPercent,
  formatQuantityMT,
  formatScore
} from '../../services/systemReportEngine';
import { MasterBrokerRankingChart } from '../reports/charts/MasterBrokerRankingChart';
import { EnterpriseDataTable, EnterpriseTableColumn } from './EnterpriseDataTable';
import { DrillDownNode } from './EnterpriseDrillDownModal';
import { ActiveReportExportPayload } from './ExecutiveOverviewView';

interface BrokerRankingViewProps {
  dataset: SystemReportDataset;
  financialUnit: FinancialUnit;
  reportingPeriodLabel: string;
  ratingFilter?: string;
  selectedBroker?: string;
  onOpenDrillDown: (node: DrillDownNode) => void;
  onExportReady: (payload: ActiveReportExportPayload) => void;
}

type GroupScope = 'ALL' | 'MAIN_GROUP' | 'UNGROUPED';

type BrokerGroupRankedRow = MillInspectionRankingRow & {
  rank: number;
};

const RATING_BADGE_CLASSES: Record<MillInspectionRankingRow['tier'], string> = {
  Excellent: 'bg-[#DCFCE7] text-[#166534] border border-[#86EFAC]',
  Good: 'bg-[#FDE7E6] text-[#D94B5A] border border-[#FBCFCB]',
  Watch: 'bg-[#FFF2CC] text-[#92400E] border border-[#F5B942]',
  Poor: 'bg-[#FEE2E2] text-[#991B1B] border border-[#FECACA]'
};

export const BrokerRankingView: React.FC<BrokerRankingViewProps> = ({
  dataset,
  financialUnit,
  reportingPeriodLabel,
  ratingFilter,
  selectedBroker,
  onOpenDrillDown,
  onExportReady
}) => {
  const [groupScope, setGroupScope] = useState<GroupScope>('ALL');
  const [expandedRowKeys, setExpandedRowKeys] = useState<Set<string>>(() => new Set());

  // Complete group-wise consolidation across 100% of filtered transactions & inspections
  const allGroupRows = useMemo(
    () =>
      calculateBrokerGroupWiseReport({
        transactions: dataset.filtered,
        millInspections: dataset.filteredMillInspections || [],
        brokerGroupMap: dataset.brokerGroupMap,
        ratingFilter
      }),
    [dataset.filtered, dataset.filteredMillInspections, dataset.brokerGroupMap, ratingFilter]
  );

  // Scoped rows for table according to Group Scope filter
  const rankingRows: BrokerGroupRankedRow[] = useMemo(() => {
    const filteredByScope = allGroupRows.filter(row => {
      if (groupScope === 'MAIN_GROUP') return row.groupType !== 'UNGROUPED';
      if (groupScope === 'UNGROUPED') return row.groupType === 'UNGROUPED';
      return true;
    });
    let mappedSeq = 0;
    return filteredByScope.map(row => ({
      ...row,
      rank: row.groupType === 'UNGROUPED' ? 0 : ++mappedSeq
    }));
  }, [allGroupRows, groupScope]);

  const groupRowByKeyUpper = useMemo(() => {
    const m = new Map<string, BrokerGroupRankedRow>();
    rankingRows.forEach(r => m.set(r.key.trim().toUpperCase(), r));
    return m;
  }, [rankingRows]);

  // Scoped transactions & inspections for Purchase Contribution chart
  const scopedDataForChart = useMemo(() => {
    const map = dataset.brokerGroupMap || {};
    const mainKeys = new Set<string>();
    Object.values(map).forEach(entry => {
      const k = String(entry?.mainBroker || '').trim().toUpperCase();
      if (k) mainKeys.add(k);
    });
    const filterByScope = <T extends { broker?: string }>(list: T[]): T[] => {
      if (groupScope === 'ALL' || mainKeys.size === 0) return list;
      if (groupScope === 'MAIN_GROUP') {
        return list.filter(item => mainKeys.has(String(item.broker || '').trim().toUpperCase()));
      }
      return list.filter(item => !mainKeys.has(String(item.broker || '').trim().toUpperCase()));
    };
    return calculateMasterBrokerPurchaseContribution(
      filterByScope(dataset.filtered),
      filterByScope(dataset.filteredMillInspections || []),
      {
        brokerGroupMap: dataset.brokerGroupMap,
        includeUngroupedBucket: true
      }
    );
  }, [dataset.filtered, dataset.filteredMillInspections, dataset.brokerGroupMap, groupScope]);

  // Summary KPIs computed over 100% of filtered groups (no excluded records)
  const kpiSummary = useMemo(() => {
    const mappedGroups = allGroupRows.filter(r => r.groupType !== 'UNGROUPED');
    const ungroupedRow = allGroupRows.find(r => r.groupType === 'UNGROUPED');
    const mappedSubCount = mappedGroups.reduce((s, r) => s + (r.subBrokerCount || 0), 0);
    const totalPoCount = allGroupRows.reduce((s, r) => s + r.poCount, 0);
    const totalPurchaseMt = allGroupRows.reduce((s, r) => s + Number(r.purchaseQtyMt || 0), 0);
    const totalPurchaseVal = allGroupRows.reduce((s, r) => s + Number(r.purchaseValue || 0), 0);
    const totalInspMrs = allGroupRows.reduce((s, r) => s + r.mrCount, 0);
    const totalReceivedMt = allGroupRows.reduce((s, r) => s + r.totalMt, 0);

    let scoreWeight = 0;
    let scoreSum = 0;
    allGroupRows.forEach(r => {
      if (r.hasInspections && r.mrCount > 0) {
        const w = r.totalMt > 0 ? r.totalMt : r.mrCount;
        scoreSum += r.performanceScore * w;
        scoreWeight += w;
      }
    });
    const weightedAvgScore = scoreWeight > 0 ? scoreSum / scoreWeight : 0;

    return {
      mappedGroupCount: mappedGroups.length,
      mappedSubCount,
      ungroupedRow,
      ungroupedBrokerCount: ungroupedRow?.subBrokerCount || 0,
      totalPoCount,
      totalPurchaseMt,
      totalPurchaseVal,
      totalInspMrs,
      totalReceivedMt,
      weightedAvgScore
    };
  }, [allGroupRows]);

  const openGroupPopup = (
    row: MillInspectionRankingRow,
    initialTab: 'associated' | 'po_register' | 'mr_wise' | 'grade_down' | 'moisture' | 'deductions' = 'associated'
  ) => {
    const heading =
      row.groupType === 'UNGROUPED'
        ? `${UNGROUPED_BROKER_GROUP_LABEL} — BROKER BREAKDOWN`
        : `${row.key} — BROKER GROUP DETAILS`;
    onOpenDrillDown({
      type: 'broker_performance',
      title: heading,
      reportingPeriod: reportingPeriodLabel,
      rankingRow: row,
      initialTab
    });
  };

  const openSubBrokerPos = (groupName: string, sub: BrokerGroupSubBrokerRow) => {
    if (sub.transactions.length > 0) {
      onOpenDrillDown({
        type: 'transactions',
        title: `${sub.subBrokerName} (${groupName}) — PURCHASE ORDERS`,
        reportingPeriod: reportingPeriodLabel,
        records: sub.transactions
      });
    } else if (sub.records.length > 0) {
      onOpenDrillDown({
        type: 'moisture_detail',
        title: `${sub.subBrokerName} (${groupName}) — MILL INSPECTIONS`,
        reportingPeriod: reportingPeriodLabel,
        records: sub.records
      });
    }
  };

  const openSubBrokerInspections = (groupName: string, sub: BrokerGroupSubBrokerRow) => {
    if (sub.records.length > 0) {
      onOpenDrillDown({
        type: 'moisture_detail',
        title: `${sub.subBrokerName} (${groupName}) — MILL INSPECTIONS`,
        reportingPeriod: reportingPeriodLabel,
        records: sub.records
      });
    } else if (sub.transactions.length > 0) {
      onOpenDrillDown({
        type: 'transactions',
        title: `${sub.subBrokerName} (${groupName}) — PURCHASE ORDERS`,
        reportingPeriod: reportingPeriodLabel,
        records: sub.transactions
      });
    }
  };

  const toggleExpandRow = (key: string) => {
    setExpandedRowKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const expandableRowKeys = useMemo(
    () => rankingRows.filter(r => (r.subBrokers?.length || 0) > 0).map(r => r.key),
    [rankingRows]
  );

  const allExpanded =
    expandableRowKeys.length > 0 && expandableRowKeys.every(k => expandedRowKeys.has(k));

  const toggleExpandAll = () => {
    if (allExpanded) {
      setExpandedRowKeys(new Set());
    } else {
      setExpandedRowKeys(new Set(expandableRowKeys));
    }
  };

  const columns: EnterpriseTableColumn<BrokerGroupRankedRow>[] = useMemo(
    () => [
      {
        key: 'rank',
        label: 'Rank',
        align: 'center',
        lockedVisible: true,
        widthClass: 'w-20',
        totalMode: 'none',
        getValue: r => (r.rank > 0 ? r.rank : 999999),
        renderCell: r =>
          r.groupType === 'UNGROUPED' ? (
            <span className="text-[11px] font-semibold text-[#92400E]">Ungrouped</span>
          ) : (
            <span
              className={`inline-flex items-center justify-center w-7 h-7 rounded-lg font-bold tabular-nums text-xs ${
                r.rank === 1
                  ? 'bg-[#FFE08A] text-[#92400E] border border-[#F5B942]'
                  : r.rank === 2
                    ? 'bg-[#FDE7E6] text-[#D94B5A] border border-[#FBCFCB]'
                    : r.rank === 3
                      ? 'bg-[#FFF2CC] text-[#92400E] border border-[#F5B942]'
                      : 'text-[#64748B]'
              }`}
            >
              {r.rank}
            </span>
          )
      },
      {
        key: 'key',
        label: 'Master Broker (Group)',
        align: 'left',
        lockedVisible: true,
        clickable: true,
        totalMode: 'none',
        onClick: r => openGroupPopup(r, 'associated'),
        getValue: r => r.key,
        renderCell: r => (
          <div className="min-w-[180px]">
            <div className={r.groupType === 'UNGROUPED' ? 'font-bold text-[#92400E]' : 'font-semibold text-[#D94B5A]'}>
              {r.key}
            </div>
            <div className="text-[11px] font-normal text-[#64748B] tabular-nums">
              {r.groupType === 'UNGROUPED'
                ? `${formatCount(r.subBrokerCount || 0)} unassigned individual broker(s)`
                : `${formatCount(r.subBrokerCount || 0)} active sub-broker(s)`}
            </div>
          </div>
        )
      },
      {
        key: 'subBrokerCount',
        label: 'Sub-Brokers',
        align: 'right',
        type: 'count',
        totalMode: 'sum',
        getValue: r => r.subBrokerCount || 0
      },
      {
        key: 'poCount',
        label: 'PO Count',
        align: 'right',
        type: 'count',
        totalMode: 'sum',
        clickable: true,
        onClick: r => openGroupPopup(r, (r.transactions?.length || 0) > 0 ? 'po_register' : 'associated'),
        getValue: r => r.poCount
      },
      {
        key: 'purchaseQtyMt',
        label: 'Purchase MT',
        align: 'right',
        type: 'mt',
        totalMode: 'sum',
        getValue: r => Number(r.purchaseQtyMt || 0)
      },
      {
        key: 'purchaseValue',
        label: 'Purchase Value',
        align: 'right',
        type: 'currency',
        totalMode: 'sum',
        getValue: r => Number(r.purchaseValue || 0)
      },
      {
        key: 'valueContributionPct',
        label: 'Share %',
        align: 'right',
        type: 'percent',
        grandTotalValue: rankingRows.reduce((s, r) => s + Number(r.valueContributionPct || 0), 0),
        getValue: r => Number(r.valueContributionPct || 0)
      },
      {
        key: 'mrCount',
        label: 'Insp MRs',
        align: 'right',
        type: 'count',
        lockedVisible: true,
        clickable: true,
        totalMode: 'sum',
        onClick: r => openGroupPopup(r, 'mr_wise'),
        getValue: r => r.mrCount
      },
      {
        key: 'totalMt',
        label: 'Received MT',
        align: 'right',
        type: 'mt',
        lockedVisible: true,
        clickable: true,
        totalMode: 'sum',
        onClick: r => openGroupPopup(r, 'mr_wise'),
        getValue: r => r.totalMt
      },
      {
        key: 'avgGradeDown',
        label: 'Avg GD %',
        align: 'right',
        type: 'percent',
        totalMode: 'none',
        getValue: r => r.avgGradeDown,
        renderCell: r => (r.hasInspections ? formatPercent(r.avgGradeDown) : '—')
      },
      {
        key: 'avgMoisture',
        label: 'Avg Moist %',
        align: 'right',
        type: 'percent',
        totalMode: 'none',
        getValue: r => r.avgMoisture,
        renderCell: r => (r.hasInspections ? formatPercent(r.avgMoisture) : '—')
      },
      {
        key: 'performanceScore',
        label: 'Score',
        align: 'right',
        type: 'score',
        lockedVisible: true,
        clickable: true,
        totalMode: 'none',
        onClick: r => openGroupPopup(r, 'mr_wise'),
        getValue: r => (r.hasInspections ? r.performanceScore : -1),
        renderCell: r => (r.hasInspections ? formatScore(r.performanceScore) : '—')
      },
      {
        key: 'tier',
        label: 'Rating',
        align: 'center',
        lockedVisible: true,
        clickable: true,
        totalMode: 'none',
        onClick: r => openGroupPopup(r, 'mr_wise'),
        getValue: r => (r.hasInspections ? r.tier : 'No Insp'),
        renderCell: r =>
          r.hasInspections ? (
            <span
              className={`inline-block px-2.5 py-0.5 rounded-md text-xs font-bold ${
                RATING_BADGE_CLASSES[r.tier]
              }`}
            >
              {r.tier}
            </span>
          ) : (
            <span className="text-xs font-medium text-[#64748B]">No Insp</span>
          )
      }
    ],
    [reportingPeriodLabel, rankingRows]
  );

  const exportColumns: ReportExportColumn<BrokerGroupRankedRow>[] = useMemo(
    () => [
      {
        key: 'rank',
        label: 'Rank',
        align: 'center',
        totalMode: 'none',
        getValue: r => (r.rank > 0 ? r.rank : 'Ungrouped')
      },
      { key: 'key', label: 'Master Broker (Group)', align: 'left', totalMode: 'none', getValue: r => r.key },
      { key: 'subBrokerCount', label: 'Sub-Brokers', align: 'right', type: 'count', totalMode: 'sum', getValue: r => r.subBrokerCount || 0 },
      { key: 'poCount', label: 'PO Count', align: 'right', type: 'count', totalMode: 'sum', getValue: r => r.poCount },
      { key: 'purchaseQtyMt', label: 'Purchase MT', align: 'right', type: 'mt', totalMode: 'sum', getValue: r => Number(r.purchaseQtyMt || 0) },
      { key: 'purchaseValue', label: 'Purchase Value', align: 'right', type: 'currency', totalMode: 'sum', getValue: r => Number(r.purchaseValue || 0) },
      { key: 'valueContributionPct', label: 'Share %', align: 'right', type: 'percent', totalMode: 'none', grandTotalValue: rankingRows.reduce((s, r) => s + Number(r.valueContributionPct || 0), 0), getValue: r => Number(r.valueContributionPct || 0) },
      { key: 'mrCount', label: 'Insp MRs', align: 'right', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
      { key: 'totalMt', label: 'Received MT', align: 'right', type: 'mt', totalMode: 'sum', getValue: r => r.totalMt },
      { key: 'avgGradeDown', label: 'Avg GD %', align: 'right', type: 'percent', totalMode: 'none', getValue: r => (r.hasInspections ? r.avgGradeDown : 0) },
      { key: 'avgMoisture', label: 'Avg Moist %', align: 'right', type: 'percent', totalMode: 'none', getValue: r => (r.hasInspections ? r.avgMoisture : 0) },
      { key: 'performanceScore', label: 'Score', align: 'right', type: 'score', totalMode: 'none', getValue: r => (r.hasInspections ? r.performanceScore : 0) },
      { key: 'tier', label: 'Rating', align: 'center', totalMode: 'none', getValue: r => (r.hasInspections ? r.tier : 'No Insp') }
    ],
    [rankingRows]
  );

  useEffect(() => {
    onExportReady({
      filenameBase: 'broker_group_wise_ranking',
      reportName: `BROKER GROUP-WISE RANKING (${rankingRows.length})`,
      columns: exportColumns,
      rows: rankingRows
    });
  }, [rankingRows, exportColumns, onExportReady]);

  const renderSubBrokerBreakdown = (groupRow: BrokerGroupRankedRow) => {
    const subs = groupRow.subBrokers || [];
    const mappedSubs = groupRow.mappedSubBrokers || [];
    return (
      <div className="px-6 py-3 bg-[#FFF8F6] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-semibold text-[#171717]">
            {groupRow.groupType === 'UNGROUPED'
              ? `Ungrouped Individual Brokers (${formatCount(subs.length)})`
              : `Sub-Broker Breakdown for ${groupRow.key} (${formatCount(subs.length)} active)`}
          </div>
          {mappedSubs.length > 0 && (
            <div className="text-[11px] text-[#64748B]">
              broker_gropu mapping: <span className="font-medium text-[#262626]">{mappedSubs.join(' · ')}</span>
            </div>
          )}
        </div>

        <div className="overflow-x-auto border border-[#E5E7EB] rounded-lg bg-[#FFFFFF]">
          <table className="w-full border-collapse text-xs tabular-nums">
            <thead>
              <tr className="bg-[#FFF2CC] text-[#111111] border-b border-[#E5E7EB]">
                <th className="px-3 py-2 text-left font-bold">Sub-Broker / Broker Name</th>
                <th className="px-3 py-2 text-right font-bold">PO Count</th>
                <th className="px-3 py-2 text-right font-bold">Purchase MT</th>
                <th className="px-3 py-2 text-right font-bold">Purchase Value</th>
                <th className="px-3 py-2 text-right font-bold">Group Share %</th>
                <th className="px-3 py-2 text-right font-bold">Insp MRs</th>
                <th className="px-3 py-2 text-right font-bold">Received MT</th>
                <th className="px-3 py-2 text-right font-bold">Avg GD %</th>
                <th className="px-3 py-2 text-right font-bold">Avg Moist %</th>
                <th className="px-3 py-2 text-right font-bold">Score</th>
                <th className="px-3 py-2 text-center font-bold">Rating</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB]">
              {subs.map(sub => (
                <tr
                  key={sub.subBrokerName}
                  onClick={() => openSubBrokerPos(groupRow.key, sub)}
                  className="hover:bg-[#FFFBEB] cursor-pointer transition-colors"
                >
                  <td className="px-3 py-1.5 text-left font-semibold text-[#D94B5A] hover:underline">
                    {sub.subBrokerName}
                    {sub.isMainSelf && (
                      <span className="ml-1.5 text-[11px] font-normal text-[#64748B]">(Main Broker Self)</span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right">{formatCount(sub.poCount)}</td>
                  <td className="px-3 py-1.5 text-right">{formatQuantityMT(sub.purchaseQtyMt)}</td>
                  <td className="px-3 py-1.5 text-right">{formatCurrencyINR(sub.purchaseValue, financialUnit)}</td>
                  <td className="px-3 py-1.5 text-right font-medium">{formatPercent(sub.groupValueSharePct)}</td>
                  <td
                    className="px-3 py-1.5 text-right font-semibold text-[#D94B5A] hover:underline"
                    onClick={e => {
                      e.stopPropagation();
                      openSubBrokerInspections(groupRow.key, sub);
                    }}
                  >
                    {formatCount(sub.mrCount)}
                  </td>
                  <td className="px-3 py-1.5 text-right">{formatQuantityMT(sub.receivedMt)}</td>
                  <td className="px-3 py-1.5 text-right">
                    {sub.hasInspections ? formatPercent(sub.avgGradeDown) : '—'}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    {sub.hasInspections ? formatPercent(sub.avgMoisture) : '—'}
                  </td>
                  <td className="px-3 py-1.5 text-right font-semibold">
                    {sub.hasInspections ? formatScore(sub.performanceScore) : '—'}
                  </td>
                  <td className="px-3 py-1.5 text-center">
                    {sub.hasInspections ? (
                      <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${RATING_BADGE_CLASSES[sub.tier]}`}>
                        {sub.tier}
                      </span>
                    ) : (
                      <span className="text-[11px] text-[#64748B]">No Insp</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Group-Wise Consolidated KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl px-4 py-3">
          <div className="text-xs font-medium text-[#64748B]">Active Broker Groups</div>
          <div className="text-xl font-bold text-[#171717] mt-0.5 tabular-nums">
            {formatCount(kpiSummary.mappedGroupCount)} Main Groups
          </div>
          <div className="text-xs text-[#64748B] mt-1 tabular-nums">
            {formatCount(kpiSummary.mappedSubCount)} Sub-Brokers · Source: broker_gropu
          </div>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl px-4 py-3">
          <div className="text-xs font-medium text-[#64748B]">Consolidated Purchase</div>
          <div className="text-xl font-bold text-[#171717] mt-0.5 tabular-nums">
            {formatCurrencyINR(kpiSummary.totalPurchaseVal, financialUnit)}
          </div>
          <div className="text-xs text-[#64748B] mt-1 tabular-nums">
            {formatQuantityMT(kpiSummary.totalPurchaseMt)} MT · {formatCount(kpiSummary.totalPoCount)} POs (100% included)
          </div>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl px-4 py-3">
          <div className="text-xs font-medium text-[#64748B]">Mill Inspection Performance</div>
          <div className="text-xl font-bold text-[#171717] mt-0.5 tabular-nums">
            {formatQuantityMT(kpiSummary.totalReceivedMt)} MT
          </div>
          <div className="text-xs text-[#64748B] mt-1 tabular-nums">
            {formatCount(kpiSummary.totalInspMrs)} Inspected MRs · Avg Score {formatScore(kpiSummary.weightedAvgScore)}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (kpiSummary.ungroupedRow) {
              openGroupPopup(kpiSummary.ungroupedRow, 'associated');
            }
          }}
          disabled={!kpiSummary.ungroupedRow}
          className={`text-left border rounded-xl px-4 py-3 transition-colors ${
            kpiSummary.ungroupedRow
              ? 'bg-[#FFFBEB] border-[#F5B942] hover:bg-[#FFF2CC] cursor-pointer'
              : 'bg-[#FFFFFF] border-[#E5E7EB] cursor-default'
          }`}
        >
          <div className="text-xs font-medium text-[#64748B]">Ungrouped / Unassigned Brokers</div>
          <div className="text-xl font-bold text-[#92400E] mt-0.5 tabular-nums">
            {kpiSummary.ungroupedRow
              ? formatPercent(kpiSummary.ungroupedRow.valueContributionPct || 0)
              : '0.00%'}
          </div>
          <div className="text-xs text-[#64748B] mt-1 tabular-nums">
            {kpiSummary.ungroupedRow
              ? `${formatCount(kpiSummary.ungroupedBrokerCount)} Brokers · ${formatCount(kpiSummary.ungroupedRow.poCount)} POs · Click to inspect`
              : 'All filtered transactions mapped'}
          </div>
        </button>
      </div>

      {/* Master Broker Wise Contribution Chart */}
      <MasterBrokerRankingChart
        data={scopedDataForChart}
        financialUnit={financialUnit}
        selectedBroker={selectedBroker}
        onBrokerSelect={(row, metric) => {
          const matchedGroup = groupRowByKeyUpper.get(row.brokerName.trim().toUpperCase());
          if (matchedGroup) {
            openGroupPopup(matchedGroup, 'associated');
            return;
          }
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
          });
        }}
      />

      {/* Consolidated Broker Group-Wise Performance Table with Inline Expandable Sub-Brokers */}
      <EnterpriseDataTable
        title={`BROKER GROUP-WISE RANKING & CONSOLIDATION (${formatCount(rankingRows.length)})`}
        columns={columns}
        exportColumns={exportColumns}
        rows={rankingRows}
        financialUnit={financialUnit}
        exportFileName="broker_group_wise_ranking"
        exportMeta={{
          reportName: `BROKER GROUP-WISE RANKING (${rankingRows.length})`,
          reportingPeriod: reportingPeriodLabel,
          orientation: 'landscape'
        }}
        highlightTopRows={3}
        defaultPageSize={100}
        getRowKey={r => r.key}
        onRowClick={r => openGroupPopup(r, 'associated')}
        isRowExpandable={r => (r.subBrokers?.length || 0) > 0}
        renderExpandedRow={renderSubBrokerBreakdown}
        expandedRowKeys={expandedRowKeys}
        onToggleExpandRow={toggleExpandRow}
        toolbarExtra={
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
                  onClick={() => setGroupScope(opt.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    groupScope === opt.id
                      ? 'bg-[#D94B5A] text-white'
                      : 'text-[#404040] hover:bg-[#FFF2CC]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {expandableRowKeys.length > 0 && (
              <button
                type="button"
                onClick={toggleExpandAll}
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
        }
      />
    </div>
  );
};
