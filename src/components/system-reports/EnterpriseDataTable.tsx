import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Columns,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Download,
  FileText,
  Printer,
  RotateCcw,
  Maximize2,
  Minimize2,
  X
} from 'lucide-react';
import {
  FinancialUnit,
  ReportExportColumn,
  ReportExportMetadata,
  formatCellForDisplay,
  computeGrandTotalCellDisplay,
  exportReportToExcel,
  exportReportToPDF,
  printReportTable,
  formatCount
} from '../../services/systemReportEngine';

export interface EnterpriseTableColumn<T = any> extends ReportExportColumn<T> {
  widthClass?: string;
  lockedVisible?: boolean;
  defaultHidden?: boolean;
  sortValue?: (row: T, index: number) => string | number;
  clickable?: boolean;
  onClick?: (row: T) => void;
  renderCell?: (row: T, index: number, unit: FinancialUnit) => React.ReactNode;
}

interface EnterpriseDataTableProps<T = any> {
  title?: string;
  columns: EnterpriseTableColumn<T>[];
  rows: T[];
  financialUnit: FinancialUnit;
  exportFileName?: string;
  exportMeta?: Omit<ReportExportMetadata, 'financialUnit'>;
  /** Optional explicit columns for export (e.g. strictly 6 columns for Broker Ranking) */
  exportColumns?: ReportExportColumn<T>[];
  defaultSortKey?: string;
  defaultSortDir?: 'asc' | 'desc';
  defaultPageSize?: number;
  emptyMessage?: string;
  toolbarExtra?: React.ReactNode;
  hideSearch?: boolean;
  hideColumnSelector?: boolean;
  hideExports?: boolean;
  onRowClick?: (row: T) => void;
  getRowKey?: (row: T, index: number) => string;
  highlightTopRows?: number;
  stickyMaxHeight?: string;
  isRowExpandable?: (row: T) => boolean;
  renderExpandedRow?: (row: T) => React.ReactNode;
  expandedRowKeys?: Set<string>;
  onToggleExpandRow?: (rowKey: string) => void;
  onViewStateChange?: (state: { sortedRows: T[]; visibleColumns: EnterpriseTableColumn<T>[] }) => void;
}

