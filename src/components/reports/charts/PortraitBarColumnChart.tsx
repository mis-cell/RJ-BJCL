import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  Cell
} from 'recharts';

export interface PortraitBarSeries {
  dataKey: string;
  name: string;
  color: string;
  stackId?: string;
}

interface PortraitBarColumnChartProps {
  title: string;
  subtitle?: string;
  data: Array<Record<string, any>>;
  categoryKey: string;
  series: PortraitBarSeries[];
  variant?: 'column' | 'bar' | 'stacked_column' | 'clustered_bar';
  valueFormatter?: (value: number, seriesName?: string) => string;
  tickFormatter?: (value: number) => string;
  height?: number;
  rightSlot?: React.ReactNode;
  onBarClick?: (row: Record<string, any>) => void;
}

export const PortraitBarColumnChart: React.FC<PortraitBarColumnChartProps> = ({
  title,
  subtitle,
  data,
  categoryKey,
  series,
  variant = 'column',
  valueFormatter = (v) => Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 }),
  tickFormatter = (v) => Number(v).toLocaleString('en-IN'),
  height = 340,
  rightSlot,
  onBarClick
}) => {
  const isHorizontal = variant === 'bar' || variant === 'clustered_bar';
  const prepared = data.map(row => {
    const raw = String(row[categoryKey] ?? '');
    const maxLen = isHorizontal ? 18 : 14;
    return {
      ...row,
      __shortLabel: raw.length > maxLen ? `${raw.slice(0, maxLen - 1)}…` : raw,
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
            No records available for the selected filters.
          </div>
        ) : isHorizontal ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={prepared}
              layout="vertical"
              margin={{ top: 4, right: 18, left: 6, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
              <XAxis
                type="number"
                tick={{ fontSize: 10, fill: '#64748b', fontFamily: 'monospace' }}
                tickFormatter={tickFormatter}
              />
              <YAxis
                type="category"
                dataKey="__shortLabel"
                width={126}
                tick={{ fontSize: 10, fill: '#334155', fontWeight: 600 }}
              />
              <Tooltip
                cursor={{ fill: '#f8fafc' }}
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
              {series.length > 1 && <Legend wrapperStyle={{ fontSize: '10.5px', paddingTop: '4px' }} />}
              {series.map((s) => (
                <Bar
                  key={s.dataKey}
                  dataKey={s.dataKey}
                  name={s.name}
                  fill={s.color}
                  stackId={s.stackId}
                  radius={[0, 4, 4, 0]}
                  barSize={series.length > 1 ? 10 : 16}
                  onClick={(entry: any) => onBarClick && entry?.payload && onBarClick(entry.payload)}
                  className={onBarClick ? 'cursor-pointer' : undefined}
                >
                  {series.length === 1 &&
                    prepared.map((entry, idx) => (
                      <Cell key={`cell-${idx}`} fill={(entry as any).color || s.color} />
                    ))}
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={prepared}
              margin={{ top: 10, right: 12, left: 0, bottom: 26 }}
            >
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
                tick={{ fontSize: 10, fill: '#64748b', fontFamily: 'monospace' }}
                tickFormatter={tickFormatter}
                width={52}
              />
              <Tooltip
                cursor={{ fill: '#f8fafc' }}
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
              {series.length > 1 && <Legend wrapperStyle={{ fontSize: '10.5px', paddingTop: '4px' }} />}
              {series.map((s) => (
                <Bar
                  key={s.dataKey}
                  dataKey={s.dataKey}
                  name={s.name}
                  fill={s.color}
                  stackId={variant === 'stacked_column' ? (s.stackId || 'stack') : s.stackId}
                  radius={variant === 'stacked_column' ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                  onClick={(entry: any) => onBarClick && entry?.payload && onBarClick(entry.payload)}
                  className={onBarClick ? 'cursor-pointer' : undefined}
                >
                  {series.length === 1 &&
                    prepared.map((entry, idx) => (
                      <Cell key={`col-${idx}`} fill={(entry as any).color || s.color} />
                    ))}
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};
