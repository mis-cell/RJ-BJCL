import React, { useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
  LabelList,
  Treemap
} from 'recharts';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  BarChart3,
  LayoutGrid,
  ZoomIn,
  ZoomOut,
  X
} from 'lucide-react';
import {
  FinancialUnit,
  MasterBrokerContributionRow,
  formatCurrencyINR,
  formatQuantityMT,
  formatRateINR,
  formatPercent,
  formatCount
} from '../../../services/systemReportEngine';

export type ContributionMetricKey = 'qtyContributionPct' | 'valueContributionPct' | 'receivedContributionPct';

interface MasterBrokerRankingChartProps {
  data: MasterBrokerContributionRow[];
  financialUnit: FinancialUnit;
  selectedBroker?: string;
  mode?: 'master' | 'associated';
  onBrokerSelect: (row: MasterBrokerContributionRow, metric: ContributionMetricKey) => void;
}

const METRIC_OPTIONS: Array<{
  key: ContributionMetricKey;
  label: string;
  shortLabel: string;
}> = [
  { key: 'valueContributionPct', label: 'Purchase Value Share %', shortLabel: 'Value Share %' },
  { key: 'qtyContributionPct', label: 'Purchase Quantity %', shortLabel: 'Purchase Qty %' },
  { key: 'receivedContributionPct', label: 'Received MT %', shortLabel: 'Received MT %' }
];

const TREEMAP_PALETTE = [
  '#D94B5A',
  '#D69E18',
  '#E85A5A',
  '#16A34A',
  '#F06D6C',
  '#F5B942',
  '#334155',
  '#E11D48'
];

const shortBrokerAxisLabel = (name: string): string => {
  const clean = String(name || '').trim();
  if (clean.toUpperCase().startsWith('UNGROUPED')) return 'UNGROUPED';
  if (clean.length <= 14) return clean;
  return `${clean.slice(0, 12)}…`;
};

const CustomTreemapTile: React.FC<any> = (props) => {
  const { x, y, width, height, index, name, metricValue, payload, onSelect } = props;
  if (!width || !height || width < 4 || height < 4) return null;
  const isUngrouped = payload?.groupType === 'UNGROUPED';
  const fill = isUngrouped ? '#475569' : TREEMAP_PALETTE[index % TREEMAP_PALETTE.length];
  const showLabel = width > 56 && height > 30;
  const showPct = width > 42 && height > 18;
  return (
    <g
      onClick={() => payload && onSelect && onSelect(payload)}
      style={{ cursor: 'pointer' }}
    >
      <rect
        x={x + 1}
        y={y + 1}
        width={Math.max(0, width - 2)}
        height={Math.max(0, height - 2)}
        rx={4}
        fill={fill}
        stroke="#FFFFFF"
        strokeWidth={1.5}
      />
      {showLabel && (
        <text
          x={x + 6}
          y={y + 16}
          fill="#FFFFFF"
          fontSize={10.5}
          fontWeight={700}
        >
          {String(name || '').length > Math.floor(width / 7)
            ? `${String(name).slice(0, Math.max(4, Math.floor(width / 7) - 1))}…`
            : name}
        </text>
      )}
      {showPct && (
        <text
          x={x + 6}
          y={y + (showLabel ? 30 : 14)}
          fill="#FFF2CC"
          fontSize={10}
          fontWeight={600}
        >
          {Number(metricValue || 0).toFixed(2)}%
        </text>
      )}
    </g>
  );
};

