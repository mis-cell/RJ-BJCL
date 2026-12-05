import React from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";

interface TdsPaginationBarProps {
  currentPage: number;
  totalItems: number;
  pageSize: 100 | 200;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: 100 | 200) => void;
  allow200Option?: boolean;
  label?: string;
}

export const TdsPaginationBar: React.FC<TdsPaginationBarProps> = ({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  allow200Option = true,
  label = "records",
}) => {
  if (totalItems <= 0) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startItem = (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, totalItems);

  const getPageNumbers = (): Array<number | "..."> => {
    const pages: Array<number | "..."> = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (safePage > 3) pages.push("...");
      const start = Math.max(2, safePage - 1);
      const end = Math.min(totalPages - 1, safePage + 1);
      for (let i = start; i <= end; i++) {
        if (!pages.includes(i)) pages.push(i);
      }
      if (safePage < totalPages - 2) pages.push("...");
      pages.push(totalPages);
    }
    return pages;
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-t border-slate-300 text-xs font-mono text-slate-700 select-none">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[11px] text-slate-600">
          Showing{" "}
          <strong className="text-slate-900">{startItem.toLocaleString()}</strong>–
          <strong className="text-slate-900">{endItem.toLocaleString()}</strong> of{" "}
          <strong className="text-slate-900">{totalItems.toLocaleString()}</strong> {label}
          <span className="ml-2 text-slate-500">
            (Page {safePage} of {totalPages})
          </span>
        </span>

        {onPageSizeChange && allow200Option ? (
          <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
            <span>Rows/Page:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                const next = Number(e.target.value) === 200 ? 200 : 100;
                onPageSizeChange(next);
                onPageChange(1);
              }}
              className="h-7 px-2 bg-white border border-slate-300 text-xs font-bold text-slate-800 focus:outline-none focus:border-rose-600 cursor-pointer"
            >
              <option value={100}>100</option>
              <option value={200}>200 (Max)</option>
            </select>
          </div>
        ) : (
          <span className="text-[11px] font-bold text-slate-500">
            {pageSize} rows/page
          </span>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onPageChange(1)}
            disabled={safePage === 1}
            className="h-7 px-1.5 border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            title="First Page"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onPageChange(safePage - 1)}
            disabled={safePage === 1}
            className="h-7 px-2 border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 text-[11px] font-bold flex items-center gap-0.5 cursor-pointer"
            title="Previous Page"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Prev
          </button>

          <div className="flex items-center gap-1 px-0.5">
            {getPageNumbers().map((num, idx) =>
              num === "..." ? (
                <span key={`dots-${idx}`} className="px-1 text-slate-400">
                  ...
                </span>
              ) : (
                <button
                  key={num}
                  type="button"
                  onClick={() => onPageChange(num)}
                  className={`min-w-[28px] h-7 px-1.5 border text-xs font-bold cursor-pointer ${
                    num === safePage
                      ? "bg-rose-700 text-white border-rose-800"
                      : "bg-white text-slate-800 border-slate-300 hover:bg-slate-100"
                  }`}
                >
                  {num}
                </button>
              )
            )}
          </div>

          <button
            type="button"
            onClick={() => onPageChange(safePage + 1)}
            disabled={safePage === totalPages}
            className="h-7 px-2 border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 text-[11px] font-bold flex items-center gap-0.5 cursor-pointer"
            title="Next Page"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onPageChange(totalPages)}
            disabled={safePage === totalPages}
            className="h-7 px-1.5 border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            title="Last Page"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

export default TdsPaginationBar;
