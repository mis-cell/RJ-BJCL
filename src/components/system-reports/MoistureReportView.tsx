import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Droplets,
  FileText,
  Filter,
  Layers,
  Printer,
  RefreshCcw,
  RotateCcw,
  Scale,
  Search,
  X
} from 'lucide-react';
import {
  MoistureReportFilterCriteria,
  MoistureReportMrGroup,
  ReportFilterCriteria,
  SystemReportDataset,
  calculateMoistureReportTotals,
  createMoistureReportPdfBlobUrl,
  downloadMoistureReportPDF,
  exportMoistureReportToExcel,
  extractMoistureFilterOptions,
  filterAndSortMoistureReportMrs,
  formatCount,
  formatDisplayDate,
  formatQuantityMT
} from '../../services/systemReportEngine';
import { initUserMap } from '../../lib/userResolver';
import { CustomExportHandlers } from './ArrivalReportView';
import { DrillDownNode } from './EnterpriseDrillDownModal';

interface MoistureReportViewProps {
  dataset: SystemReportDataset;
  globalFilters: ReportFilterCriteria;
  showFilters: boolean;
  loading: boolean;
  onSyncGlobalFilters: (next: ReportFilterCriteria) => void;
  onRefresh: () => void;
  onOpenDrillDown: (node: DrillDownNode) => void;
  onRegisterCustomExport: (handlers: CustomExportHandlers | null) => void;
}

const mapGlobalToMoisture = (g: ReportFilterCriteria): MoistureReportFilterCriteria => ({
  searchQuery: g.searchQuery || undefined,
  financialYear: g.financialYear || undefined,
  dateBy: 'mr',
  dateFrom: g.dateFrom || undefined,
  dateTo: g.dateTo || undefined,
  mrNo: g.mrNo || undefined,
  supplier: g.supplier || undefined,
  broker: g.broker || undefined,
  area: g.area || undefined,
  grade: g.grade || undefined,
  sortBy: 'date_desc'
});