export const MasterBrokerRankingChart: React.FC<MasterBrokerRankingChartProps> = ({
  data,
  financialUnit,
  selectedBroker,
  mode = 'master',
  onBrokerSelect
}) => {
  const [activeMetric, setActiveMetric] = useState<ContributionMetricKey>('valueContributionPct');
  const [viewMode, setViewMode] = useState<'columns' | 'treemap'>('columns');
  const [searchQuery, setSearchQuery] = useState('');
  const [barWidthPx, setBarWidthPx] = useState(54);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const sortedAll = useMemo(() => {
    return [...data].sort(
      (a, b) =>
        Number(b[activeMetric] || 0) - Number(a[activeMetric] || 0) ||
        Number(b.purchaseValue || 0) - Number(a.purchaseValue || 0)
    );
  }, [data, activeMetric]);

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q ? sortedAll.filter(r => r.brokerName.toLowerCase().includes(q)) : sortedAll;
    return list.map((r, i) => ({
      ...r,
      displayRank: i + 1,
      shortName: shortBrokerAxisLabel(r.brokerName),
      metricValue: Number(Number(r[activeMetric] || 0).toFixed(2)),
      metricLabel: `${Number(r[activeMetric] || 0).toFixed(2)}%`
    }));
  }, [sortedAll, searchQuery, activeMetric]);

  const summary = useMemo(() => {
    const totalQty = data.reduce((s, r) => s + r.purchaseQtyMt, 0);
    const totalVal = data.reduce((s, r) => s + r.purchaseValue, 0);
    const totalRec = data.reduce((s, r) => s + r.receivedMt, 0);
    const totalPos = data.reduce((s, r) => s + r.poCount, 0);
    const mappedCount = data.filter(r => r.groupType !== 'UNGROUPED').length;
    const ungroupedCount = data.filter(r => r.groupType === 'UNGROUPED').length;
    return { totalQty, totalVal, totalRec, totalPos, mappedCount, ungroupedCount };
  }, [data]);

  const chartCanvasWidth = useMemo(() => {
    if (visibleRows.length === 0) return '100%';
    const minPx = Math.max(760, visibleRows.length * barWidthPx);
    return minPx;
  }, [visibleRows.length, barWidthPx]);

  const scrollHorizontal = (direction: 'left' | 'right') => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const step = Math.max(320, el.clientWidth * 0.72);
    el.scrollBy({ left: direction === 'left' ? -step : step, behavior: 'smooth' });
  };

  const chartHeight = isFullScreen ? 520 : 350;

  const content = (
    <div
      className={
        isFullScreen
          ? 'fixed inset-0 z-50 bg-[#FFFCFB] flex flex-col p-5 overflow-hidden'
          : 'bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-4 space-y-3 shadow-xs'
      }
    >
      {/* Header Row */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-3 border-b border-[#E5E7EB]">
        <div>
          <h3 className="text-[15px] font-bold text-[#171717] tracking-tight uppercase">
            {mode === 'associated'
              ? 'ASSOCIATED BROKER WISE CONTRIBUTION TO TOTAL PURCHASE'
              : 'MASTER BROKER WISE CONTRIBUTION TO TOTAL PURCHASE'}
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] mt-0.5 tabular-nums">
            <span>
              {mode === 'associated'
                ? `${formatCount(summary.mappedCount)} Associated Brokers`
                : `${formatCount(summary.mappedCount)} Master Broker Groups`}
            </span>
            {summary.ungroupedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#92400E] font-medium">
                  {mode === 'associated'
                    ? `${formatCount(summary.ungroupedCount)} Direct Suppliers (Supplier Wise)`
                    : `${formatCount(summary.ungroupedCount)} Ungrouped / Direct Suppliers`}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{formatCount(summary.totalPos)} POs</span>
            <span aria-hidden="true">·</span>
            <span>{formatQuantityMT(summary.totalQty)} MT Purchased</span>
            <span aria-hidden="true">·</span>
            <span>{formatCurrencyINR(summary.totalVal, financialUnit)}</span>
          </div>
        </div>

        {/* Metric Toggle Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center bg-[#FFFCFB] border border-[#E5E7EB] rounded-lg p-0.5">
            {METRIC_OPTIONS.map(opt => {
              const active = activeMetric === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setActiveMetric(opt.key)}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#D94B5A] text-white'
                      : 'text-[#404040] hover:bg-[#FFF2CC] hover:text-[#111111]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Controls Row: Search, Zoom, Prev/Next, View Toggle, Full Screen */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={mode === 'associated' ? 'Search Associated Broker or Supplier...' : 'Search Master Broker...'}
              className="pl-8 pr-7 py-1.5 text-xs border border-[#E5E7EB] focus:border-[#D94B5A] focus:outline-none rounded-lg bg-[#FFFFFF] text-[#111111] w-56"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#111111] cursor-pointer"
                aria-label="Clear broker search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {viewMode === 'columns' && (
            <div className="flex items-center gap-1.5 bg-[#FFFCFB] border border-[#E5E7EB] rounded-lg px-2 py-1">
              <button
                type="button"
                onClick={() => setBarWidthPx(w => Math.max(36, w - 8))}
                className="p-1 text-[#404040] hover:text-[#111111] cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min={36}
                max={92}
                step={4}
                value={barWidthPx}
                onChange={e => setBarWidthPx(Number(e.target.value))}
                className="w-20 accent-[#D94B5A] cursor-pointer"
                aria-label="Column zoom"
              />
              <button
                type="button"
                onClick={() => setBarWidthPx(w => Math.min(92, w + 8))}
                className="p-1 text-[#404040] hover:text-[#111111] cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode === 'columns' && visibleRows.length > 10 && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => scrollHorizontal('left')}
                className="px-2 py-1.5 text-xs font-medium border border-[#E5E7EB] rounded-lg bg-[#FFFFFF] text-[#262626] hover:bg-[#FFF2CC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                onClick={() => scrollHorizontal('right')}
                className="px-2 py-1.5 text-xs font-medium border border-[#E5E7EB] rounded-lg bg-[#FFFFFF] text-[#262626] hover:bg-[#FFF2CC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="inline-flex items-center bg-[#FFFCFB] border border-[#E5E7EB] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('columns')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'columns' ? 'bg-[#D94B5A] text-white' : 'text-[#404040] hover:bg-[#FFF2CC]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Columns</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('treemap')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'treemap' ? 'bg-[#D94B5A] text-white' : 'text-[#404040] hover:bg-[#FFF2CC]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Treemap</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsFullScreen(fs => !fs)}
            className="px-2.5 py-1.5 text-xs font-semibold border border-[#E5E7EB] rounded-lg bg-[#FFFFFF] text-[#171717] hover:bg-[#FFF2CC] hover:border-[#F5B942] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isFullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{isFullScreen ? 'Exit Full Screen' : 'Full Screen'}</span>
          </button>
        </div>
      </div>

      {/* Main Chart Viewport */}
      {visibleRows.length === 0 ? (
        <div className="py-16 text-center text-sm text-[#64748B]">
          No records found for the selected filters.
        </div>
      ) : viewMode === 'columns' ? (
        <div
          ref={scrollContainerRef}
          className={`overflow-x-auto pb-1 ${isFullScreen ? 'flex-1' : ''}`}
        >
          <div style={{ width: chartCanvasWidth, minWidth: '100%', height: chartHeight }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={visibleRows}
                margin={{ top: 24, right: 16, left: 6, bottom: 16 }}
                barCategoryGap="22%"
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                <XAxis
                  dataKey="shortName"
                  interval={0}
                  angle={-38}
                  textAnchor="end"
                  height={92}
                  tick={{ fontSize: 10.5, fill: '#262626', fontWeight: 600 }}
                  axisLine={{ stroke: '#D1D5DB' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  tickFormatter={(v) => `${v}%`}
                  width={46}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#FFF2CC', opacity: 0.65 }}
                  wrapperStyle={{ pointerEvents: 'none', zIndex: 40 }}
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const row = payload[0].payload as MasterBrokerContributionRow & { displayRank: number };
                    return (
                      <div className="bg-[#171717] text-white rounded-lg px-3.5 py-2.5 text-xs shadow-lg border border-[#D94B5A] space-y-1.5 min-w-[250px]">
                        <div className="border-b border-neutral-700 pb-1">
                          <div className="font-bold text-white">
                            #{row.displayRank} · {row.brokerName}
                          </div>
                          <div className="text-[11px] text-neutral-300 mt-0.5">
                            {row.groupType === 'UNGROUPED'
                              ? row.ungroupedSource === 'DIRECT_SUPPLIER'
                                ? `Direct Purchase · Supplier Wise (${formatCount(row.poCount)} POs)`
                                : `Ungrouped Broker / Sub-Broker · ${formatCount(row.subBrokerCount || 1)} Supplier(s)`
                              : mode === 'associated'
                                ? `Associated Broker · ${formatCount(row.subBrokerCount || 1)} Supplier(s)`
                                : `Master Broker Group · ${formatCount(row.subBrokerCount || 1)} Sub-Broker(s)`}
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 tabular-nums">
                          <span className="text-neutral-300">Contribution:</span>
                          <span className="text-right font-bold text-[#FFE08A]">
                            {formatPercent(row[activeMetric])}
                          </span>
                          <span className="text-neutral-300">Purchase Qty:</span>
                          <span className="text-right font-semibold">{formatQuantityMT(row.purchaseQtyMt)} MT</span>
                          <span className="text-neutral-300">Purchase Value:</span>
                          <span className="text-right font-semibold">{formatCurrencyINR(row.purchaseValue, financialUnit)}</span>
                          <span className="text-neutral-300">Received Qty:</span>
                          <span className="text-right font-semibold">{formatQuantityMT(row.receivedMt)} MT</span>
                          <span className="text-neutral-300">Weighted Rate:</span>
                          <span className="text-right font-semibold">{formatRateINR(row.avgPurchaseRate)}</span>
                          <span className="text-neutral-300">PO Count:</span>
                          <span className="text-right font-semibold">{formatCount(row.poCount)}</span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="metricValue"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={44}
                  isAnimationActive={false}
                  onClick={(entry: any) => {
                    const target = entry?.payload || entry;
                    if (target && target.brokerName) {
                      onBrokerSelect(target, activeMetric);
                    }
                  }}
                  className="cursor-pointer"
                >
                  <LabelList
                    dataKey="metricLabel"
                    position="top"
                    style={{ fontSize: 10, fontWeight: 700, fill: '#171717' }}
                  />
                  {visibleRows.map((entry, idx) => {
                    const isSelected =
                      selectedBroker &&
                      entry.brokerName.trim().toUpperCase() === selectedBroker.trim().toUpperCase();
                    const fill = isSelected
                      ? '#171717'
                      : idx === 0
                        ? '#D94B5A'
                        : idx < 5
                          ? '#E85A5A'
                          : '#F06D6C';
                    return <Cell key={`mb-col-${entry.brokerName}-${idx}`} fill={fill} />;
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : (
        <div style={{ width: '100%', height: chartHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <Treemap
              data={visibleRows.map(r => ({
                name: r.brokerName,
                size: Math.max(0.01, r.metricValue),
                metricValue: r.metricValue,
                payload: r
              }))}
              dataKey="size"
              nameKey="name"
              isAnimationActive={false}
              content={<CustomTreemapTile onSelect={(row: MasterBrokerContributionRow) => onBrokerSelect(row, activeMetric)} />}
            >
              <Tooltip
                wrapperStyle={{ pointerEvents: 'none', zIndex: 40 }}
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const row = payload[0]?.payload?.payload as MasterBrokerContributionRow | undefined;
                  if (!row) return null;
                  return (
                    <div className="bg-[#171717] text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-[#D94B5A] space-y-1 min-w-[220px] tabular-nums">
                      <div className="font-bold text-white">{row.brokerName}</div>
                      <div className="flex justify-between gap-4">
                        <span className="text-neutral-300">Contribution:</span>
                        <span className="font-bold text-[#FFE08A]">{formatPercent(row[activeMetric])}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-neutral-300">Purchase Qty:</span>
                        <span>{formatQuantityMT(row.purchaseQtyMt)} MT</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-neutral-300">Purchase Value:</span>
                        <span>{formatCurrencyINR(row.purchaseValue, financialUnit)}</span>
                      </div>
                    </div>
                  );
                }}
              />
            </Treemap>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );

  return content;
};
