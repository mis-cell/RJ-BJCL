import React from 'react';
import {
  RefreshCcw,
  Download,
  FileText,
  Printer,
  Maximize2,
  Minimize2,
  Menu,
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
  onOpenMobileMenu: () => void;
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
  onOpenMobileMenu,
  onRefresh,
  onExportExcel,
  onExportPDF,
  onPrint,
  onToggleFullScreen
}) => {
  return (
    <div className="space-y-2">
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl px-4 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-2 border border-[#E2E8F0] rounded-lg text-[#102A43] hover:bg-[#F5F7FB] shrink-0 cursor-pointer"
            aria-label="Open report menu"
          >
            <Menu className="w-4 h-4" />
          </button>

          <div className="min-w-0">
            <h1 className="text-[20px] sm:text-[22px] font-bold text-[#102A43] tracking-tight truncate uppercase">
              {reportTitle}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] mt-0.5 tabular-nums">
              <span>{financialYearLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{reportingPeriodLabel}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={financialUnit}
            onChange={e => onFinancialUnitChange(e.target.value as FinancialUnit)}
            aria-label="Currency Display Unit"
            className="px-2.5 py-1.5 text-xs font-semibold border border-[#E2E8F0] rounded-lg bg-[#F5F7FB] text-[#102A43] cursor-pointer"
          >
            <option value="INR">Unit: Actual INR (₹)</option>
            <option value="THOUSANDS">Unit: Thousands (₹ K)</option>
            <option value="LAKHS">Unit: Lakhs (₹ L)</option>
            <option value="CRORES">Unit: Crores (₹ Cr)</option>
          </select>

          <button
            type="button"
            onClick={onToggleFilters}
            className={`px-3 py-1.5 text-xs font-semibold border rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              showFilters
                ? 'bg-[#E8F5F3] text-[#0F766E] border-[#0F766E]/40'
                : 'bg-[#FFFFFF] text-[#172B4D] border-[#E2E8F0] hover:bg-[#F5F7FB]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filters</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="px-3 py-1.5 text-xs font-semibold border border-[#E2E8F0] rounded-lg bg-[#FFFFFF] text-[#172B4D] hover:bg-[#F5F7FB] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCcw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={onExportExcel}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0F766E] hover:bg-[#0D9488] text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={onExportPDF}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>

          <button
            type="button"
            onClick={onPrint}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#102A43] hover:bg-[#1E3A5F] text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>

          <button
            type="button"
            onClick={onToggleFullScreen}
            className="p-1.5 border border-[#E2E8F0] rounded-lg bg-[#FFFFFF] text-[#102A43] hover:bg-[#F5F7FB] shrink-0 cursor-pointer"
            title={isFullScreen ? 'Exit Full Screen' : 'Full Screen'}
          >
            {isFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {dataStatus && dataStatus.status !== 'complete' && (
        <div className="bg-[#FEF3C7] border border-[#F59E0B] text-[#92400E] rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs font-medium">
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
            className="px-2.5 py-1 rounded bg-[#FFFFFF] border border-[#F59E0B] text-[#92400E] font-semibold cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
};