export function EnterpriseDataTable<T = any>({
  title,
  columns,
  rows,
  financialUnit,
  exportFileName = 'report',
  exportMeta,
  exportColumns,
  defaultSortKey,
  defaultSortDir = 'desc',
  defaultPageSize = 50,
  emptyMessage = 'No records found for the selected filters.',
  toolbarExtra,
  hideSearch = false,
  hideColumnSelector = false,
  hideExports = false,
  onRowClick,
  getRowKey,
  highlightTopRows = 0,
  stickyMaxHeight = '560px',
  isRowExpandable,
  renderExpandedRow,
  expandedRowKeys: controlledExpandedKeys,
  onToggleExpandRow,
  onViewStateChange
}: EnterpriseDataTableProps<T>) {
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<string>(defaultSortKey || '');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(defaultSortDir);
  const [pageSize, setPageSize] = useState<number>(defaultPageSize);
  const [page, setPage] = useState<number>(1);
  const [showColMenu, setShowColMenu] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [internalExpandedKeys, setInternalExpandedKeys] = useState<Set<string>>(() => new Set());

  const activeExpandedKeys = controlledExpandedKeys ?? internalExpandedKeys;
  const toggleRowExpanded = (key: string) => {
    if (onToggleExpandRow) {
      onToggleExpandRow(key);
      return;
    }
    setInternalExpandedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const hasExpandColumn = Boolean(renderExpandedRow);

  const [hiddenCols, setHiddenCols] = useState<Set<string>>(() => {
    const s = new Set<string>();
    columns.forEach(c => {
      if (c.defaultHidden) s.add(c.key);
    });
    return s;
  });

  const visibleColumns = useMemo(
    () => columns.filter(c => c.lockedVisible || !hiddenCols.has(c.key)),
    [columns, hiddenCols]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row, idx) =>
      columns.some(col => {
        const val = col.getValue(row, idx);
        return val !== null && val !== undefined && String(val).toLowerCase().includes(q);
      })
    );
  }, [rows, search, columns]);

  const sortedRows = useMemo(() => {
    if (!sortKey) return filteredRows;
    const col = columns.find(c => c.key === sortKey);
    if (!col) return filteredRows;
    return [...filteredRows].sort((a, b) => {
      const va = col.sortValue ? col.sortValue(a, 0) : col.getValue(a, 0);
      const vb = col.sortValue ? col.sortValue(b, 0) : col.getValue(b, 0);
      if (typeof va === 'number' && typeof vb === 'number') {
        return sortDir === 'asc' ? va - vb : vb - va;
      }
      const sa = String(va ?? '');
      const sb = String(vb ?? '');
      const na = Number(sa);
      const nb = Number(sb);
      if (sa !== '' && sb !== '' && Number.isFinite(na) && Number.isFinite(nb)) {
        return sortDir === 'asc' ? na - nb : nb - na;
      }
      return sortDir === 'asc' ? sa.localeCompare(sb) : sb.localeCompare(sa);
    });
  }, [filteredRows, sortKey, sortDir, columns]);

  useEffect(() => {
    if (onViewStateChange) {
      onViewStateChange({ sortedRows, visibleColumns });
    }
  }, [onViewStateChange, sortedRows, visibleColumns]);

  const effectivePageSize = pageSize === 0 ? Math.max(1, sortedRows.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(sortedRows.length / effectivePageSize));
  const safePage = Math.min(page, totalPages);

  const pagedRows = useMemo(() => {
    if (pageSize === 0) return sortedRows;
    const start = (safePage - 1) * effectivePageSize;
    return sortedRows.slice(start, start + effectivePageSize);
  }, [sortedRows, safePage, effectivePageSize, pageSize]);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
    setPage(1);
  };

  const toggleCol = (key: string) => {
    setHiddenCols(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const activeExportCols = exportColumns || visibleColumns;
  const activeMeta: ReportExportMetadata = {
    reportName: title || exportMeta?.reportName || 'Procurement Report',
    ...exportMeta,
    financialUnit
  };

  const hasTotals = visibleColumns.some(c => c.totalMode === 'sum' || c.grandTotalValue !== undefined);

  return (
    <div
      className={
        isFullScreen
          ? 'fixed inset-0 z-50 bg-[#FFFCFB] p-4 flex flex-col overflow-hidden'
          : 'bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl overflow-hidden flex flex-col shadow-xs'
      }
    >
      {/* Top Toolbar */}
      <div className="px-4 py-3 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2 bg-[#FFFFFF]">
        <div className="flex flex-wrap items-center gap-2">
          {title && (
            <h4 className="text-[14px] font-bold text-[#171717] uppercase tracking-tight">{title}</h4>
          )}
          <span className="text-xs text-[#64748B] tabular-nums">
            {formatCount(sortedRows.length)} Records
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {toolbarExtra}

          {!hideSearch && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={e => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search table..."
                className="pl-8 pr-7 py-1.5 text-xs border border-[#E5E7EB] focus:border-[#D94B5A] focus:outline-none rounded-lg bg-[#FFFFFF] text-[#111111] w-48"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setPage(1);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#111111] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs font-medium border border-[#E5E7EB] rounded-lg text-[#404040] hover:text-[#111111] hover:bg-[#FFF2CC] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}

          {!hideColumnSelector && columns.length > 6 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowColMenu(s => !s)}
                className="px-2.5 py-1.5 text-xs font-medium border border-[#E5E7EB] rounded-lg bg-[#FFFFFF] text-[#262626] hover:bg-[#FFF2CC] hover:border-[#F5B942] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Columns className="w-3.5 h-3.5" />
                <span>Columns</span>
              </button>
              {showColMenu && (
                <div className="absolute right-0 mt-1 w-56 bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl shadow-lg p-2 z-40 max-h-72 overflow-y-auto space-y-1">
                  {columns.map(col => (
                    <label
                      key={col.key}
                      className="flex items-center gap-2 px-2 py-1 text-xs text-[#262626] hover:bg-[#FFF2CC] rounded cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        disabled={col.lockedVisible}
                        checked={col.lockedVisible || !hiddenCols.has(col.key)}
                        onChange={() => toggleCol(col.key)}
                        className="accent-[#D94B5A]"
                      />
                      <span className="truncate">{col.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {!hideExports && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => exportReportToExcel(exportFileName, activeMeta, activeExportCols, sortedRows)}
                disabled={sortedRows.length === 0}
                className="px-2.5 py-1.5 text-xs font-semibold border border-[#86EFAC] rounded-lg bg-[#DCFCE7] text-[#166534] hover:bg-[#BBF7D0] disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Export Excel"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={() => exportReportToPDF(exportFileName, activeMeta, activeExportCols, sortedRows)}
                disabled={sortedRows.length === 0}
                className="px-2.5 py-1.5 text-xs font-semibold border border-[#FBCFCB] rounded-lg bg-[#FDE7E6] text-[#D94B5A] hover:bg-[#FBCFCB] disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Export PDF"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() => printReportTable(activeMeta, activeExportCols, sortedRows)}
                disabled={sortedRows.length === 0}
                className="px-2.5 py-1.5 text-xs font-semibold border border-[#E5E7EB] rounded-lg bg-[#FFFFFF] text-[#171717] hover:bg-[#FFF2CC] hover:border-[#F5B942] disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Print A4"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsFullScreen(f => !f)}
            className="p-1.5 border border-[#E5E7EB] rounded-lg bg-[#FFFFFF] text-[#171717] hover:bg-[#FFF2CC] hover:border-[#F5B942] cursor-pointer"
            title={isFullScreen ? 'Exit Full Screen' : 'Full Screen Table'}
          >
            {isFullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Table Area */}
      {sortedRows.length === 0 ? (
        <div className="py-14 text-center text-sm text-[#64748B]">{emptyMessage}</div>
      ) : (
        <div
          className="overflow-auto flex-1"
          style={{ maxHeight: isFullScreen ? 'calc(100vh - 135px)' : stickyMaxHeight }}
        >
          <table className="clean-print-table w-full border-collapse text-xs">
            <thead className="sticky top-0 z-20">
              <tr>
                {hasExpandColumn && (
                  <th className="w-10 px-2 py-2.5 bg-[#FDE7E6] text-[#111111] font-bold border-b-2 border-[#FBCFCB] text-center" aria-label="Expand details" />
                )}
                {visibleColumns.map(col => {
                  const align =
                    col.align ||
                    (['count', 'mt', 'qtl', 'currency', 'rate', 'percent', 'score'].includes(col.type || '')
                      ? 'right'
                      : 'left');
                  const isSorted = sortKey === col.key;
                  return (
                    <th
                      key={col.key}
                      onClick={() => handleSort(col.key)}
                      className={`px-3 py-2.5 bg-[#FDE7E6] text-[#111111] font-bold border-b-2 border-[#FBCFCB] whitespace-nowrap select-none cursor-pointer hover:bg-[#FBCFCB] transition-colors ${
                        align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
                      } ${col.widthClass || ''}`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <span>{col.label}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-[#D94B5A]" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-[#D94B5A]" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-45 text-[#404040]" />
                        )}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-[#E5E7EB]">
              {pagedRows.map((row, pIdx) => {
                const absIdx = (safePage - 1) * effectivePageSize + pIdx;
                const rowKey = getRowKey ? getRowKey(row, absIdx) : `row-${absIdx}`;
                const isTopHighlight = highlightTopRows > 0 && absIdx < highlightTopRows;
                const canExpand = hasExpandColumn && (!isRowExpandable || isRowExpandable(row));
                const isExpanded = canExpand && activeExpandedKeys.has(rowKey);
                return (
                  <React.Fragment key={rowKey}>
                    <tr
                      onClick={() => onRowClick && onRowClick(row)}
                      className={`${
                        isExpanded
                          ? 'bg-[#FFF2CC]/60'
                          : isTopHighlight
                            ? 'bg-[#FFFBEB]'
                            : absIdx % 2 === 1
                              ? 'bg-[#FFFCFB]'
                              : 'bg-[#FFFFFF]'
                      } hover:bg-[#FFF2CC] transition-colors ${onRowClick ? 'cursor-pointer' : ''}`}
                    >
                      {hasExpandColumn && (
                        <td
                          className="px-2 py-2 text-center align-middle"
                          onClick={e => {
                            if (canExpand) {
                              e.stopPropagation();
                              toggleRowExpanded(rowKey);
                            }
                          }}
                        >
                          {canExpand ? (
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-label={isExpanded ? 'Collapse sub-brokers' : 'Expand sub-brokers'}
                              className={`inline-flex items-center justify-center w-6 h-6 rounded border transition-colors cursor-pointer ${
                                isExpanded
                                  ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                                  : 'bg-[#FFFFFF] text-[#404040] border-[#CBD5E1] hover:border-[#D94B5A] hover:text-[#D94B5A]'
                              }`}
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </button>
                          ) : null}
                        </td>
                      )}
                      {visibleColumns.map(col => {
                        const align =
                          col.align ||
                          (['count', 'mt', 'qtl', 'currency', 'rate', 'percent', 'score'].includes(col.type || '')
                            ? 'right'
                            : 'left');
                        const cellContent = col.renderCell
                          ? col.renderCell(row, absIdx, financialUnit)
                          : formatCellForDisplay(col, row, absIdx, financialUnit);

                        const handleCellClick = (e: React.MouseEvent) => {
                          if (col.onClick) {
                            e.stopPropagation();
                            col.onClick(row);
                          }
                        };

                        return (
                          <td
                            key={col.key}
                            onClick={col.onClick ? handleCellClick : undefined}
                            className={`px-3 py-2 text-[#111111] tabular-nums whitespace-nowrap ${
                              align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
                            } ${
                              col.clickable || col.onClick
                                ? 'font-semibold text-[#D94B5A] hover:underline cursor-pointer'
                                : ''
                            }`}
                          >
                            {cellContent}
                          </td>
                        );
                      })}
                    </tr>
                    {isExpanded && renderExpandedRow && (
                      <tr className="bg-[#FFFCFB]">
                        <td colSpan={visibleColumns.length + 1} className="p-0 border-b border-[#FBCFCB]">
                          {renderExpandedRow(row)}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>

            {hasTotals && (
              <tfoot className="sticky bottom-0 z-20">
                <tr className="bg-[#FFE08A] border-t-2 border-[#D69E18] font-bold text-[#111111]">
                  {hasExpandColumn && <td className="px-2 py-2.5 bg-[#FFE08A]" />}
                  {visibleColumns.map((col, idx) => {
                    const align =
                      col.align ||
                      (['count', 'mt', 'qtl', 'currency', 'rate', 'percent', 'score'].includes(col.type || '')
                        ? 'right'
                        : 'left');
                    const text =
                      idx === 0 && (!col.totalMode || col.totalMode === 'none') && col.grandTotalValue === undefined
                        ? `GRAND TOTAL (${formatCount(sortedRows.length)})`
                        : computeGrandTotalCellDisplay(col, sortedRows, financialUnit);
                    return (
                      <td
                        key={`tot-${col.key}`}
                        className={`px-3 py-2.5 tabular-nums whitespace-nowrap bg-[#FFE08A] text-[#111111] ${
                          align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
                        }`}
                      >
                        {text}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {/* Footer Pagination */}
      {sortedRows.length > 0 && (
        <div className="px-4 py-2.5 border-t border-[#E5E7EB] bg-[#FFFCFB] flex flex-wrap items-center justify-between gap-2 text-xs text-[#404040] tabular-nums">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <select
              value={pageSize}
              onChange={e => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 text-xs border border-[#E5E7EB] rounded bg-[#FFFFFF] text-[#111111]"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={0}>All ({sortedRows.length})</option>
            </select>
          </div>

          <div className="flex items-center gap-3">
            <span>
              Page {safePage} of {totalPages}
            </span>
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className="p-1 border border-[#E5E7EB] rounded bg-[#FFFFFF] text-[#171717] hover:bg-[#FFF2CC] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                className="p-1 border border-[#E5E7EB] rounded bg-[#FFFFFF] text-[#171717] hover:bg-[#FFF2CC] disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