export const MoistureReportView: React.FC<MoistureReportViewProps> = ({
  dataset,
  globalFilters,
  showFilters,
  loading,
  onSyncGlobalFilters,
  onRefresh,
  onOpenDrillDown,
  onRegisterCustomExport
}) => {
  const allMrs = useMemo(() => dataset.moistureReportMrs || [], [dataset.moistureReportMrs]);
  const filterOptions = useMemo(() => extractMoistureFilterOptions(allMrs), [allMrs]);

  const [draftFilters, setDraftFilters] = useState<MoistureReportFilterCriteria>(() =>
    mapGlobalToMoisture(globalFilters)
  );
  const [appliedFilters, setAppliedFilters] = useState<MoistureReportFilterCriteria>(() =>
    mapGlobalToMoisture(globalFilters)
  );
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // A4 Portrait PDF Preview / Print Modal state
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const previewUrlRef = useRef<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    initUserMap().catch(() => {});
  }, []);

  const lastGlobalSigRef = useRef<string>(JSON.stringify(mapGlobalToMoisture(globalFilters)));
  useEffect(() => {
    const mapped = mapGlobalToMoisture(globalFilters);
    const sig = JSON.stringify(mapped);
    if (sig !== lastGlobalSigRef.current) {
      lastGlobalSigRef.current = sig;
      setDraftFilters(prev => ({
        ...mapped,
        dateBy: prev.dateBy || 'mr',
        arrivalNo: prev.arrivalNo,
        sortBy: prev.sortBy || 'date_desc'
      }));
      setAppliedFilters(prev => ({
        ...mapped,
        dateBy: prev.dateBy || 'mr',
        arrivalNo: prev.arrivalNo,
        sortBy: prev.sortBy || 'date_desc'
      }));
      setCurrentPage(1);
    }
  }, [globalFilters]);

  const filteredMrs = useMemo(
    () => filterAndSortMoistureReportMrs(allMrs, appliedFilters),
    [allMrs, appliedFilters]
  );

  const totals = useMemo(
    () => calculateMoistureReportTotals(filteredMrs),
    [filteredMrs]
  );

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(filteredMrs.length / pageSize)),
    [filteredMrs.length, pageSize]
  );

  const safePage = Math.min(currentPage, totalPages);

  const paginatedMrs = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredMrs.slice(start, start + pageSize);
  }, [filteredMrs, safePage, pageSize]);

  const activeFilterCount = useMemo(() => {
    return Object.entries(appliedFilters).filter(
      ([k, v]) => k !== 'sortBy' && k !== 'dateBy' && v !== undefined && String(v).trim() !== ''
    ).length;
  }, [appliedFilters]);

  const handleApplyFilters = useCallback(() => {
    const cleaned: MoistureReportFilterCriteria = {
      searchQuery: draftFilters.searchQuery?.trim() || undefined,
      financialYear: draftFilters.financialYear || undefined,
      dateBy: draftFilters.dateBy || 'mr',
      dateFrom: draftFilters.dateFrom || undefined,
      dateTo: draftFilters.dateTo || undefined,
      mrNo: draftFilters.mrNo?.trim() || undefined,
      arrivalNo: draftFilters.arrivalNo?.trim() || undefined,
      supplier: draftFilters.supplier || undefined,
      broker: draftFilters.broker || undefined,
      area: draftFilters.area || undefined,
      grade: draftFilters.grade || undefined,
      sortBy: draftFilters.sortBy || 'date_desc'
    };

    setAppliedFilters(cleaned);
    setCurrentPage(1);

    const syncedGlobal: ReportFilterCriteria = {
      ...globalFilters,
      searchQuery: cleaned.searchQuery,
      financialYear: cleaned.financialYear,
      dateFrom: cleaned.dateFrom,
      dateTo: cleaned.dateTo,
      mrNo: cleaned.mrNo,
      supplier: cleaned.supplier,
      broker: cleaned.broker,
      area: cleaned.area,
      grade: cleaned.grade
    };
    lastGlobalSigRef.current = JSON.stringify(mapGlobalToMoisture(syncedGlobal));
    onSyncGlobalFilters(syncedGlobal);
  }, [draftFilters, globalFilters, onSyncGlobalFilters]);

  const handleResetFilters = useCallback(() => {
    const empty: MoistureReportFilterCriteria = { dateBy: 'mr', sortBy: 'date_desc' };
    setDraftFilters(empty);
    setAppliedFilters(empty);
    setCurrentPage(1);
    const clearedGlobal: ReportFilterCriteria = {};
    lastGlobalSigRef.current = JSON.stringify(mapGlobalToMoisture(clearedGlobal));
    onSyncGlobalFilters(clearedGlobal);
  }, [onSyncGlobalFilters]);

  const handleFilterKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleApplyFilters();
    }
  };

  const revokePreviewUrl = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokePreviewUrl();
    };
  }, [revokePreviewUrl]);

  const handleOpenPreview = useCallback(async () => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    try {
      revokePreviewUrl();
      const url = await createMoistureReportPdfBlobUrl(filteredMrs, {
        filters: appliedFilters,
        totals
      });
      previewUrlRef.current = url;
      setPreviewUrl(url);
    } catch (err) {
      console.error('Error creating Moisture Report A4 preview:', err);
      setPreviewUrl(null);
    } finally {
      setPreviewLoading(false);
    }
  }, [filteredMrs, appliedFilters, totals, revokePreviewUrl]);

  const handleDownloadPdf = useCallback(async () => {
    setDownloadingPdf(true);
    try {
      await downloadMoistureReportPDF(filteredMrs, {
        filters: appliedFilters,
        totals
      });
    } catch (err) {
      console.error('Error downloading Moisture Report PDF:', err);
    } finally {
      setDownloadingPdf(false);
    }
  }, [filteredMrs, appliedFilters, totals]);

  const handleExportExcel = useCallback(async () => {
    setExportingExcel(true);
    try {
      await exportMoistureReportToExcel(filteredMrs, {
        filters: appliedFilters,
        totals
      });
    } catch (err) {
      console.error('Error exporting Moisture Report Excel:', err);
    } finally {
      setExportingExcel(false);
    }
  }, [filteredMrs, appliedFilters, totals]);

  const handleClosePreview = useCallback(() => {
    setPreviewOpen(false);
    setPreviewUrl(null);
    revokePreviewUrl();
  }, [revokePreviewUrl]);

  const handlePrintIframe = useCallback(() => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (win) {
        win.focus();
        win.print();
        return;
      }
    } catch {
      // fallback below
    }
    window.print();
  }, []);

  useEffect(() => {
    onRegisterCustomExport({
      onExcel: () => {
        void handleExportExcel();
      },
      onPDF: () => {
        void handleOpenPreview();
      },
      onPrint: () => {
        void handleOpenPreview();
      }
    });
    return () => onRegisterCustomExport(null);
  }, [onRegisterCustomExport, handleExportExcel, handleOpenPreview]);

  const openMrDrillDown = (mr: MoistureReportMrGroup) => {
    if (!mr.mrNoRaw) return;
    onOpenDrillDown({
      type: 'mr_lifecycle',
      title: `MR ${mr.mrNoRaw} — LIFECYCLE DETAILS`,
      mrNo: mr.mrNoRaw,
      poNo: mr.poNo !== '—' ? mr.poNo : undefined,
      reportingPeriod:
        appliedFilters.dateFrom && appliedFilters.dateTo
          ? `${formatDisplayDate(appliedFilters.dateFrom)} to ${formatDisplayDate(appliedFilters.dateTo)}`
          : 'All Dates'
    });
  };

  const startItem = filteredMrs.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(filteredMrs.length, safePage * pageSize);

  const dateFilterLabel = appliedFilters.dateBy === 'arrival' ? 'Arrival Date' : 'MR Date';

  return (
    <div className="space-y-3">
      {/* Collapsible Moisture Report Filter Panel */}
      {showFilters && (
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-[#D94B5A]" />
              <span className="text-xs font-bold uppercase tracking-wider text-[#102A43]">
                Moisture Report Filters
              </span>
              <span className="text-[11px] text-[#64748B]">
                (Mill Inspection data · Choose MR Date or Arrival Date)
              </span>
              {activeFilterCount > 0 && (
                <span className="px-2 py-0.5 rounded bg-[#FDE7E6] text-[#D94B5A] text-[10px] font-bold">
                  {activeFilterCount} Active
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowMoreFilters(s => !s)}
                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9] inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{showMoreFilters ? 'Less Filters' : 'More Filters'}</span>
                {showMoreFilters ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleApplyFilters}
                className="px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#D94B5A] text-white hover:bg-[#C13A49] shadow-xs cursor-pointer"
              >
                Apply Filters
              </button>
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Filters</span>
              </button>
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RefreshCcw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Primary Filter Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                Search
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={draftFilters.searchQuery || ''}
                  onChange={e => setDraftFilters(p => ({ ...p, searchQuery: e.target.value }))}
                  onKeyDown={handleFilterKeyDown}
                  placeholder="MR, Arrival, Supplier, Area, Grade..."
                  className="w-full pl-8 pr-7 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
                />
                {draftFilters.searchQuery && (
                  <button
                    type="button"
                    onClick={() => setDraftFilters(p => ({ ...p, searchQuery: undefined }))}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#D94B5A] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                Financial Year
              </label>
              <select
                value={draftFilters.financialYear || ''}
                onChange={e => setDraftFilters(p => ({ ...p, financialYear: e.target.value || undefined }))}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
              >
                <option value="">All Financial Years</option>
                {filterOptions.financialYears.map(fy => (
                  <option key={fy} value={fy}>
                    FY {fy}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                Date By
              </label>
              <select
                value={draftFilters.dateBy || 'mr'}
                onChange={e =>
                  setDraftFilters(p => ({
                    ...p,
                    dateBy: e.target.value === 'arrival' ? 'arrival' : 'mr'
                  }))
                }
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
              >
                <option value="mr">MR Date</option>
                <option value="arrival">Arrival Date</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                From Date
              </label>
              <input
                type="date"
                value={draftFilters.dateFrom || ''}
                onChange={e => setDraftFilters(p => ({ ...p, dateFrom: e.target.value || undefined }))}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                To Date
              </label>
              <input
                type="date"
                value={draftFilters.dateTo || ''}
                onChange={e => setDraftFilters(p => ({ ...p, dateTo: e.target.value || undefined }))}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                Supplier
              </label>
              <select
                value={draftFilters.supplier || ''}
                onChange={e => setDraftFilters(p => ({ ...p, supplier: e.target.value || undefined }))}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
              >
                <option value="">All Suppliers</option>
                {filterOptions.suppliers.map(s => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Expanded Filter Row */}
          {showMoreFilters && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-2.5 border-t border-[#E5E7EB] items-end">
              <div>
                <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                  MR No.
                </label>
                <input
                  type="text"
                  value={draftFilters.mrNo || ''}
                  onChange={e => setDraftFilters(p => ({ ...p, mrNo: e.target.value || undefined }))}
                  onKeyDown={handleFilterKeyDown}
                  placeholder="e.g. MR01888"
                  className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                  Arrival No.
                </label>
                <input
                  type="text"
                  value={draftFilters.arrivalNo || ''}
                  onChange={e => setDraftFilters(p => ({ ...p, arrivalNo: e.target.value || undefined }))}
                  onKeyDown={handleFilterKeyDown}
                  placeholder="e.g. AR01888"
                  className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                  Master Broker
                </label>
                <select
                  value={draftFilters.broker || ''}
                  onChange={e => setDraftFilters(p => ({ ...p, broker: e.target.value || undefined }))}
                  className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
                >
                  <option value="">All Master Brokers</option>
                  {filterOptions.brokers.map(b => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                  Area
                </label>
                <select
                  value={draftFilters.area || ''}
                  onChange={e => setDraftFilters(p => ({ ...p, area: e.target.value || undefined }))}
                  className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
                >
                  <option value="">All Areas</option>
                  {filterOptions.areas.map(a => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                  Stock Grade
                </label>
                <select
                  value={draftFilters.grade || ''}
                  onChange={e => setDraftFilters(p => ({ ...p, grade: e.target.value || undefined }))}
                  className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
                >
                  <option value="">All Grades</option>
                  {filterOptions.grades.map(gr => (
                    <option key={gr} value={gr}>
                      {gr}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                  Sort Order
                </label>
                <select
                  value={draftFilters.sortBy || 'date_desc'}
                  onChange={e =>
                    setDraftFilters(p => ({
                      ...p,
                      sortBy: e.target.value as MoistureReportFilterCriteria['sortBy']
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
                >
                  <option value="date_desc">MR Date ↓, MR ↑</option>
                  <option value="date_asc">MR Date ↑, MR ↑</option>
                  <option value="mr_asc">MR No. ↑</option>
                  <option value="mr_desc">MR No. ↓</option>
                  <option value="lorry_desc">AVG Moisture Lorry ↓</option>
                  <option value="insp_desc">AVG Moisture Insp ↓</option>
                  <option value="wt_desc">Final Wt. ↓</option>
                </select>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Dynamic Summary KPI Cards (Full Filtered Dataset) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="bg-white border border-[#E5E7EB] rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            <span>Total MRs</span>
            <FileText className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-xl font-extrabold text-[#102A43] mt-1 tabular-nums">
            {formatCount(totals.totalMrs)}
          </div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            <span>Inspection Lines</span>
            <Layers className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-xl font-extrabold text-[#102A43] mt-1 tabular-nums">
            {formatCount(totals.totalLines)}
          </div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            <span>Total Gross Wt.</span>
            <Scale className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-xl font-extrabold text-[#102A43] mt-1 tabular-nums">
            {formatQuantityMT(totals.totalGrossWtMt)} <span className="text-xs font-bold text-[#64748B]">MT</span>
          </div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            <span>Total Final Wt.</span>
            <Scale className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-xl font-extrabold text-[#102A43] mt-1 tabular-nums">
            {formatQuantityMT(totals.totalFinalWtMt)} <span className="text-xs font-bold text-[#64748B]">MT</span>
          </div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            <span>Avg Moisture Lorry</span>
            <Droplets className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-xl font-extrabold text-[#102A43] mt-1 tabular-nums">
            {totals.avgLorryMoisture !== null ? `${totals.avgLorryMoisture.toFixed(2)}%` : '—'}
          </div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            <span>Avg Moisture Insp.</span>
            <Droplets className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-xl font-extrabold text-[#102A43] mt-1 tabular-nums">
            {totals.avgInspMoisture !== null ? `${totals.avgInspMoisture.toFixed(2)}%` : '—'}
          </div>
        </div>
      </div>

      {/* Main MR-Wise Grouped Moisture Report Card */}
      <div className="bg-white border border-[#E5E7EB] rounded-xl shadow-xs overflow-hidden">
        {/* Table Toolbar */}
        <div className="px-4 py-3 border-b border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#FFFDFC]">
          <div>
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#102A43]">
              BALLY JUTE COMPANY LTD. — RAW JUTE INSPECTION MOISTURE REPORT
            </div>
            <div className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
              Showing {formatCount(startItem)}–{formatCount(endItem)} of {formatCount(filteredMrs.length)} MR Groups
              {appliedFilters.dateFrom || appliedFilters.dateTo
                ? ` · ${dateFilterLabel}: ${appliedFilters.dateFrom ? formatDisplayDate(appliedFilters.dateFrom) : 'Start'} to ${appliedFilters.dateTo ? formatDisplayDate(appliedFilters.dateTo) : 'Latest'}`
                : ' · All Dates'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={pageSize}
              onChange={e => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              aria-label="MR groups per page"
              className="px-2.5 py-1.5 text-xs font-semibold border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
            >
              <option value={25}>25 MRs / page</option>
              <option value={50}>50 MRs / page</option>
              <option value={100}>100 MRs / page</option>
            </select>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exportingExcel || filteredMrs.length === 0}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#CBD5E1] bg-white text-[#102A43] hover:bg-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>{exportingExcel ? 'Exporting...' : 'Excel'}</span>
            </button>

            <button
              type="button"
              onClick={handleOpenPreview}
              disabled={filteredMrs.length === 0}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#D94B5A] text-white hover:bg-[#C13A49] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>A4 Print / PDF Preview</span>
            </button>
          </div>
        </div>

        {/* 2-Row Grouped Table strictly matching Mill Inspection Moisture Layout */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#EDEDED] text-[#111827]">
                <th className="pt-2.5 pb-1 px-3 text-left font-bold whitespace-nowrap w-[135px]">
                  MR No
                </th>
                <th className="pt-2.5 pb-1 px-3 text-left font-bold whitespace-nowrap w-[110px]">
                  MR Date
                </th>
                <th className="pt-2.5 pb-1 px-3 text-left font-bold whitespace-nowrap w-[135px]">
                  Arrival No
                </th>
                <th className="pt-2.5 pb-1 px-3 text-left font-bold whitespace-nowrap w-[115px]">
                  Arrival Date
                </th>
                <th rowSpan={2} className="py-2.5 px-3 text-left font-bold min-w-[230px] align-top border-b border-[#CBD5E1]">
                  Supplier Name
                </th>
                <th
                  colSpan={2}
                  className="pt-2.5 pb-1 px-3 text-center font-bold whitespace-nowrap border-b border-[#CBD5E1]"
                >
                  Avg. Moisture %
                </th>
              </tr>
              <tr className="bg-[#EDEDED] border-b border-[#CBD5E1] text-[#475569]">
                <th className="pt-0.5 pb-2 px-3 text-left font-semibold whitespace-nowrap">
                  Area
                </th>
                <th className="pt-0.5 pb-2 px-3 text-left font-semibold whitespace-nowrap">
                  Grade
                </th>
                <th className="pt-0.5 pb-2 px-3 text-right font-semibold whitespace-nowrap">
                  Gross Wt.
                </th>
                <th className="pt-0.5 pb-2 px-3 text-right font-semibold whitespace-nowrap">
                  Final Wt.
                </th>
                <th
                  className="pt-0.5 pb-2 px-3 text-right font-semibold whitespace-nowrap w-[115px]"
                  title="Lorry Moisture Read (%) Avg"
                >
                  AVG Moisture Lorry
                </th>
                <th
                  className="pt-0.5 pb-2 px-3 text-right font-semibold whitespace-nowrap w-[115px]"
                  title="Insp. Moisture Read (%) Avg"
                >
                  AVG Moisture Insp
                </th>
              </tr>
            </thead>

            {paginatedMrs.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center text-sm text-[#64748B]">
                    No Mill Inspection moisture records match the applied filters.
                  </td>
                </tr>
              </tbody>
            ) : (
              paginatedMrs.map((mr, groupIdx) => {
                const bgClass = groupIdx % 2 === 1 ? 'bg-[#FFFDFC]' : 'bg-white';
                return (
                  <tbody
                    key={mr.mrKey}
                    className={`${bgClass} border-b-2 border-[#CBD5E1]`}
                  >
                    {/* Row 1: MR No | MR Date | Arrival No | Arrival Date | Supplier Name | blank | blank */}
                    <tr className="hover:bg-[#FFF5F5] transition-colors">
                      <td className="pt-2.5 pb-1 px-3 align-top font-bold text-[#102A43] tabular-nums whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openMrDrillDown(mr)}
                          className="text-[#D94B5A] hover:underline font-bold cursor-pointer"
                          title={`Inspect MR ${mr.mrNoRaw}`}
                        >
                          {mr.mrNoDisplay}
                        </button>
                      </td>
                      <td className="pt-2.5 pb-1 px-3 align-top font-medium text-[#111827] tabular-nums whitespace-nowrap">
                        {mr.mrDateDisplay}
                      </td>
                      <td className="pt-2.5 pb-1 px-3 align-top font-semibold text-[#102A43] tabular-nums whitespace-nowrap">
                        {mr.arrivalNoDisplay}
                      </td>
                      <td className="pt-2.5 pb-1 px-3 align-top font-medium text-[#111827] tabular-nums whitespace-nowrap">
                        {mr.arrivalDateDisplay}
                      </td>
                      <td className="pt-2.5 pb-1 px-3 align-top font-semibold text-[#111827] break-words">
                        {mr.supplierName}
                      </td>
                      <td className="pt-2.5 pb-1 px-3" />
                      <td className="pt-2.5 pb-1 px-3" />
                    </tr>

                    {/* Row 2..N: Area | Grade | Gross Wt. | Final Wt. | blank | AVG Moisture Lorry | AVG Moisture Insp */}
                    {mr.details.map((d, dIdx) => (
                      <tr
                        key={`${mr.mrKey}_${d.srlNo}_${dIdx}`}
                        className="hover:bg-[#FFF5F5] transition-colors"
                      >
                        <td className="py-1 px-3 align-top text-[#334155] font-medium whitespace-nowrap">
                          {d.area}
                        </td>
                        <td className="py-1 px-3 align-top font-bold text-[#111827] whitespace-nowrap">
                          {d.grade}
                        </td>
                        <td className="py-1 px-3 align-top text-right text-[#111827] tabular-nums whitespace-nowrap">
                          {formatQuantityMT(d.grossWtMt)}
                        </td>
                        <td className="py-1 px-3 align-top text-right text-[#111827] font-semibold tabular-nums whitespace-nowrap">
                          {formatQuantityMT(d.finalWtMt)}
                        </td>
                        <td className="py-1 px-3" />
                        <td className="py-1 px-3 align-top text-right text-[#111827] tabular-nums whitespace-nowrap">
                          {d.lorryAvgMoisture !== null && d.lorryAvgMoisture > 0
                            ? d.lorryAvgMoisture.toFixed(2)
                            : '—'}
                        </td>
                        <td className="py-1 px-3 align-top text-right font-semibold text-[#102A43] tabular-nums whitespace-nowrap">
                          {d.inspAvgMoisture !== null && d.inspAvgMoisture > 0
                            ? d.inspAvgMoisture.toFixed(2)
                            : '—'}
                        </td>
                      </tr>
                    ))}

                    {/* MR Subtotal Row: Total: aligned right under Gross Wt, sum under Final Wt */}
                    <tr className="bg-[#FAFAFA]">
                      <td colSpan={2} className="py-1.5 px-3" />
                      <td className="py-1.5 px-3 text-right font-bold text-[#111827] whitespace-nowrap">
                        Total:
                      </td>
                      <td className="py-1.5 px-3 text-right font-extrabold text-[#102A43] border-t border-b border-[#CBD5E1] tabular-nums whitespace-nowrap">
                        {formatQuantityMT(mr.totalFinalWtMt)}
                      </td>
                      <td colSpan={3} className="py-1.5 px-3" />
                    </tr>
                  </tbody>
                );
              })
            )}

            {/* Grand Total Footer across FULL Filtered Dataset */}
            {filteredMrs.length > 0 && (
              <tfoot>
                <tr className="bg-[#FDE7E6] border-t-2 border-[#D94B5A] text-[#102A43]">
                  <td colSpan={2} className="py-2.5 px-3 font-extrabold text-xs uppercase tracking-wide whitespace-nowrap">
                    GRAND TOTAL ({formatCount(totals.totalMrs)} MRs · {formatCount(totals.totalLines)} Lines)
                  </td>
                  <td className="py-2.5 px-3 text-right font-extrabold text-xs tabular-nums whitespace-nowrap">
                    {formatQuantityMT(totals.totalGrossWtMt)} MT
                  </td>
                  <td className="py-2.5 px-3 text-right font-extrabold text-xs tabular-nums whitespace-nowrap">
                    {formatQuantityMT(totals.totalFinalWtMt)} MT
                  </td>
                  <td className="py-2.5 px-3" />
                  <td className="py-2.5 px-3 text-right font-extrabold text-xs tabular-nums whitespace-nowrap">
                    {totals.avgLorryMoisture !== null ? `${totals.avgLorryMoisture.toFixed(2)}%` : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-extrabold text-xs tabular-nums whitespace-nowrap">
                    {totals.avgInspMoisture !== null ? `${totals.avgInspMoisture.toFixed(2)}%` : '—'}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* MR-Group Pagination Footer (Never splits an MR across pages) */}
        {filteredMrs.length > 0 && (
          <div className="px-4 py-3 bg-[#FFFDFC] border-t border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="text-[#475569] font-medium tabular-nums">
              Page <span className="font-bold text-[#102A43]">{safePage}</span> of{' '}
              <span className="font-bold text-[#102A43]">{totalPages}</span> &nbsp;·&nbsp; Displaying MR Groups{' '}
              <span className="font-bold text-[#102A43]">{formatCount(startItem)}</span>–
              <span className="font-bold text-[#102A43]">{formatCount(endItem)}</span> of{' '}
              <span className="font-bold text-[#102A43]">{formatCount(filteredMrs.length)}</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrentPage(1)}
                disabled={safePage <= 1}
                className="px-2.5 py-1 rounded border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
              >
                First
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="px-2.5 py-1 rounded border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC] inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="px-2.5 py-1 rounded border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC] inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage(totalPages)}
                disabled={safePage >= totalPages}
                className="px-2.5 py-1 rounded border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
              >
                Last
              </button>
            </div>
          </div>
        )}
      </div>

      {/* In-App A4 Portrait Print / PDF Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-xl border border-[#CBD5E1] shadow-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 bg-gradient-to-r from-[#E85A5A] to-[#D94B5A] text-white flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wide">
                  Raw Jute Inspection Moisture Report — A4 Portrait Print & PDF Preview
                </h2>
                <p className="text-[11px] text-[#FDE7E6] tabular-nums">
                  Full Filtered Dataset: {formatCount(totals.totalMrs)} MR Groups ·{' '}
                  {formatQuantityMT(totals.totalFinalWtMt)} MT
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={downloadingPdf || previewLoading}
                  className="px-3 py-1.5 text-xs font-bold rounded-lg bg-white text-[#D94B5A] hover:bg-[#FFF2CC] hover:text-[#111111] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{downloadingPdf ? 'Generating...' : 'Download PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintIframe}
                  disabled={!previewUrl || previewLoading}
                  className="px-3 py-1.5 text-xs font-bold rounded-lg bg-white/20 border border-white/40 text-white hover:bg-white/30 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={handleClosePreview}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                  aria-label="Close Preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-[#F1F5F9] overflow-hidden flex items-center justify-center">
              {previewLoading ? (
                <div className="text-center space-y-2">
                  <RefreshCcw className="w-7 h-7 animate-spin text-[#D94B5A] mx-auto" />
                  <div className="text-xs font-semibold text-[#334155]">
                    Building A4 Portrait Report Preview...
                  </div>
                </div>
              ) : previewUrl ? (
                <iframe
                  ref={iframeRef}
                  src={previewUrl}
                  title="Raw Jute Inspection Moisture Report A4 Portrait Preview"
                  className="w-full h-full border-0 bg-white"
                />
              ) : (
                <div className="text-xs text-[#64748B]">
                  Unable to render PDF preview. Use Download PDF instead.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
