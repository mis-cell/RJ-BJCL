import React, { useEffect, useMemo } from 'react';
import {
  FinancialUnit,
  MillInspectionRankingRow,
  ReportExportColumn,
  SystemReportDataset,
  calculateMasterBrokerPurchaseContribution,
  calculateMillInspectionRankings,
  formatCount,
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
  // Main Brokers defined in `broker_gropu` (all sub-brokers & mapped suppliers roll up into their Main Broker)
  const mainBrokerKeySet = useMemo(() => {
    const map = dataset.brokerGroupMap || {};
    const keys = new Set<string>();
    Object.values(map).forEach(entry => {
      const k = String(entry?.mainBroker || '').trim().toUpperCase();
      if (k) keys.add(k);
    });
    return keys;
  }, [dataset.brokerGroupMap]);

  const groupedTransactions = useMemo(() => {
    if (mainBrokerKeySet.size === 0) return dataset.filtered;
    return dataset.filtered.filter(t => mainBrokerKeySet.has(String(t.broker || '').trim().toUpperCase()));
  }, [dataset.filtered, mainBrokerKeySet]);

  const groupedMillInspections = useMemo(() => {
    const all = dataset.filteredMillInspections || [];
    if (mainBrokerKeySet.size === 0) return all;
    return all.filter(m => mainBrokerKeySet.has(String(m.broker || '').trim().toUpperCase()));
  }, [dataset.filteredMillInspections, mainBrokerKeySet]);

  // 1. Purchase Contribution Chart strictly by broker_gropu Main Broker
  const purchaseContributions = useMemo(
    () =>
      calculateMasterBrokerPurchaseContribution(
        groupedTransactions,
        groupedMillInspections
      ),
    [groupedTransactions, groupedMillInspections]
  );

  // 2. Broker Performance Ranking Table strictly by broker_gropu Main Broker
  const rankingRows = useMemo(() => {
    const raw = calculateMillInspectionRankings(groupedMillInspections, 'broker');
    const filtered = ratingFilter
      ? raw.filter(r => r.tier.toUpperCase() === ratingFilter.trim().toUpperCase())
      : raw;
    return filtered.map((row, idx) => ({
      ...row,
      rank: idx + 1
    }));
  }, [groupedMillInspections, ratingFilter]);

  type RankedWithIndex = MillInspectionRankingRow & { rank: number };

  const openPerfPopup = (
    row: RankedWithIndex,
    initialTab: 'mr_wise' | 'associated' | 'grade_down' | 'moisture' | 'deductions' = 'mr_wise'
  ) => {
    onOpenDrillDown({
      type: 'broker_performance',
      title: `${row.key} — BROKER PERFORMANCE DETAILS`,
      reportingPeriod: reportingPeriodLabel,
      rankingRow: row,
      initialTab
    });
  };

  // STRICTLY 6 COLUMNS ONLY (Section 20)
  const columns: EnterpriseTableColumn<RankedWithIndex>[] = useMemo(
    () => [
      {
        key: 'rank',
        label: 'Rank',
        align: 'center',
        lockedVisible: true,
        widthClass: 'w-20',
        totalMode: 'none',
        getValue: r => r.rank,
        renderCell: r => (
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
        label: 'Broker Name',
        align: 'left',
        lockedVisible: true,
        clickable: true,
        totalMode: 'none',
        onClick: r => openPerfPopup(r, 'mr_wise'),
        getValue: r => r.key
      },
      {
        key: 'mrCount',
        label: 'Insp MRs',
        align: 'right',
        type: 'count',
        lockedVisible: true,
        clickable: true,
        totalMode: 'sum',
        onClick: r => openPerfPopup(r, 'mr_wise'),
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
        onClick: r => openPerfPopup(r, 'mr_wise'),
        getValue: r => r.totalMt
      },
      {
        key: 'performanceScore',
        label: 'Score',
        align: 'right',
        type: 'score',
        lockedVisible: true,
        clickable: true,
        totalMode: 'none',
        onClick: r => openPerfPopup(r, 'mr_wise'),
        getValue: r => r.performanceScore
      },
      {
        key: 'tier',
        label: 'Rating',
        align: 'center',
        lockedVisible: true,
        clickable: true,
        totalMode: 'none',
        onClick: r => openPerfPopup(r, 'mr_wise'),
        getValue: r => r.tier,
        renderCell: r => (
          <span
            className={`inline-block px-2.5 py-0.5 rounded-md text-xs font-bold ${
              RATING_BADGE_CLASSES[r.tier]
            }`}
          >
            {r.tier}
          </span>
        )
      }
    ],
    [reportingPeriodLabel]
  );

  // Strictly those 6 columns for Excel, PDF & Print exports
  const strictSixExportColumns: ReportExportColumn<RankedWithIndex>[] = useMemo(
    () => [
      { key: 'rank', label: 'Rank', align: 'center', totalMode: 'none', getValue: r => r.rank },
      { key: 'key', label: 'Broker Name', align: 'left', totalMode: 'none', getValue: r => r.key },
      { key: 'mrCount', label: 'Insp MRs', align: 'right', type: 'count', totalMode: 'sum', getValue: r => r.mrCount },
      { key: 'totalMt', label: 'Received MT', align: 'right', type: 'mt', totalMode: 'sum', getValue: r => r.totalMt },
      { key: 'performanceScore', label: 'Score', align: 'right', type: 'score', totalMode: 'none', getValue: r => r.performanceScore },
      { key: 'tier', label: 'Rating', align: 'center', totalMode: 'none', getValue: r => r.tier }
    ],
    []
  );

  useEffect(() => {
    onExportReady({
      filenameBase: 'broker_performance_ranking',
      reportName: `BROKER PERFORMANCE RANKING (${rankingRows.length})`,
      columns: strictSixExportColumns,
      rows: rankingRows
    });
  }, [rankingRows, strictSixExportColumns, onExportReady]);

  return (
    <div className="space-y-4">
      {/* FIRST CHART: Master Broker Wise Contribution to Total Purchase */}
      <MasterBrokerRankingChart
        data={purchaseContributions}
        financialUnit={financialUnit}
        selectedBroker={selectedBroker}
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

      {/* SECOND SECTION: Strictly 6-Column Broker Performance Ranking */}
      <EnterpriseDataTable
        title={`BROKER PERFORMANCE RANKING (${formatCount(rankingRows.length)})`}
        columns={columns}
        exportColumns={strictSixExportColumns}
        rows={rankingRows}
        financialUnit={financialUnit}
        exportFileName="broker_performance_ranking"
        exportMeta={{
          reportName: `BROKER PERFORMANCE RANKING (${rankingRows.length})`,
          reportingPeriod: reportingPeriodLabel,
          orientation: 'portrait'
        }}
        hideColumnSelector
        highlightTopRows={3}
        defaultPageSize={100}
        getRowKey={r => r.key}
        onRowClick={r => openPerfPopup(r, 'mr_wise')}
      />
    </div>
  );
};
