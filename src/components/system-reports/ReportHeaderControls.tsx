import React from 'react';
import {
  RefreshCcw,
  Download,
  FileText,
  Printer,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  AlertCircle
} from 'lucide-react';
import { DataCompletenessStatus, FinancialUnit } from '../../types/systemReport.types';

interface ReportHeaderControlsProps {
  reportTitle: string;
  financialYearLabel: string;
  reportingPeriodLabel: string;
  financialUnit: FinancialUnit;
  loading: boolean;
  isFullScreen: boolean;
  showFilters: boolean;
  dataStatus?: DataCompletenessStatus;
  onFinancialUnitChange: (unit: FinancialUnit) => void;
  onToggleFilters: () => void;
  onRefresh: () => void;
  onExportExcel: () => void;
  onExportPDF: () => void;
  onPrint: () => void;
  onToggleFullScreen: () => void;
}

export const ReportHeaderControls: React.FC<ReportHeaderControlsProps> = ({
  reportTitle,
  financialYearLabel,
  reportingPeriodLabel,
  financialUnit,
  loading,
  isFullScreen,
  showFilters,
  dataStatus,
  onFinancialUnitChange,
  onToggleFilters,
  onRefresh,
  onExportExcel,
  onExportPDF,
  onPrint,
  onToggleFullScreen
}) => {
  return (
    <div className="space-y-2">
      <div className="bg-gradient-to-r from-[#E85A5A] to-[#D94B5A] rounded-xl px-4 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3 shadow-sm">
        <div className="min-w-0">
          <h1 className="text-[19px] sm:text-[21px] font-bold text-white tracking-tight truncate uppercase">
            {reportTitle}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#FDE7E6] mt-0.5 tabular-nums">
            <span>{financialYearLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{reportingPeriodLabel}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={financialUnit}
            onChange={e => onFinancialUnitChange(e.target.value as FinancialUnit)}
            aria-label="Currency Display Unit"
            className="px-2.5 py-1.5 text-xs font-semibold border border-white/30 rounded-lg bg-white text-[#111111] cursor-pointer"
          >
            <option value="AUTO">Unit: Auto (₹ Cr / L)</option>
            <option value="CRORES">Unit: Crores (₹ Cr)</option>
            <option value="LAKHS">Unit: Lakhs (₹ L)</option>
            <option value="THOUSANDS">Unit: Thousands (₹ K)</option>
            <option value="INR">Unit: Actual INR (₹)</option>
          </select>

          <button
            type="button"
            onClick={onToggleFilters}
            className={`px-3 py-1.5 text-xs font-semibold border rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              showFilters
                ? 'bg-[#FFE08A] text-[#111111] border-[#F5B942]'
                : 'bg-white/15 text-white border-white/30 hover:bg-white/25'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filters</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="px-3 py-1.5 text-xs font-semibold border border-white/30 rounded-lg bg-white/15 text-white hover:bg-white/25 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCcw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={onExportExcel}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white text-[#D94B5A] hover:bg-[#FFF2CC] hover:text-[#111111] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-xs transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={onExportPDF}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/20 hover:bg-white/30 border border-white/30 text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>

          <button
            type="button"
            onClick={onPrint}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/20 hover:bg-white/30 border border-white/30 text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>

          <button
            type="button"
            onClick={onToggleFullScreen}
            className="p-1.5 border border-white/30 rounded-lg bg-white/15 text-white hover:bg-white/25 shrink-0 cursor-pointer"
            title={isFullScreen ? 'Exit Full Screen' : 'Full Screen'}
          >
            {isFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {dataStatus && dataStatus.status !== 'complete' && (
        <div className="bg-[#FFF2CC] border border-[#F5B942] text-[#92400E] rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs font-medium">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              {dataStatus.status === 'unavailable'
                ? 'Report data is currently unavailable. Please refresh.'
                : 'Some report data is unavailable. Please refresh.'}
            </span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="px-2.5 py-1 rounded bg-[#FFFFFF] border border-[#F5B942] text-[#111111] font-semibold cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
};
