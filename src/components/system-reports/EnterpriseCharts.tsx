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
  Legend,
  PieChart,
  Pie,
  Treemap,
  ScatterChart,
  Scatter,
  ZAxis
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
import { formatCount } from '../../services/systemReportEngine';

export interface ColumnDatum {
  name: string;
  value: number;
  label?: string;
  secondaryValue?: number;
  secondaryLabel?: string;
  color?: string;
  meta?: Record<string, string | number>;
  payload?: any;
}

interface FullDatasetVerticalColumnChartProps {
  title: string;
  data: ColumnDatum[];
  valueFormatter?: (val: number) => string;
  yAxisFormatter?: (val: number) => string;
  primaryColor?: string;
  selectedKey?: string;
  enableTreemapToggle?: boolean;
  height?: number;
  onBarClick?: (item: ColumnDatum) => void;
}

const shortLabel = (name: string): string => {
  const clean = String(name || '').trim();
  if (clean.length <= 15) return clean;
  return `${clean.slice(0, 13)}…`;
};

const TREEMAP_COLORS = ['#0F766E', '#2563EB', '#102A43', '#4F46E5', '#7C3AED', '#059669', '#D97706', '#0284C7'];

const TreemapNode: React.FC<any> = (props) => {
  const { x, y, width, height, index, name, formattedVal, originalItem, onSelect } = props;
  if (!width || !height || width < 4 || height < 4) return null;
  const fill = TREEMAP_COLORS[index % TREEMAP_COLORS.length];
  return (
    <g onClick={() => originalItem && onSelect && onSelect(originalItem)} style={{ cursor: onSelect ? 'pointer' : 'default' }}>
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
      {width > 56 && height > 26 && (
        <text x={x + 6} y={y + 16} fill="#FFFFFF" fontSize={10.5} fontWeight={700}>
          {String(name || '').length > Math.floor(width / 7)
            ? `${String(name).slice(0, Math.max(4, Math.floor(width / 7) - 1))}…`
            : name}
        </text>
      )}
      {width > 46 && height > 40 && formattedVal && (
        <text x={x + 6} y={y + 30} fill="#E8F5F3" fontSize={10} fontWeight={600}>
          {formattedVal}
        </text>
      )}
    </g>
  );
};

