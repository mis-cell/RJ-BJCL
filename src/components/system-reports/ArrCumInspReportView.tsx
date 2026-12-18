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
  Percent,
  Printer,
  RefreshCcw,
  RotateCcw,
  Scale,
  Search,
  X
} from 'lucide-react';
import {
  ArrCumInspFilterCriteria,
  ArrCumInspReportRow,
  ReportFilterCriteria,
  SystemReportDataset,
  calculateArrCumInspTotals,
  createArrCumInspReportPdfBlobUrl,
  downloadArrCumInspReportPDF,
  exportArrCumInspReportToExcel,
  extractArrCumInspFilterOptions,
  filterAndSortArrCumInspRows,
  formatCount,
  formatDisplayDate,
  formatQuantityMT
} from '../../services/systemReportEngine';
import { initUserMap } from '../../lib/userResolver';
import { CustomExportHandlers } from './ArrivalReportView';
import { DrillDownNode } from './EnterpriseDrillDownModal';

interface ArrCumInspReportViewProps {
  dataset: SystemReportDataset;
  globalFilters: ReportFilterCriteria;
  showFilters: boolean;
  loading: boolean;
  onSyncGlobalFilters: (next: ReportFilterCriteria) => void;
  onRefresh: () => void;
  onOpenDrillDown: (node: DrillDownNode) => void;
  onRegisterCustomExport: (handlers: CustomExportHandlers | null) => void;
}

const mapGlobalToArrCumInsp = (g: ReportFilterCriteria): ArrCumInspFilterCriteria => ({
  searchQuery: g.searchQuery || undefined,
  financialYear: g.financialYear || undefined,
  dateBy: 'arrival',
  dateFrom: g.dateFrom || undefined,
  dateTo: g.dateTo || undefined,
  mrNo: g.mrNo || undefined,
  supplier: g.supplier || undefined,
  broker: g.broker || undefined,
  area: g.area || undefined,
  grade: g.grade || undefined,
  sortBy: 'date_desc'
});

