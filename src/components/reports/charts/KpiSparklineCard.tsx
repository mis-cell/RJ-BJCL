import React from 'react';
import { ResponsiveContainer, AreaChart, Area, Tooltip } from 'recharts';

export interface SparklinePoint {
  label: string;
  value: number;
}

interface KpiSparklineCardProps {
  title: string;
  value: string;
  subtitle?: string;
  sparkData?: SparklinePoint[];
  accentColor?: string;
  dark?: boolean;
  onClick?: () => void;
}

export const KpiSparklineCard: React.FC<KpiSparklineCardProps> = ({
  title,
  value,
  subtitle,
  sparkData = [],
  accentColor = '#D94B5A',
  dark = false,
  onClick
}) => {
  const safeId = React.useId().replace(/:/g, '');
  const hasSpark = sparkData.length >= 2;

  const content = (
    <div className="flex flex-col justify-between h-full gap-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span
            className={`text-[10px] font-bold uppercase tracking-wider block ${
              dark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            {title}
          </span>
          <div
            className={`text-lg font-black font-mono tabular-nums mt-1 leading-tight ${
              dark ? 'text-white' : 'text-slate-900'
            }`}
          >
            {value}
          </div>
        </div>
      </div>

      {hasSpark && (
        <div style={{ width: '100%', height: 42 }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={sparkData} margin={{ top: 4, right: 2, left: 2, bottom: 0 }}>
              <defs>
                <linearGradient id={`spark-${safeId}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={accentColor} stopOpacity={0.32} />
                  <stop offset="95%" stopColor={accentColor} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const pt = payload[0].payload as SparklinePoint;
                  return (
                    <div className="bg-slate-900 text-slate-50 rounded px-2 py-1 text-[10px] font-mono border border-slate-700 shadow-md">
                      {pt.label}: {Number(pt.value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke={accentColor}
                strokeWidth={2}
                fill={`url(#spark-${safeId})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {subtitle && (
        <span className={`text-[10.5px] block truncate ${dark ? 'text-slate-300' : 'text-slate-500'}`}>
          {subtitle}
        </span>
      )}
    </div>
  );

  const baseClass = `text-left rounded-xl p-3.5 shadow-2xs transition h-full ${
    dark
      ? 'bg-slate-900 text-white border border-slate-800 hover:bg-slate-800'
      : 'bg-white border border-slate-200 hover:border-slate-400'
  } ${onClick ? 'cursor-pointer' : ''}`;

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={baseClass}>
        {content}
      </button>
    );
  }

  return <div className={baseClass}>{content}</div>;
};