export const FullDatasetVerticalColumnChart: React.FC<FullDatasetVerticalColumnChartProps> = ({
  title,
  data,
  valueFormatter = (v) => v.toLocaleString('en-IN'),
  yAxisFormatter = (v) => v.toLocaleString('en-IN'),
  primaryColor = '#2563EB',
  selectedKey,
  enableTreemapToggle = true,
  height = 330,
  onBarClick
}) => {
  const [search, setSearch] = useState('');
  const [barWidthPx, setBarWidthPx] = useState(52);
  const [viewMode, setViewMode] = useState<'columns' | 'treemap'>('columns');
  const [fullScreen, setFullScreen] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const visibleData = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q ? data.filter(d => d.name.toLowerCase().includes(q)) : data;
    return list.map(d => ({
      ...d,
      shortName: shortLabel(d.name),
      displayLabel: d.label || valueFormatter(d.value)
    }));
  }, [data, search, valueFormatter]);

  const scrollBy = (dir: 'left' | 'right') => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: dir === 'left' ? -360 : 360, behavior: 'smooth' });
  };

  const chartWidth = visibleData.length > 14 ? Math.max(720, visibleData.length * barWidthPx) : '100%';
  const effectiveHeight = fullScreen ? 500 : height;

  return (
    <div
      className={
        fullScreen
          ? 'fixed inset-0 z-50 bg-[#FFFFFF] p-5 flex flex-col overflow-hidden'
          : 'bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-3'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E2E8F0]">
        <div className="flex items-center gap-2">
          <h4 className="text-[14px] font-bold text-[#102A43] uppercase tracking-tight">{title}</h4>
          <span className="text-xs text-[#64748B] tabular-nums">· {formatCount(visibleData.length)}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data.length > 8 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search..."
                className="pl-7 pr-6 py-1 text-xs border border-[#E2E8F0] rounded-lg bg-[#FFFFFF] text-[#172B4D] w-40"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#172B4D] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {viewMode === 'columns' && visibleData.length > 14 && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => setBarWidthPx(w => Math.max(36, w - 8))}
                className="p-1.5 border border-[#E2E8F0] rounded-lg text-[#64748B] hover:text-[#102A43] cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setBarWidthPx(w => Math.min(88, w + 8))}
                className="p-1.5 border border-[#E2E8F0] rounded-lg text-[#64748B] hover:text-[#102A43] cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => scrollBy('left')}
                className="p-1.5 border border-[#E2E8F0] rounded-lg text-[#172B4D] hover:bg-[#F5F7FB] cursor-pointer"
                title="Previous"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => scrollBy('right')}
                className="p-1.5 border border-[#E2E8F0] rounded-lg text-[#172B4D] hover:bg-[#F5F7FB] cursor-pointer"
                title="Next"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {enableTreemapToggle && (
            <div className="inline-flex items-center bg-[#F5F7FB] border border-[#E2E8F0] rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('columns')}
                className={`px-2 py-1 text-xs font-semibold rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  viewMode === 'columns' ? 'bg-[#0F766E] text-white' : 'text-[#64748B]'
                }`}
              >
                <BarChart3 className="w-3 h-3" />
                <span>Columns</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('treemap')}
                className={`px-2 py-1 text-xs font-semibold rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  viewMode === 'treemap' ? 'bg-[#0F766E] text-white' : 'text-[#64748B]'
                }`}
              >
                <LayoutGrid className="w-3 h-3" />
                <span>Treemap</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setFullScreen(fs => !fs)}
            className="p-1.5 border border-[#E2E8F0] rounded-lg text-[#102A43] hover:bg-[#F5F7FB] cursor-pointer"
            title={fullScreen ? 'Exit Full Screen' : 'Full Screen'}
          >
            {fullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {visibleData.length === 0 ? (
        <div className="py-12 text-center text-xs text-[#64748B]">No records found for the selected filters.</div>
      ) : viewMode === 'columns' ? (
        <div ref={scrollRef} className="overflow-x-auto pb-1">
          <div style={{ width: chartWidth, minWidth: '100%', height: effectiveHeight }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={visibleData} margin={{ top: 22, right: 16, left: 6, bottom: 12 }} barCategoryGap="24%">
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="shortName"
                  interval={0}
                  angle={visibleData.length > 10 ? -36 : -18}
                  textAnchor="end"
                  height={visibleData.length > 10 ? 84 : 56}
                  tick={{ fontSize: 10.5, fill: '#172B4D', fontWeight: 600 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 10.5, fill: '#64748B' }}
                  tickFormatter={yAxisFormatter}
                  width={60}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#E8F5F3', opacity: 0.55 }}
                  wrapperStyle={{ pointerEvents: 'none', zIndex: 40 }}
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const item = payload[0].payload as ColumnDatum;
                    return (
                      <div className="bg-[#102A43] text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-slate-700 space-y-1 min-w-[195px] tabular-nums">
                        <div className="font-bold text-white">{item.name}</div>
                        <div className="flex justify-between gap-4">
                          <span className="text-slate-300">Value:</span>
                          <span className="font-bold text-[#5EEAD4]">{valueFormatter(item.value)}</span>
                        </div>
                        {item.meta &&
                          Object.entries(item.meta).map(([k, v]) => (
                            <div key={k} className="flex justify-between gap-4">
                              <span className="text-slate-300">{k}:</span>
                              <span>{v}</span>
                            </div>
                          ))}
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="value"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={42}
                  isAnimationActive={false}
                  onClick={(entry: any) => {
                    const item = entry?.payload || entry;
                    if (item && onBarClick) onBarClick(item);
                  }}
                  className={onBarClick ? 'cursor-pointer' : undefined}
                >
                  {visibleData.length <= 30 && (
                    <LabelList
                      dataKey="displayLabel"
                      position="top"
                      style={{ fontSize: 9.5, fontWeight: 700, fill: '#102A43' }}
                    />
                  )}
                  {visibleData.map((entry, idx) => {
                    const isSel = selectedKey && entry.name.toUpperCase() === selectedKey.toUpperCase();
                    return (
                      <Cell
                        key={`col-${entry.name}-${idx}`}
                        fill={isSel ? '#102A43' : entry.color || primaryColor}
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : (
        <div style={{ width: '100%', height: effectiveHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <Treemap
              data={visibleData.map(d => ({
                name: d.name,
                size: Math.max(0.01, d.value),
                formattedVal: valueFormatter(d.value),
                originalItem: d
              }))}
              dataKey="size"
              nameKey="name"
              isAnimationActive={false}
              content={<TreemapNode onSelect={onBarClick} />}
            >
              <Tooltip
                wrapperStyle={{ pointerEvents: 'none', zIndex: 40 }}
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const orig = payload[0]?.payload?.originalItem as ColumnDatum | undefined;
                  if (!orig) return null;
                  return (
                    <div className="bg-[#102A43] text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-slate-700 space-y-1 tabular-nums">
                      <div className="font-bold">{orig.name}</div>
                      <div className="text-[#5EEAD4] font-semibold">{valueFormatter(orig.value)}</div>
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
};

export interface MultiSeriesBarConfig {
  dataKey: string;
  label: string;
  color: string;
}

interface GroupedOrStackedColumnChartProps {
  title: string;
  data: Array<Record<string, any>>;
  xKey: string;
  series: MultiSeriesBarConfig[];
  stacked?: boolean;
  is100Pct?: boolean;
  height?: number;
  valueFormatter?: (val: number) => string;
  yAxisFormatter?: (val: number) => string;
  onCategoryClick?: (row: Record<string, any>) => void;
}

export const GroupedVerticalColumnChart: React.FC<GroupedOrStackedColumnChartProps> = ({
  title,
  data,
  xKey,
  series,
  stacked = false,
  is100Pct = false,
  height = 310,
  valueFormatter = (v) => v.toLocaleString('en-IN'),
  yAxisFormatter = (v) => v.toLocaleString('en-IN'),
  onCategoryClick
}) => {
  const preparedData = useMemo(() => {
    if (!is100Pct) return data;
    return data.map(row => {
      const total = series.reduce((s, sr) => s + Math.max(0, Number(row[sr.dataKey] || 0)), 0);
      const copy: Record<string, any> = { ...row, _raw: row };
      series.forEach(sr => {
        const rawVal = Math.max(0, Number(row[sr.dataKey] || 0));
        copy[sr.dataKey] = total > 0 ? Number(((rawVal / total) * 100).toFixed(2)) : 0;
      });
      return copy;
    });
  }, [data, series, is100Pct]);

  const minWidth = preparedData.length > 14 ? Math.max(700, preparedData.length * 52) : '100%';

  return (
    <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
        <h4 className="text-[14px] font-bold text-[#102A43] uppercase tracking-tight">{title}</h4>
        <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B]">
          {series.map(s => (
            <span key={s.dataKey} className="inline-flex items-center gap-1.5 font-medium text-[#172B4D]">
              <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      </div>

      {preparedData.length === 0 ? (
        <div className="py-12 text-center text-xs text-[#64748B]">No records found for the selected filters.</div>
      ) : (
        <div className="overflow-x-auto pb-1">
          <div style={{ width: minWidth, minWidth: '100%', height }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={preparedData} margin={{ top: 14, right: 16, left: 6, bottom: 10 }} barCategoryGap="22%">
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey={xKey}
                  interval={0}
                  angle={preparedData.length > 8 ? -32 : -15}
                  textAnchor="end"
                  height={preparedData.length > 8 ? 78 : 50}
                  tick={{ fontSize: 10.5, fill: '#172B4D', fontWeight: 600 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  domain={is100Pct ? [0, 100] : undefined}
                  tick={{ fontSize: 10.5, fill: '#64748B' }}
                  tickFormatter={(v) => (is100Pct ? `${v}%` : yAxisFormatter(v))}
                  width={56}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#E8F5F3', opacity: 0.45 }}
                  wrapperStyle={{ pointerEvents: 'none', zIndex: 40 }}
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const row = payload[0].payload;
                    const rawRow = row._raw || row;
                    return (
                      <div className="bg-[#102A43] text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-slate-700 space-y-1 min-w-[200px] tabular-nums">
                        <div className="font-bold border-b border-slate-700 pb-1">{rawRow[xKey]}</div>
                        {series.map(sr => (
                          <div key={sr.dataKey} className="flex justify-between gap-4">
                            <span className="text-slate-300">{sr.label}:</span>
                            <span className="font-semibold">
                              {is100Pct
                                ? `${Number(row[sr.dataKey] || 0).toFixed(2)}% (${valueFormatter(Number(rawRow[sr.dataKey] || 0))})`
                                : valueFormatter(Number(rawRow[sr.dataKey] || 0))}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  }}
                />
                {series.map((sr, idx) => (
                  <Bar
                    key={sr.dataKey}
                    dataKey={sr.dataKey}
                    name={sr.label}
                    fill={sr.color}
                    stackId={stacked || is100Pct ? 'stack' : undefined}
                    radius={
                      stacked || is100Pct
                        ? idx === series.length - 1
                          ? [5, 5, 0, 0]
                          : [0, 0, 0, 0]
                        : [5, 5, 0, 0]
                    }
                    maxBarSize={36}
                    isAnimationActive={false}
                    onClick={(entry: any) => {
                      const raw = entry?.payload?._raw || entry?.payload || entry;
                      if (raw && onCategoryClick) onCategoryClick(raw);
                    }}
                    className={onCategoryClick ? 'cursor-pointer' : undefined}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
};

export interface DoughnutSlice {
  name: string;
  value: number;
  color: string;
  payload?: any;
}

interface ModernDoughnutChartProps {
  title: string;
  slices: DoughnutSlice[];
  centerValue: string;
  centerLabel: string;
  valueFormatter?: (val: number) => string;
  height?: number;
  onSliceClick?: (slice: DoughnutSlice) => void;
}

export const ModernDoughnutChart: React.FC<ModernDoughnutChartProps> = ({
  title,
  slices,
  centerValue,
  centerLabel,
  valueFormatter = (v) => v.toLocaleString('en-IN'),
  height = 260,
  onSliceClick
}) => {
  const nonZero = useMemo(() => slices.filter(s => s.value > 0), [slices]);
  const total = useMemo(() => nonZero.reduce((s, d) => s + d.value, 0), [nonZero]);

  return (
    <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 flex flex-col justify-between h-full space-y-2">
      <div className="pb-2 border-b border-[#E2E8F0]">
        <h4 className="text-[14px] font-bold text-[#102A43] uppercase tracking-tight">{title}</h4>
      </div>

      {nonZero.length === 0 ? (
        <div className="py-12 text-center text-xs text-[#64748B]">No records found for the selected filters.</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
          <div className="relative" style={{ width: '100%', height }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={nonZero}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius="60%"
                  outerRadius="86%"
                  paddingAngle={2}
                  stroke="#FFFFFF"
                  strokeWidth={2}
                  isAnimationActive={false}
                  onClick={(_: any, idx: number) => {
                    const sl = nonZero[idx];
                    if (sl && onSliceClick) onSliceClick(sl);
                  }}
                  className={onSliceClick ? 'cursor-pointer' : undefined}
                >
                  {nonZero.map((s, idx) => (
                    <Cell key={`slice-${s.name}-${idx}`} fill={s.color} />
                  ))}
                </Pie>
                <Tooltip
                  wrapperStyle={{ pointerEvents: 'none', zIndex: 40 }}
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const s = payload[0].payload as DoughnutSlice;
                    const pct = total > 0 ? (s.value / total) * 100 : 0;
                    return (
                      <div className="bg-[#102A43] text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-slate-700 tabular-nums">
                        <div className="font-bold">{s.name}</div>
                        <div className="text-[#5EEAD4] font-semibold">
                          {valueFormatter(s.value)} ({pct.toFixed(2)}%)
                        </div>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-4 text-center">
              <span className="text-lg font-bold text-[#102A43] tabular-nums leading-tight">{centerValue}</span>
              <span className="text-[11px] font-medium text-[#64748B] mt-0.5">{centerLabel}</span>
            </div>
          </div>

          <div className="space-y-1.5 max-h-[240px] overflow-y-auto pr-1">
            {nonZero.map((s, idx) => {
              const pct = total > 0 ? (s.value / total) * 100 : 0;
              return (
                <button
                  key={`leg-${s.name}-${idx}`}
                  type="button"
                  onClick={() => onSliceClick && onSliceClick(s)}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] hover:bg-[#E8F5F3] transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: s.color }} />
                    <span className="text-xs font-semibold text-[#172B4D] truncate">{s.name}</span>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-xs font-bold text-[#102A43]">{valueFormatter(s.value)}</div>
                    <div className="text-[10px] text-[#64748B]">{pct.toFixed(2)}%</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

interface AreaTreemapChartProps {
  title: string;
  items: ColumnDatum[];
  valueFormatter?: (val: number) => string;
  height?: number;
  onItemClick?: (item: ColumnDatum) => void;
}

export const AreaTreemapChart: React.FC<AreaTreemapChartProps> = ({
  title,
  items,
  valueFormatter = (v) => v.toLocaleString('en-IN'),
  height = 310,
  onItemClick
}) => {
  const positiveItems = useMemo(() => items.filter(i => i.value > 0), [items]);
  return (
    <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-3 h-full flex flex-col">
      <div className="pb-2 border-b border-[#E2E8F0] flex items-center justify-between">
        <h4 className="text-[14px] font-bold text-[#102A43] uppercase tracking-tight">{title}</h4>
        <span className="text-xs text-[#64748B] tabular-nums">{formatCount(positiveItems.length)}</span>
      </div>
      {positiveItems.length === 0 ? (
        <div className="py-12 text-center text-xs text-[#64748B]">No records found for the selected filters.</div>
      ) : (
        <div style={{ width: '100%', height }} className="flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <Treemap
              data={positiveItems.map(i => ({
                name: i.name,
                size: i.value,
                formattedVal: valueFormatter(i.value),
                originalItem: i
              }))}
              dataKey="size"
              nameKey="name"
              isAnimationActive={false}
              content={<TreemapNode onSelect={onItemClick} />}
            >
              <Tooltip
                wrapperStyle={{ pointerEvents: 'none', zIndex: 40 }}
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const orig = payload[0]?.payload?.originalItem as ColumnDatum | undefined;
                  if (!orig) return null;
                  return (
                    <div className="bg-[#102A43] text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-slate-700 space-y-1 tabular-nums">
                      <div className="font-bold">{orig.name}</div>
                      <div className="text-[#5EEAD4] font-semibold">{valueFormatter(orig.value)}</div>
                      {orig.meta &&
                        Object.entries(orig.meta).map(([k, v]) => (
                          <div key={k} className="flex justify-between gap-4">
                            <span className="text-slate-300">{k}:</span>
                            <span>{v}</span>
                          </div>
                        ))}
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
};

interface HalfDoughnutProgressProps {
  title: string;
  percentage: number;
  primaryLabel: string;
  primaryValue: string;
  secondaryLabel: string;
  secondaryValue: string;
  accentColor?: string;
  onClick?: () => void;
}

export const HalfDoughnutProgress: React.FC<HalfDoughnutProgressProps> = ({
  title,
  percentage,
  primaryLabel,
  primaryValue,
  secondaryLabel,
  secondaryValue,
  accentColor = '#0F766E',
  onClick
}) => {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percentage) ? percentage : 0));
  const data = [
    { name: primaryLabel, value: clamped },
    { name: secondaryLabel, value: Math.max(0, 100 - clamped) }
  ];

  return (
    <div
      onClick={onClick}
      className={`bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 flex flex-col justify-between h-full ${
        onClick ? 'cursor-pointer hover:border-[#0F766E] transition-colors' : ''
      }`}
    >
      <div className="pb-2 border-b border-[#E2E8F0]">
        <h4 className="text-[14px] font-bold text-[#102A43] uppercase tracking-tight">{title}</h4>
      </div>

      <div className="relative flex items-center justify-center" style={{ width: '100%', height: 220 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              cx="50%"
              cy="78%"
              startAngle={180}
              endAngle={0}
              innerRadius="68%"
              outerRadius="95%"
              paddingAngle={0}
              stroke="none"
              isAnimationActive={false}
            >
              <Cell fill={accentColor} />
              <Cell fill="#E2E8F0" />
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute bottom-5 inset-x-0 text-center pointer-events-none tabular-nums">
          <div className="text-3xl font-bold text-[#102A43] leading-none">{clamped.toFixed(1)}%</div>
          <div className="text-xs font-medium text-[#64748B] mt-1">Completion Rate</div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[#E2E8F0] text-xs tabular-nums">
        <div>
          <span className="text-[#64748B] block">{primaryLabel}</span>
          <span className="font-bold text-[#102A43] text-sm">{primaryValue}</span>
        </div>
        <div className="text-right">
          <span className="text-[#64748B] block">{secondaryLabel}</span>
          <span className="font-bold text-[#172B4D] text-sm">{secondaryValue}</span>
        </div>
      </div>
    </div>
  );
};

export interface WaterfallStepItem {
  name: string;
  value: number;
  isTotal?: boolean;
  color?: string;
  payload?: any;
}

export const VerticalWaterfallChart: React.FC<{
  title: string;
  steps: WaterfallStepItem[];
  valueFormatter?: (v: number) => string;
  height?: number;
  onStepClick?: (step: WaterfallStepItem) => void;
}> = ({ title, steps, valueFormatter = (v) => v.toLocaleString('en-IN'), height = 290, onStepClick }) => {
  let running = 0;
  const processed = steps.map(step => {
    if (step.isTotal) {
      const val = step.value !== undefined ? step.value : running;
      return {
        ...step,
        base: 0,
        amount: Math.abs(val),
        displayVal: val,
        fill: step.color || '#102A43'
      };
    }
    const isNeg = step.value < 0;
    const amount = Math.abs(step.value);
    const base = isNeg ? running - amount : running;
    running += step.value;
    return {
      ...step,
      base: Math.max(0, base),
      amount,
      displayVal: step.value,
      fill: step.color || (isNeg ? '#E5484D' : '#059669')
    };
  });

  return (
    <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-2">
      <div className="pb-2 border-b border-[#E2E8F0]">
        <h4 className="text-[14px] font-bold text-[#102A43] uppercase tracking-tight">{title}</h4>
      </div>
      <div style={{ width: '100%', height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={processed} margin={{ top: 18, right: 16, left: 10, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis dataKey="name" tick={{ fontSize: 10.5, fill: '#172B4D', fontWeight: 600 }} interval={0} angle={-15} textAnchor="end" height={54} />
            <YAxis tick={{ fontSize: 10.5, fill: '#64748B' }} tickFormatter={(v) => valueFormatter(v)} width={76} />
            <Tooltip
              cursor={{ fill: '#E8F5F3', opacity: 0.4 }}
              wrapperStyle={{ pointerEvents: 'none', zIndex: 40 }}
              content={({ active, payload }) => {
                if (!active || !payload || !payload.length) return null;
                const p = payload[0].payload;
                return (
                  <div className="bg-[#102A43] text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-slate-700 tabular-nums">
                    <div className="font-bold">{p.name}</div>
                    <div className="text-[#5EEAD4] font-semibold">
                      {p.isTotal ? '' : p.displayVal >= 0 ? '+' : '-'}
                      {valueFormatter(Math.abs(p.displayVal))}
                    </div>
                  </div>
                );
              }}
            />
            <Bar dataKey="base" stackId="wf" fill="transparent" isAnimationActive={false} />
            <Bar
              dataKey="amount"
              stackId="wf"
              radius={[5, 5, 0, 0]}
              isAnimationActive={false}
              onClick={(entry: any) => {
                const p = entry?.payload || entry;
                if (p && onStepClick) onStepClick(p);
              }}
              className={onStepClick ? 'cursor-pointer' : undefined}
            >
              {processed.map((entry, idx) => (
                <Cell key={`wf-${idx}`} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export interface HistogramBinItem {
  binRange: string;
  count: number;
  pct: number;
  color?: string;
  payload?: any;
}

export const VerticalHistogramChart: React.FC<{
  title: string;
  bins: HistogramBinItem[];
  height?: number;
  onBinClick?: (bin: HistogramBinItem) => void;
}> = ({ title, bins, height = 270, onBinClick }) => (
  <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-2">
    <div className="pb-2 border-b border-[#E2E8F0]">
      <h4 className="text-[14px] font-bold text-[#102A43] uppercase tracking-tight">{title}</h4>
    </div>
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={bins} margin={{ top: 18, right: 16, left: 6, bottom: 16 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
          <XAxis dataKey="binRange" tick={{ fontSize: 10.5, fill: '#172B4D', fontWeight: 600 }} interval={0} />
          <YAxis tick={{ fontSize: 10.5, fill: '#64748B' }} />
          <Tooltip
            cursor={{ fill: '#E8F5F3', opacity: 0.45 }}
            wrapperStyle={{ pointerEvents: 'none', zIndex: 40 }}
            content={({ active, payload }) => {
              if (!active || !payload || !payload.length) return null;
              const p = payload[0].payload as HistogramBinItem;
              return (
                <div className="bg-[#102A43] text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-slate-700 tabular-nums">
                  <div className="font-bold">{p.binRange}</div>
                  <div className="text-[#5EEAD4] font-semibold">
                    {formatCount(p.count)} records ({p.pct.toFixed(1)}%)
                  </div>
                </div>
              );
            }}
          />
          <Bar
            dataKey="count"
            radius={[5, 5, 0, 0]}
            maxBarSize={44}
            isAnimationActive={false}
            onClick={(entry: any) => {
              const p = entry?.payload || entry;
              if (p && onBinClick) onBinClick(p);
            }}
            className={onBinClick ? 'cursor-pointer' : undefined}
          >
            <LabelList dataKey="count" position="top" style={{ fontSize: 10, fontWeight: 700, fill: '#102A43' }} />
            {bins.map((b, i) => (
              <Cell key={`h-${i}`} fill={b.color || '#2563EB'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  </div>
);

export const CalendarHeatmapGrid: React.FC<{
  title: string;
  dailyCounts: Array<{ date: string; count: number; valueLabel?: string; payload?: any }>;
  onDayClick?: (item: { date: string; count: number; payload?: any }) => void;
}> = ({ title, dailyCounts, onDayClick }) => {
  const max = useMemo(() => Math.max(1, ...dailyCounts.map(d => d.count)), [dailyCounts]);
  const sorted = useMemo(() => [...dailyCounts].sort((a, b) => a.date.localeCompare(b.date)).slice(-60), [dailyCounts]);

  return (
    <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between pb-2 border-b border-[#E2E8F0]">
        <h4 className="text-[14px] font-bold text-[#102A43] uppercase tracking-tight">{title}</h4>
        <span className="text-xs text-[#64748B] tabular-nums">{formatCount(sorted.length)} Active Days</span>
      </div>
      {sorted.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#64748B]">No dated activity available.</div>
      ) : (
        <div className="grid grid-cols-6 sm:grid-cols-10 lg:grid-cols-15 gap-1.5">
          {sorted.map(d => {
            const ratio = d.count / max;
            const bg =
              ratio > 0.75
                ? 'bg-[#0F766E] text-white border-[#0F766E]'
                : ratio > 0.45
                  ? 'bg-[#14B8A6] text-white border-[#0D9488]'
                  : ratio > 0.15
                    ? 'bg-[#CCFBF1] text-[#0F766E] border-[#99F6E4]'
                    : 'bg-[#F5F7FB] text-[#172B4D] border-[#E2E8F0]';
            const [y, m, day] = d.date.split('-');
            return (
              <button
                key={d.date}
                type="button"
                onClick={() => onDayClick && onDayClick(d)}
                title={`${day}-${m}-${y}: ${d.count} records${d.valueLabel ? ` (${d.valueLabel})` : ''}`}
                className={`p-1.5 rounded-lg border text-center transition-opacity hover:opacity-90 cursor-pointer tabular-nums ${bg}`}
              >
                <div className="text-[10px] opacity-80">{day}/{m}</div>
                <div className="text-xs font-bold">{d.count}</div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const QualityScatterMatrix: React.FC<{
  title: string;
  points: Array<{ name: string; x: number; y: number; z: number; color?: string; payload?: any }>;
  xLabel: string;
  yLabel: string;
  height?: number;
  onPointClick?: (pt: any) => void;
}> = ({ title, points, xLabel, yLabel, height = 300, onPointClick }) => (
  <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-2">
    <div className="pb-2 border-b border-[#E2E8F0]">
      <h4 className="text-[14px] font-bold text-[#102A43] uppercase tracking-tight">{title}</h4>
    </div>
    {points.length === 0 ? (
      <div className="py-12 text-center text-xs text-[#64748B]">No scatter points available.</div>
    ) : (
      <div style={{ width: '100%', height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 12, right: 20, bottom: 22, left: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
            <XAxis
              type="number"
              dataKey="x"
              name={xLabel}
              tick={{ fontSize: 10.5, fill: '#64748B' }}
              label={{ value: xLabel, position: 'insideBottom', offset: -12, fontSize: 11, fill: '#172B4D', fontWeight: 600 }}
            />
            <YAxis
              type="number"
              dataKey="y"
              name={yLabel}
              tick={{ fontSize: 10.5, fill: '#64748B' }}
              label={{ value: yLabel, angle: -90, position: 'insideLeft', fontSize: 11, fill: '#172B4D', fontWeight: 600 }}
            />
            <ZAxis type="number" dataKey="z" range={[60, 380]} />
            <Tooltip
              cursor={{ strokeDasharray: '3 3' }}
              wrapperStyle={{ pointerEvents: 'none', zIndex: 40 }}
              content={({ active, payload }) => {
                if (!active || !payload || !payload.length) return null;
                const pt = payload[0].payload;
                return (
                  <div className="bg-[#102A43] text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-slate-700 tabular-nums space-y-1">
                    <div className="font-bold">{pt.name}</div>
                    <div>{xLabel}: {Number(pt.x).toFixed(2)}</div>
                    <div>{yLabel}: {Number(pt.y).toFixed(2)}</div>
                  </div>
                );
              }}
            />
            <Scatter
              data={points}
              fill="#0F766E"
              isAnimationActive={false}
              onClick={(entry: any) => {
                const pt = entry?.payload || entry;
                if (pt && onPointClick) onPointClick(pt);
              }}
              className={onPointClick ? 'cursor-pointer' : undefined}
            >
              {points.map((p, i) => (
                <Cell key={`sc-${i}`} fill={p.color || '#0F766E'} />
              ))}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    )}
  </div>
);

export const MatrixHeatmapGrid: React.FC<{
  title: string;
  rows: string[];
  cols: string[];
  cells: Array<{ row: string; col: string; value: number; display?: string; payload?: any }>;
  onCellClick?: (cell: { row: string; col: string; value: number; payload?: any }) => void;
}> = ({ title, rows, cols, cells, onCellClick }) => {
  const map = useMemo(() => {
    const m = new Map<string, { value: number; display?: string; payload?: any }>();
    cells.forEach(c => m.set(`${c.row}__${c.col}`, c));
    return m;
  }, [cells]);
  const maxVal = useMemo(() => Math.max(1, ...cells.map(c => c.value)), [cells]);

  return (
    <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-3">
      <div className="pb-2 border-b border-[#E2E8F0] flex items-center justify-between">
        <h4 className="text-[14px] font-bold text-[#102A43] uppercase tracking-tight">{title}</h4>
      </div>
      {rows.length === 0 || cols.length === 0 ? (
        <div className="py-10 text-center text-xs text-[#64748B]">No matrix data available.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="clean-print-table w-full border-collapse text-xs">
            <thead>
              <tr>
                <th className="p-2 text-left bg-[#102A43] text-white font-semibold rounded-tl-md">Entity</th>
                {cols.map(c => (
                  <th key={c} className="p-2 text-center bg-[#102A43] text-white font-semibold whitespace-nowrap">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {rows.map(r => (
                <tr key={r}>
                  <td className="p-2 font-semibold text-[#172B4D] whitespace-nowrap">{r}</td>
                  {cols.map(c => {
                    const cell = map.get(`${r}__${c}`);
                    const val = cell?.value || 0;
                    const ratio = val > 0 ? val / maxVal : 0;
                    const bg =
                      val <= 0
                        ? '#F8FAFC'
                        : `rgba(15, 118, 110, ${(0.14 + ratio * 0.78).toFixed(2)})`;
                    const fg = ratio > 0.52 ? '#FFFFFF' : '#172B4D';
                    return (
                      <td key={c} className="p-1 text-center">
                        <button
                          type="button"
                          disabled={val <= 0}
                          onClick={() => val > 0 && onCellClick && onCellClick({ row: r, col: c, value: val, payload: cell?.payload })}
                          style={{ backgroundColor: bg, color: fg }}
                          className={`w-full py-1.5 px-2 rounded font-semibold tabular-nums ${
                            val > 0 && onCellClick ? 'cursor-pointer hover:opacity-90' : 'cursor-default'
                          }`}
                        >
                          {val > 0 ? (cell?.display || formatCount(val)) : '—'}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