export const ArrCumInspReportView: React.FC<ArrCumInspReportViewProps> = ({
  dataset,
  globalFilters,
  showFilters,
  loading,
  onSyncGlobalFilters,
  onRefresh,
  onOpenDrillDown,
  onRegisterCustomExport
}) => {
  const allRows = useMemo(() => dataset.arrCumInspRows || [], [dataset.arrCumInspRows]);
  const filterOptions = useMemo(() => extractArrCumInspFilterOptions(allRows), [allRows]);

  const [draftFilters, setDraftFilters] = useState<ArrCumInspFilterCriteria>(() =>
    mapGlobalToArrCumInsp(globalFilters)
  );
  const [appliedFilters, setAppliedFilters] = useState<ArrCumInspFilterCriteria>(() =>
    mapGlobalToArrCumInsp(globalFilters)
  );
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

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

  const lastGlobalSigRef = useRef<string>(JSON.stringify(mapGlobalToArrCumInsp(globalFilters)));
  useEffect(() => {
    const mapped = mapGlobalToArrCumInsp(globalFilters);
    const sig = JSON.stringify(mapped);
    if (sig !== lastGlobalSigRef.current) {
      lastGlobalSigRef.current = sig;
      setDraftFilters(prev => ({
        ...mapped,
        dateBy: prev.dateBy || 'arrival',
        lorryNo: prev.lorryNo,
        sortBy: prev.sortBy || 'date_desc'
      }));
      setAppliedFilters(prev => ({
        ...mapped,
        dateBy: prev.dateBy || 'arrival',
        lorryNo: prev.lorryNo,
        sortBy: prev.sortBy || 'date_desc'
      }));
      setCurrentPage(1);
    }
  }, [globalFilters]);

  const filteredRows = useMemo(
    () => filterAndSortArrCumInspRows(allRows, appliedFilters),
    [allRows, appliedFilters]
  );

  const totals = useMemo(
    () => calculateArrCumInspTotals(filteredRows),
    [filteredRows]
  );

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(filteredRows.length / pageSize)),
    [filteredRows.length, pageSize]
  );

  const safePage = Math.min(currentPage, totalPages);

  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  const activeFilterCount = useMemo(() => {
    return Object.entries(appliedFilters).filter(
      ([k, v]) => k !== 'sortBy' && k !== 'dateBy' && v !== undefined && String(v).trim() !== ''
    ).length;
  }, [appliedFilters]);

  const handleApplyFilters = useCallback(() => {
    const cleaned: ArrCumInspFilterCriteria = {
      searchQuery: draftFilters.searchQuery?.trim() || undefined,
      financialYear: draftFilters.financialYear || undefined,
      dateBy: draftFilters.dateBy || 'arrival',
      dateFrom: draftFilters.dateFrom || undefined,
      dateTo: draftFilters.dateTo || undefined,
      mrNo: draftFilters.mrNo?.trim() || undefined,
      lorryNo: draftFilters.lorryNo?.trim() || undefined,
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
    lastGlobalSigRef.current = JSON.stringify(mapGlobalToArrCumInsp(syncedGlobal));
    onSyncGlobalFilters(syncedGlobal);
  }, [draftFilters, globalFilters, onSyncGlobalFilters]);

  const handleResetFilters = useCallback(() => {
    const empty: ArrCumInspFilterCriteria = { dateBy: 'arrival', sortBy: 'date_desc' };
    setDraftFilters(empty);
    setAppliedFilters(empty);
    setCurrentPage(1);
    const clearedGlobal: ReportFilterCriteria = {};
    lastGlobalSigRef.current = JSON.stringify(mapGlobalToArrCumInsp(clearedGlobal));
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
      const url = await createArrCumInspReportPdfBlobUrl(filteredRows, {
        filters: appliedFilters,
        totals
      });
      previewUrlRef.current = url;
      setPreviewUrl(url);
    } catch (err) {
      console.error('Error creating ARR Cum INSP A4 preview:', err);
      setPreviewUrl(null);
    } finally {
      setPreviewLoading(false);
    }
  }, [filteredRows, appliedFilters, totals, revokePreviewUrl]);

  const handleDownloadPdf = useCallback(async () => {
    setDownloadingPdf(true);
    try {
      await downloadArrCumInspReportPDF(filteredRows, {
        filters: appliedFilters,
        totals
      });
    } catch (err) {
      console.error('Error downloading ARR Cum INSP PDF:', err);
    } finally {
      setDownloadingPdf(false);
    }
  }, [filteredRows, appliedFilters, totals]);

  const handleExportExcel = useCallback(async () => {
    setExportingExcel(true);
    try {
      await exportArrCumInspReportToExcel(filteredRows, {
        filters: appliedFilters,
        totals
      });
    } catch (err) {
      console.error('Error exporting ARR Cum INSP Excel:', err);
    } finally {
      setExportingExcel(false);
    }
  }, [filteredRows, appliedFilters, totals]);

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

  const openMrDrillDown = (row: ArrCumInspReportRow) => {
    if (!row.mrNoRaw) return;
    onOpenDrillDown({
      type: 'mr_lifecycle',
      title: `MR ${row.mrNoRaw} — LIFECYCLE DETAILS`,
      mrNo: row.mrNoRaw,
      poNo: row.poNo !== '—' ? row.poNo : undefined,
      reportingPeriod:
        appliedFilters.dateFrom && appliedFilters.dateTo
          ? `${formatDisplayDate(appliedFilters.dateFrom)} to ${formatDisplayDate(appliedFilters.dateTo)}`
          : 'All Dates'
    });
  };

  const startItem = filteredRows.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(filteredRows.length, safePage * pageSize);

  const dateFilterLabel = appliedFilters.dateBy === 'mr' ? 'MR Date' : 'Arrival Date';

  return (
    <div className="space-y-3">
      {/* Collapsible ARR Cum INSP Filter Panel */}
      {showFilters && (
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-[#D94B5A]" />
              <span className="text-xs font-bold uppercase tracking-wider text-[#102A43]">
                ARR Cum INSP Filters
              </span>
              <span className="text-[11px] text-[#64748B]">
                (Mill Inspection data · Filter by Arrival Date or MR Date)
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
                  placeholder="MR, Lorry, Seller, Area, Marks, Grade..."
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
                value={draftFilters.dateBy || 'arrival'}
                onChange={e =>
                  setDraftFilters(p => ({
                    ...p,
                    dateBy: e.target.value === 'mr' ? 'mr' : 'arrival'
                  }))
                }
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
              >
                <option value="arrival">Arrival Date</option>
                <option value="mr">MR Date</option>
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
                Seller Name
              </label>
              <select
                value={draftFilters.supplier || ''}
                onChange={e => setDraftFilters(p => ({ ...p, supplier: e.target.value || undefined }))}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
              >
                <option value="">All Sellers</option>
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
                  placeholder="e.g. MR01472"
                  className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#404040] mb-1">
                  Lorry No.
                </label>
                <input
                  type="text"
                  value={draftFilters.lorryNo || ''}
                  onChange={e => setDraftFilters(p => ({ ...p, lorryNo: e.target.value || undefined }))}
                  onKeyDown={handleFilterKeyDown}
                  placeholder="e.g. WB65F-2267"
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
                      sortBy: e.target.value as ArrCumInspFilterCriteria['sortBy']
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
                >
                  <option value="date_desc">Arrival Date ↓, MR ↑</option>
                  <option value="date_asc">Arrival Date ↑, MR ↑</option>
                  <option value="mr_asc">MR No. ↑</option>
                  <option value="mr_desc">MR No. ↓</option>
                  <option value="insp_desc">Insp Reading ↓</option>
                  <option value="spike_desc">Spike Reading ↓</option>
                  <option value="wt_desc">WT Tons. ↓</option>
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
            <span>Total WT Tons.</span>
            <Scale className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-xl font-extrabold text-[#102A43] mt-1 tabular-nums">
            {formatQuantityMT(totals.totalFinalWtMt)} <span className="text-xs font-bold text-[#64748B]">MT</span>
          </div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            <span>Avg Insp Reading</span>
            <Droplets className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-xl font-extrabold text-[#102A43] mt-1 tabular-nums">
            {totals.avgInspReading !== null ? `${totals.avgInspReading.toFixed(2)}%` : '—'}
          </div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            <span>Avg Spike Reading</span>
            <Droplets className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-xl font-extrabold text-[#102A43] mt-1 tabular-nums">
            {totals.avgSpikeReading !== null ? `${totals.avgSpikeReading.toFixed(2)}%` : '—'}
          </div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            <span>Avg Claim %</span>
            <Percent className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-xl font-extrabold text-[#102A43] mt-1 tabular-nums">
            {totals.avgClaimMoisture !== null ? `${totals.avgClaimMoisture.toFixed(2)}%` : '—'}
          </div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            <span>Total Habi Jabi</span>
            <Scale className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-xl font-extrabold text-[#102A43] mt-1 tabular-nums">
            {totals.totalHabiJabiQtl.toFixed(2)} <span className="text-xs font-bold text-[#64748B]">QTL</span>
          </div>
        </div>
      </div>

      {/* Main ARR Cum INSP Table Card */}
      <div className="bg-white border border-[#E5E7EB] rounded-xl shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#FFFDFC]">
          <div>
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#102A43]">
              BALLY JUTE COMPANY LTD. — ARR Cum INSP REPORT (MILL INSPECTION)
            </div>
            <div className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
              Showing {formatCount(startItem)}–{formatCount(endItem)} of {formatCount(filteredRows.length)} MRs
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
              aria-label="Rows per page"
              className="px-2.5 py-1.5 text-xs font-semibold border border-[#CBD5E1] rounded-lg bg-white text-[#111111]"
            >
              <option value={25}>25 MRs / page</option>
              <option value={50}>50 MRs / page</option>
              <option value={100}>100 MRs / page</option>
            </select>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exportingExcel || filteredRows.length === 0}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#CBD5E1] bg-white text-[#102A43] hover:bg-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>{exportingExcel ? 'Exporting...' : 'Excel'}</span>
            </button>

            <button
              type="button"
              onClick={handleOpenPreview}
              disabled={filteredRows.length === 0}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#D94B5A] text-white hover:bg-[#C13A49] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>A4 Print / PDF Preview</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#EDEDED] border-b border-[#CBD5E1] text-[#111827]">
                <th className="py-2.5 px-2.5 text-left font-bold whitespace-nowrap">DATE</th>
                <th className="py-2.5 px-2.5 text-left font-bold whitespace-nowrap">MR NO.</th>
                <th className="py-2.5 px-2.5 text-left font-bold whitespace-nowrap">LORRY NO.</th>
                <th className="py-2.5 px-2.5 text-left font-bold whitespace-nowrap">AREA</th>
                <th className="py-2.5 px-2.5 text-left font-bold whitespace-nowrap">Agency</th>
                <th className="py-2.5 px-2.5 text-left font-bold whitespace-nowrap">MARKS</th>
                <th className="py-2.5 px-2.5 text-right font-bold whitespace-nowrap">Quantity</th>
                <th className="py-2.5 px-2.5 text-left font-bold whitespace-nowrap">Unit</th>
                <th className="py-2.5 px-2.5 text-left font-bold whitespace-nowrap">GRADE</th>
                <th className="py-2.5 px-2.5 text-left font-bold min-w-[175px]">SELLER NAME</th>
                <th className="py-2.5 px-2.5 text-left font-bold min-w-[165px]">REPORT</th>
                <th className="py-2.5 px-2.5 text-right font-bold whitespace-nowrap">SPIKE READING</th>
                <th className="py-2.5 px-2.5 text-right font-bold whitespace-nowrap">INSP READING</th>
                <th className="py-2.5 px-2.5 text-right font-bold whitespace-nowrap">Claim</th>
                <th className="py-2.5 px-2.5 text-right font-bold whitespace-nowrap">HABI JABI</th>
                <th className="py-2.5 px-2.5 text-right font-bold whitespace-nowrap">WT Tons.</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[#E5E7EB]">
              {paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={16} className="py-12 px-4 text-center text-sm text-[#64748B]">
                    No Mill Inspection records match the applied filters.
                  </td>
                </tr>
              ) : (
                paginatedRows.map((row, rowIdx) => {
                  const bgClass = rowIdx % 2 === 1 ? 'bg-[#FFFDFC]' : 'bg-white';
                  const qtyText =
                    row.quantity !== null && row.quantity > 0
                      ? Number.isInteger(row.quantity)
                        ? formatCount(row.quantity)
                        : row.quantity.toFixed(2)
                      : '';
                  return (
                    <tr
                      key={row.mrKey}
                      className={`${bgClass} hover:bg-[#FFF5F5] transition-colors`}
                    >
                      <td className="py-2.5 px-2.5 font-medium text-[#334155] tabular-nums whitespace-nowrap">
                        {row.arrivalDateDisplay}
                      </td>
                      <td className="py-2.5 px-2.5 font-bold text-[#102A43] tabular-nums whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openMrDrillDown(row)}
                          className="text-[#D94B5A] hover:underline font-bold cursor-pointer"
                          title={`Inspect MR ${row.mrNoRaw}`}
                        >
                          {row.mrNoDisplay}
                        </button>
                      </td>
                      <td className="py-2.5 px-2.5 font-semibold text-[#102A43] whitespace-nowrap">
                        {row.lorryNo}
                      </td>
                      <td className="py-2.5 px-2.5 text-[#334155] break-words">
                        {row.areaDisplay}
                      </td>
                      <td className="py-2.5 px-2.5 text-[#334155] break-words">
                        {row.agencyDisplay}
                      </td>
                      <td className="py-2.5 px-2.5 text-[#334155] break-words">
                        {row.marksDisplay}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-semibold text-[#102A43] tabular-nums whitespace-nowrap">
                        {qtyText}
                      </td>
                      <td className="py-2.5 px-2.5 text-[#334155] whitespace-nowrap">
                        {row.unitDisplay}
                      </td>
                      <td className="py-2.5 px-2.5 font-semibold text-[#102A43] break-words">
                        {row.gradeDisplay}
                      </td>
                      <td className="py-2.5 px-2.5 font-semibold text-[#111827] break-words">
                        {row.sellerName}
                      </td>
                      <td className="py-2.5 px-2.5 font-medium text-[#102A43] break-words">
                        {row.reportBreakdown}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-semibold text-[#102A43] tabular-nums whitespace-nowrap">
                        {row.inspReading !== null && row.inspReading > 0 ? row.inspReading.toFixed(2) : ''}
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-[#111827] tabular-nums whitespace-nowrap">
                        {row.spikeReading !== null && row.spikeReading > 0 ? row.spikeReading.toFixed(2) : ''}
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-[#111827] tabular-nums whitespace-nowrap">
                        {row.claimMoisture !== null && row.claimMoisture > 0 ? row.claimMoisture.toFixed(2) : ''}
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-[#B91C1C] font-semibold tabular-nums whitespace-nowrap">
                        {row.habiJabiQtl !== null && row.habiJabiQtl > 0 ? row.habiJabiQtl.toFixed(2) : ''}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-extrabold text-[#102A43] tabular-nums whitespace-nowrap">
                        {formatQuantityMT(row.wtTons)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {/* Grand Total Footer across FULL Filtered Dataset */}
            {filteredRows.length > 0 && (
              <tfoot>
                <tr className="bg-[#FDE7E6] border-t-2 border-[#D94B5A] text-[#102A43]">
                  <td colSpan={6} className="py-2.5 px-2.5 font-extrabold text-xs uppercase tracking-wide whitespace-nowrap">
                    GRAND TOTAL ({formatCount(totals.totalMrs)} Unique MRs)
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-extrabold text-xs tabular-nums whitespace-nowrap">
                    {totals.totalQuantity > 0
                      ? Number.isInteger(totals.totalQuantity)
                        ? formatCount(totals.totalQuantity)
                        : totals.totalQuantity.toFixed(2)
                      : '—'}
                  </td>
                  <td colSpan={4} className="py-2.5 px-2.5" />
                  <td className="py-2.5 px-2.5 text-right font-extrabold text-xs tabular-nums whitespace-nowrap">
                    {totals.avgInspReading !== null ? totals.avgInspReading.toFixed(2) : '—'}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-extrabold text-xs tabular-nums whitespace-nowrap">
                    {totals.avgSpikeReading !== null ? totals.avgSpikeReading.toFixed(2) : '—'}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-extrabold text-xs tabular-nums whitespace-nowrap">
                    {totals.avgClaimMoisture !== null ? totals.avgClaimMoisture.toFixed(2) : '—'}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-extrabold text-xs tabular-nums whitespace-nowrap">
                    {totals.totalHabiJabiQtl > 0 ? totals.totalHabiJabiQtl.toFixed(2) : '—'}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-extrabold text-xs tabular-nums whitespace-nowrap">
                    {formatQuantityMT(totals.totalFinalWtMt)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Pagination Footer */}
        {filteredRows.length > 0 && (
          <div className="px-4 py-3 bg-[#FFFDFC] border-t border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="text-[#475569] font-medium tabular-nums">
              Page <span className="font-bold text-[#102A43]">{safePage}</span> of{' '}
              <span className="font-bold text-[#102A43]">{totalPages}</span> &nbsp;·&nbsp; Displaying MRs{' '}
              <span className="font-bold text-[#102A43]">{formatCount(startItem)}</span>–
              <span className="font-bold text-[#102A43]">{formatCount(endItem)}</span> of{' '}
              <span className="font-bold text-[#102A43]">{formatCount(filteredRows.length)}</span>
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

      {/* In-App A4 Landscape Print / PDF Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-xl border border-[#CBD5E1] shadow-2xl w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 bg-gradient-to-r from-[#E85A5A] to-[#D94B5A] text-white flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wide">
                  ARR Cum INSP Report — A4 Landscape Print & PDF Preview
                </h2>
                <p className="text-[11px] text-[#FDE7E6] tabular-nums">
                  Full Filtered Dataset: {formatCount(totals.totalMrs)} MRs ·{' '}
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
                    Building A4 Landscape Report Preview...
                  </div>
                </div>
              ) : previewUrl ? (
                <iframe
                  ref={iframeRef}
                  src={previewUrl}
                  title="ARR Cum INSP Report A4 Landscape Preview"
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
