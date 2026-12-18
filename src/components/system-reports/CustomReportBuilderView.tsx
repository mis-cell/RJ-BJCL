import React, { useEffect, useMemo, useState } from 'react';
import { Save, Trash2, Star, Play, FolderOpen } from 'lucide-react';
import {
  FinancialUnit,
  ReportGroupDimension,
  SystemReportDataset,
  formatCount,
  formatCurrencyINR,
  formatPercent,
  formatQuantityMT,
  formatRateINR,
  groupTransactionsByDimension,
  roundGradeItemsToTen
} from '../../services/systemReportEngine';
import { FullDatasetVerticalColumnChart } from './EnterpriseCharts';
import { EnterpriseDataTable, EnterpriseTableColumn } from './EnterpriseDataTable';
import { DrillDownNode } from './EnterpriseDrillDownModal';
import { ActiveReportExportPayload } from './ExecutiveOverviewView';
import { ALL_REPORTS_FLAT, GROUP_DIMENSION_LABELS } from './reportCatalog';

export interface SavedCustomReportDef {
  id: string;
  name: string;
  dimension: ReportGroupDimension;
  metric: CustomMetricKey;
  createdAt: string;
}

export type CustomMetricKey =
  | 'purchaseValue'
  | 'quantityMT'
  | 'arrivedMT'
  | 'pendingMT'
  | 'avgPurchaseRate'
  | 'premiumAmount'
  | 'deductionAmount'
  | 'effectiveCost'
  | 'paidAmount'
  | 'businessSharePct';

const SAVED_CUSTOM_KEY = 'bjcl_saved_custom_reports_v1';

const METRIC_OPTIONS: Array<{ id: CustomMetricKey; label: string }> = [
  { id: 'purchaseValue', label: 'Gross Purchase Value' },
  { id: 'quantityMT', label: 'Purchase Quantity (MT)' },
  { id: 'arrivedMT', label: 'Received Quantity (MT)' },
  { id: 'pendingMT', label: 'Pending Quantity (MT)' },
  { id: 'avgPurchaseRate', label: 'Weighted Avg Rate (₹/Qtl)' },
  { id: 'premiumAmount', label: 'Premium Amount' },
  { id: 'deductionAmount', label: 'Deduction Amount' },
  { id: 'effectiveCost', label: 'Effective Purchase Cost' },
  { id: 'paidAmount', label: 'Paid Amount' },
  { id: 'businessSharePct', label: 'Value Share %' }
];

interface CustomReportBuilderViewProps {
  subjectKey: 'builder' | 'saved' | 'favourites';
  dataset: SystemReportDataset;
  financialUnit: FinancialUnit;
  reportingPeriodLabel: string;
  favourites: string[];
  onSelectStandardReport: (reportId: string) => void;
  onToggleFavourite: (reportId: string) => void;
  onOpenDrillDown: (node: DrillDownNode) => void;
  onExportReady: (payload: ActiveReportExportPayload) => void;
}

