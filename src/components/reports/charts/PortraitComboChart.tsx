import React from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';

interface PortraitComboChartProps {
  title: string;
  subtitle?: string;
  data: Array<Record<string, any>>;
  categoryKey: string;
  barKey: string;
  barName: string;
  barColor?: string;
  lineKey: string;
  lineName: string;
  lineColor?: string;
  secondaryBarKey?: string;
  secondaryBarName?: string;
  secondaryBarColor?: string;
  leftTickFormatter?: (v: number) => string;
  rightTickFormatter?: (v: number) => string;
  valueFormatter?: (v: number, name: string) => string;
  height?: number;
  rightSlot?: React.ReactNode;
  onItemClick?: (row: Record<string, any>) => void;
}

export const PortraitComboChart: React.FC<PortraitComboChartProps> = ({
  title,
  subtitle,
  data,
  categoryKey,
  barKey,
  barName,
  barColor = '#0f766e',
  lineKey,
  lineName,
  lineColor = '#D94B5A',
  secondaryBarKey,
  secondaryBarName,
  secondaryBarColor = '#64748b',
  leftTickFormatter = (v) => v.toLocaleString('en-IN'),
  rightTickFormatter = (v) => `${v}%`,
  valueFormatter = (v) => Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 }),
  height = 340,
  rightSlot,
  onItemClick
}) => {
  const prepared = data.map(row => {
    const raw = String(row[categoryKey] ?? '');
    return {
      ...row,
      __shortLabel: raw.length > 14 ? `${raw.slice(0, 13)}…` : raw,
      __fullLabel: row.fullName || raw
    };
  });

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-col justify-between h-full">
      <div className="pb-2 border-b border-slate-100 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 truncate">{title}</h4>
          {subtitle && <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">{subtitle}</p>}
        </div>
        {rightSlot}
      </div>

      <div className="pt-3 flex-1" style={{ width: '100%', height }}>
        {prepared.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-400">
            No combo data available for current filters.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={prepared} margin={{ top: 10, right: 12, left: 0, bottom: 26 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis
                dataKey="__shortLabel"
                tick={{ fontSize: 9.5, fill: '#334155', fontWeight: 600 }}
                angle={-24}
                textAnchor="end"
                interval={0}
                height={62}
              />
              <YAxis
                yAxisId="left"
                tick={{ fontSize: 10, fill: '#64748b', fontFamily: 'monospace' }}
                tickFormatter={leftTickFormatter}
                width={54}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fontSize: 10, fill: lineColor, fontFamily: 'monospace' }}
                tickFormatter={rightTickFormatter}
                width={44}
              />
              <Tooltip
                formatter={(val: any, name: any) => [valueFormatter(Number(val), String(name)), name]}
                labelFormatter={(_label: any, payload: any) => payload?.[0]?.payload?.__fullLabel || ''}
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  color: '#f8fafc',
                  borderRadius: '8px',
                  fontSize: '11px',
                  fontFamily: 'monospace'
                }}
              />
              <Legend wrapperStyle={{ fontSize: '10.5px', paddingTop: '4px' }} />
              {secondaryBarKey && (
                <Bar
                  yAxisId="left"
                  dataKey={secondaryBarKey}
                  name={secondaryBarName || secondaryBarKey}
                  fill={secondaryBarColor}
                  radius={[4, 4, 0, 0]}
                  onClick={(entry: any) => onItemClick && entry?.payload && onItemClick(entry.payload)}
                  className={onItemClick ? 'cursor-pointer' : undefined}
                />
              )}
              <Bar
                yAxisId="left"
                dataKey={barKey}
                name={barName}
                fill={barColor}
                radius={[4, 4, 0, 0]}
                onClick={(entry: any) => onItemClick && entry?.payload && onItemClick(entry.payload)}
                className={onItemClick ? 'cursor-pointer' : undefined}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey={lineKey}
                name={lineName}
                stroke={lineColor}
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: lineColor }}
                activeDot={{ r: 5 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};
