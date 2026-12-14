import React from 'react';
import { ResponsiveContainer, Treemap, Tooltip } from 'recharts';

export interface TreemapItem {
  name: string;
  size: number;
  sharePct?: number;
  secondaryLabel?: string;
  color?: string;
}

interface TreemapChartProps {
  title: string;
  subtitle?: string;
  data: TreemapItem[];
  valueFormatter?: (value: number) => string;
  height?: number;
  rightSlot?: React.ReactNode;
  onItemClick?: (item: TreemapItem) => void;
}

const TREEMAP_PALETTE = [
  '#D94B5A',
  '#0f766e',
  '#1d4ed8',
  '#b45309',
  '#7c3aed',
  '#0369a1',
  '#047857',
  '#be185d',
  '#4338ca',
  '#334155',
  '#0d9488',
  '#e11d48'
];

interface CustomTreemapNodeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  name?: string;
  sharePct?: number;
  color?: string;
  depth?: number;
  onSelect?: (name: string) => void;
}

const CustomTreemapContent: React.FC<CustomTreemapNodeProps> = ({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  index = 0,
  name = '',
  sharePct = 0,
  color,
  depth = 0,
  onSelect
}) => {
  if (depth !== 1 || width < 6 || height < 6) return null;

  const fill = color || TREEMAP_PALETTE[index % TREEMAP_PALETTE.length];
  const canShowText = width > 56 && height > 34;
  const canShowSub = width > 64 && height > 48;
  const maxChars = Math.max(4, Math.floor(width / 7.5));
  const label = name.length > maxChars ? `${name.slice(0, maxChars - 1)}…` : name;

  return (
    <g
      onClick={() => onSelect && name && onSelect(name)}
      style={{ cursor: onSelect ? 'pointer' : 'default' }}
    >
      <rect
        x={x + 1}
        y={y + 1}
        width={Math.max(0, width - 2)}
        height={Math.max(0, height - 2)}
        rx={4}
        fill={fill}
        stroke="#ffffff"
        strokeWidth={1.5}
      />
      {canShowText && (
        <text
          x={x + 8}
          y={y + 18}
          fill="#ffffff"
          fontSize={10.5}
          fontWeight={700}
          fontFamily="sans-serif"
        >
          {label}
        </text>
      )}
      {canShowSub && (
        <text
          x={x + 8}
          y={y + 33}
          fill="rgba(255,255,255,0.9)"
          fontSize={10}
          fontWeight={600}
          fontFamily="monospace"
        >
          {sharePct.toFixed(1)}%
        </text>
      )}
    </g>
  );
};

export const TreemapChart: React.FC<TreemapChartProps> = ({
  title,
  subtitle,
  data,
  valueFormatter = (v) => v.toLocaleString('en-IN'),
  height = 340,
  rightSlot,
  onItemClick
}) => {
  const validData = data.filter(d => d.size > 0);
  const total = validData.reduce((s, d) => s + d.size, 0);

  const enriched = validData.map((d, i) => ({
    ...d,
    sharePct: d.sharePct ?? (total > 0 ? (d.size / total) * 100 : 0),
    color: d.color || TREEMAP_PALETTE[i % TREEMAP_PALETTE.length]
  }));

  const handleSelectByName = (name: string) => {
    if (!onItemClick) return;
    const found = enriched.find(item => item.name === name);
    if (found) onItemClick(found);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-col justify-between h-full">
      <div className="pb-2 border-b border-slate-100 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 truncate">{title}</h4>
          {subtitle && <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">{subtitle}</p>}
        </div>
        {rightSlot}
      </div>

      <div className="pt-3 flex-1" style={{ width: '100%', height }}>
        {enriched.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-400">
            No positive distribution values available for current filters.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <Treemap
              data={enriched}
              dataKey="size"
              nameKey="name"
              stroke="#ffffff"
              isAnimationActive={false}
              content={<CustomTreemapContent onSelect={onItemClick ? handleSelectByName : undefined} />}
            >
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const row = payload[0].payload as TreemapItem & { sharePct: number };
                  return (
                    <div className="bg-slate-900 text-slate-50 rounded-lg px-3 py-2 text-[11px] font-mono shadow-lg border border-slate-700 space-y-0.5">
                      <div className="font-sans font-bold text-white">{row.name}</div>
                      <div className="text-emerald-300 font-bold">
                        {valueFormatter(row.size)} ({row.sharePct.toFixed(2)}%)
                      </div>
                      {row.secondaryLabel && <div className="text-slate-300">{row.secondaryLabel}</div>}
                    </div>
                  );
                }}
              />
            </Treemap>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};