export const CustomReportBuilderView: React.FC<CustomReportBuilderViewProps> = ({
  subjectKey,
  dataset,
  financialUnit,
  reportingPeriodLabel,
  favourites,
  onSelectStandardReport,
  onToggleFavourite,
  onOpenDrillDown,
  onExportReady
}) => {
  const [savedDefs, setSavedDefs] = useState<SavedCustomReportDef[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_CUSTOM_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [reportName, setReportName] = useState('Custom Procurement Analysis');
  const [dimension, setDimension] = useState<ReportGroupDimension>('broker');
  const [selectedMetrics, setSelectedMetrics] = useState<CustomMetricKey[]>([
    'quantityMT',
    'arrivedMT',
    'pendingMT',
    'avgPurchaseRate',
    'purchaseValue',
    'deductionAmount'
  ]);
  const [chartMetric, setChartMetric] = useState<CustomMetricKey>('purchaseValue');

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_CUSTOM_KEY, JSON.stringify(savedDefs));
    } catch {}
  }, [savedDefs]);

  const grouped = useMemo(
    () => groupTransactionsByDimension(dataset.filtered, dimension),
    [dataset.filtered, dimension]
  );

  const roundedGradeShareMap = useMemo(() => {
    const map = new Map<string, number>();
    if (dimension === 'grade') {
      roundGradeItemsToTen(grouped, g => g.purchaseValue).forEach(entry => {
        map.set(entry.item.key, entry.roundedPct);
      });
    }
    return map;
  }, [grouped, dimension]);

  const toggleMetric = (m: CustomMetricKey) => {
    setSelectedMetrics(prev => (prev.includes(m) ? (prev.length > 1 ? prev.filter(x => x !== m) : prev) : [...prev, m]));
  };

  const handleSave = () => {
    const clean = reportName.trim();
    if (!clean) return;
    const item: SavedCustomReportDef = {
      id: `cust_${Date.now()}`,
      name: clean,
      dimension,
      metric: chartMetric,
      createdAt: new Date().toISOString().slice(0, 10)
    };
    setSavedDefs(prev => [item, ...prev]);
  };

  const handleDeleteSaved = (id: string) => {
    setSavedDefs(prev => prev.filter(x => x.id !== id));
  };

  const columns: EnterpriseTableColumn<typeof grouped[number]>[] = useMemo(() => {
    const base: EnterpriseTableColumn<typeof grouped[number]>[] = [
      { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
      {
        key: 'key',
        label: GROUP_DIMENSION_LABELS[dimension].replace(' Wise', ''),
        clickable: true,
        onClick: r => onOpenDrillDown({ type: 'transactions', title: `${r.key} — CUSTOM REPORT DETAILS`, reportingPeriod: reportingPeriodLabel, records: r.transactions }),
        getValue: r => r.key
      },
      { key: 'poCount', label: 'PO Count', type: 'count', totalMode: 'sum', getValue: r => r.poCount }
    ];
    selectedMetrics.forEach(m => {
      if (m === 'quantityMT') base.push({ key: m, label: 'Purchase MT', type: 'mt', totalMode: 'sum', getValue: r => r.quantityMT });
      else if (m === 'arrivedMT') base.push({ key: m, label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrivedMT });
      else if (m === 'pendingMT') base.push({ key: m, label: 'Pending MT', type: 'mt', totalMode: 'sum', getValue: r => r.pendingMT });
      else if (m === 'avgPurchaseRate') base.push({ key: m, label: 'Avg Rate', type: 'rate', getValue: r => r.avgPurchaseRate });
      else if (m === 'purchaseValue') base.push({ key: m, label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.purchaseValue });
      else if (m === 'premiumAmount') base.push({ key: m, label: 'Premium', type: 'currency', totalMode: 'sum', getValue: r => r.premiumAmount });
      else if (m === 'deductionAmount') base.push({ key: m, label: 'Deduction', type: 'currency', totalMode: 'sum', getValue: r => r.deductionAmount });
      else if (m === 'effectiveCost') base.push({ key: m, label: 'Effective Cost', type: 'currency', totalMode: 'sum', getValue: r => r.effectiveCost });
      else if (m === 'paidAmount') base.push({ key: m, label: 'Paid Amount', type: 'currency', totalMode: 'sum', getValue: r => r.paidAmount });
      else if (m === 'businessSharePct') {
        if (dimension === 'grade') {
          const totalShare = Array.from(roundedGradeShareMap.values()).reduce((s, v) => s + v, 0);
          base.push({
            key: m,
            label: 'Share %',
            type: 'text',
            align: 'right',
            sortValue: r => roundedGradeShareMap.get(r.key) ?? 0,
            grandTotalValue: totalShare > 0 ? '100%' : '0%',
            getValue: r => `${roundedGradeShareMap.get(r.key) ?? 0}%`
          });
        } else {
          base.push({ key: m, label: 'Share %', type: 'percent', grandTotalValue: 100, getValue: r => r.businessSharePct });
        }
      }
    });
    return base;
  }, [dimension, selectedMetrics, reportingPeriodLabel, onOpenDrillDown, roundedGradeShareMap]);

  useEffect(() => {
    onExportReady({
      filenameBase: `custom_report_${dimension}`,
      reportName: reportName || 'Custom Report',
      columns,
      rows: grouped
    });
  }, [dimension, reportName, columns, grouped, onExportReady]);

  if (subjectKey === 'favourites') {
    const favList = favourites.map(id => ALL_REPORTS_FLAT.find(r => r.id === id)).filter(Boolean);
    return (
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#171717] uppercase">Pinned Favourite Reports ({favList.length})</h3>
        {favList.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#64748B]">
            Star any report from the top category strip to pin it here for quick access.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {favList.map(rep => rep && (
              <div key={rep.id} className="border border-[#E5E7EB] rounded-xl p-3.5 flex items-center justify-between gap-2 hover:border-[#D94B5A] hover:bg-[#FFFCFB] transition-colors">
                <button
                  type="button"
                  onClick={() => onSelectStandardReport(rep.id)}
                  className="text-left flex-1 min-w-0 cursor-pointer"
                >
                  <div className="text-xs font-bold text-[#171717] truncate">{rep.title}</div>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleFavourite(rep.id)}
                  className="text-[#D69E18] cursor-pointer shrink-0"
                  title="Remove favourite"
                >
                  <Star className="w-4 h-4 fill-[#D69E18]" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (subjectKey === 'saved') {
    return (
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#171717] uppercase">Saved Custom Reports ({savedDefs.length})</h3>
          <button
            type="button"
            onClick={() => onSelectStandardReport('custom_builder')}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#D94B5A] hover:bg-[#C43C4B] text-white cursor-pointer"
          >
            Open Builder
          </button>
        </div>
        {savedDefs.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#64748B]">
            No custom reports saved yet. Configure dimensions and metrics in Custom Report Builder and click Save.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {savedDefs.map(def => (
              <div key={def.id} className="border border-[#E5E7EB] rounded-xl p-3.5 space-y-2 bg-[#FFFFFF]">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-[#171717]">{def.name}</div>
                    <div className="text-[11px] text-[#64748B] mt-0.5">
                      {GROUP_DIMENSION_LABELS[def.dimension]} · Created {def.createdAt}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteSaved(def.id)}
                    className="text-[#DC2626] hover:bg-[#FEE2E2] p-1 rounded cursor-pointer"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReportName(def.name);
                    setDimension(def.dimension);
                    setChartMetric(def.metric);
                    onSelectStandardReport('custom_builder');
                  }}
                  className="w-full py-1.5 text-xs font-semibold rounded-lg bg-[#FDE7E6] text-[#D94B5A] hover:bg-[#D94B5A] hover:text-white transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  <span>Run Report</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  const fmtVal = (v: number) => {
    if (['quantityMT', 'arrivedMT', 'pendingMT'].includes(chartMetric)) return `${formatQuantityMT(v)} MT`;
    if (chartMetric === 'avgPurchaseRate') return formatRateINR(v);
    if (chartMetric === 'businessSharePct') {
      return dimension === 'grade' ? `${Math.round(v)}%` : formatPercent(v);
    }
    return formatCurrencyINR(v, financialUnit);
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3 flex-1">
            <div className="min-w-[200px]">
              <label className="block text-[11px] font-medium text-[#64748B] mb-1">Report Title</label>
              <input
                type="text"
                value={reportName}
                onChange={e => setReportName(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-[#E5E7EB] focus:border-[#D94B5A] focus:outline-none rounded-lg bg-[#FFFFFF] text-[#111111]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#64748B] mb-1">Dimension (Group By)</label>
              <select
                value={dimension}
                onChange={e => setDimension(e.target.value as ReportGroupDimension)}
                className="px-3 py-1.5 text-xs font-semibold border border-[#E5E7EB] rounded-lg bg-[#FFFCFB] text-[#171717]"
              >
                {(Object.keys(GROUP_DIMENSION_LABELS) as ReportGroupDimension[]).map(d => (
                  <option key={d} value={d}>{GROUP_DIMENSION_LABELS[d]}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#64748B] mb-1">Primary Chart Metric</label>
              <select
                value={chartMetric}
                onChange={e => setChartMetric(e.target.value as CustomMetricKey)}
                className="px-3 py-1.5 text-xs font-semibold border border-[#E5E7EB] rounded-lg bg-[#FFFCFB] text-[#171717]"
              >
                {METRIC_OPTIONS.map(m => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#D94B5A] hover:bg-[#C43C4B] text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Definition</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectStandardReport('saved_reports')}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] hover:bg-[#FFF2CC] hover:border-[#F5B942] text-[#171717] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Saved ({formatCount(savedDefs.length)})</span>
            </button>
          </div>
        </div>

        <div className="pt-2 border-t border-[#E5E7EB] flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-[#64748B] mr-1">Columns:</span>
          {METRIC_OPTIONS.map(m => {
            const active = selectedMetrics.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => toggleMetric(m.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#FDE7E6] text-[#D94B5A] border-[#FBCFCB] font-semibold'
                    : 'bg-[#FFFFFF] text-[#404040] border-[#E5E7EB] hover:bg-[#FFF2CC]'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      <FullDatasetVerticalColumnChart
        title={`${reportName} — ${GROUP_DIMENSION_LABELS[dimension]}`}
        data={grouped.map(g => {
          const rawVal =
            dimension === 'grade' && chartMetric === 'businessSharePct'
              ? (roundedGradeShareMap.get(g.key) ?? 0)
              : (g[chartMetric] || 0);
          return { name: g.key, value: Number(rawVal.toFixed(2)), payload: g };
        })}
        valueFormatter={fmtVal}
        primaryColor="#D94B5A"
        onBarClick={item =>
          item.payload &&
          onOpenDrillDown({
            type: 'transactions',
            title: `${item.name} — CUSTOM REPORT TRANSACTIONS`,
            reportingPeriod: reportingPeriodLabel,
            records: item.payload.transactions || []
          })
        }
      />

      <EnterpriseDataTable
        title={`${reportName} (${formatCount(grouped.length)})`}
        columns={columns}
        rows={grouped}
        financialUnit={financialUnit}
        exportFileName={`custom_${dimension}`}
        onRowClick={r =>
          onOpenDrillDown({
            type: 'transactions',
            title: `${r.key} — TRANSACTIONS`,
            reportingPeriod: reportingPeriodLabel,
            records: r.transactions
          })
        }
      />
    </div>
  );
};
