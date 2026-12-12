import React, { useState, useMemo, useEffect } from "react";
import {
  X,
  Printer,
  Search,
  CheckCircle2,
  BookOpen,
  Edit3,
  FileCheck2,
} from "lucide-react";
import { formatIndianCurrency } from "../../lib/utils";
import { formatDateDdMmYyyyHyphen } from "../settlement/settlementPrintHelpers";
import {
  SupplierTdsLedger,
  TdsDeductRecord,
  TDS_THRESHOLD_AMOUNT,
  formatMonthKeyLabel,
  getEntryArrivalMonthKey,
  getFinancialYearMonths,
} from "../../services/tdsService";
import TdsPaginationBar from "./TdsPaginationBar";

interface TdsSupplierLedgerModalProps {
  ledger: SupplierTdsLedger | null;
  initialMonthKey?: string; // 'ALL' | 'YYYY-MM'
  onClose: () => void;
  onPrintLedger: (
    ledger: SupplierTdsLedger,
    scopeEntries: TdsDeductRecord[],
    monthKey: string
  ) => void;
  onPrintMonthlyConfirmation?: (
    ledger: SupplierTdsLedger,
    scopeEntries: TdsDeductRecord[],
    monthKey: string
  ) => void;
  onMarkPaymentsDone: (entries: TdsDeductRecord[]) => void;
  onCorrectStatus: (entry: TdsDeductRecord) => void;
  onPrintVoucher: (entry: TdsDeductRecord) => void;
}

function formatUpdatedDateTime(iso?: string): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${dd}-${mm}-${yyyy} ${hh}:${min}`;
}

export const TdsSupplierLedgerModal: React.FC<TdsSupplierLedgerModalProps> = ({
  ledger,
  initialMonthKey = "ALL",
  onClose,
  onPrintLedger,
  onPrintMonthlyConfirmation,
  onMarkPaymentsDone,
  onCorrectStatus,
  onPrintVoucher,
}) => {
  const [scopeMonthKey, setScopeMonthKey] = useState<string>(initialMonthKey || "ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING" | "PAID">("ALL");
  const [selectedMrKeys, setSelectedMrKeys] = useState<Set<string>>(new Set());
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<100 | 200>(100);

  // Sync view scope & reset selection when opening a supplier or changing initial month
  useEffect(() => {
    setScopeMonthKey(initialMonthKey || "ALL");
    setSearchQuery("");
    setStatusFilter("ALL");
    setSelectedMrKeys(new Set());
    setCurrentPage(1);
    setPageSize(100);
  }, [ledger?.supplierKey, initialMonthKey]);

  // Close on Escape key
  useEffect(() => {
    if (!ledger) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ledger, onClose]);

  const fyMonths = useMemo(
    () => (ledger ? getFinancialYearMonths(ledger.financialYear) : []),
    [ledger?.financialYear]
  );

  // Entries strictly for current scope (Month vs Full FY) based on Settlement Arrival Date
  const scopeEntries = useMemo(() => {
    if (!ledger) return [];
    if (!scopeMonthKey || scopeMonthKey === "ALL") return ledger.entries;
    return ledger.entries.filter((e) => getEntryArrivalMonthKey(e) === scopeMonthKey);
  }, [ledger, scopeMonthKey]);

  const filteredEntries = useMemo(() => {
    let list = scopeEntries;
    if (ledger?.isEligible && statusFilter !== "ALL") {
      list = list.filter((e) => e.payment_status === statusFilter);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (e) =>
          e.mr_no.toLowerCase().includes(q) ||
          (e.po_no || "").toLowerCase().includes(q) ||
          (e.bill_no || "").toLowerCase().includes(q) ||
          (e.tds_voucher_no || "").toLowerCase().includes(q) ||
          (e.payment_voucher_no || "").toLowerCase().includes(q) ||
          (e.payment_reference || "").toLowerCase().includes(q) ||
          (e.challan_no || "").toLowerCase().includes(q)
      );
    }
    return list;
  }, [scopeEntries, ledger?.isEligible, statusFilter, searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [scopeMonthKey, searchQuery, statusFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const pagedEntries = useMemo(
    () => filteredEntries.slice(startIndex, startIndex + pageSize),
    [filteredEntries, startIndex, pageSize]
  );

  const scopeMetrics = useMemo(() => {
    let mrAmount = 0;
    let tdsDeducted = 0;
    let tdsPaid = 0;
    let tdsPending = 0;
    let paidCount = 0;
    let pendingCount = 0;

    for (const e of scopeEntries) {
      mrAmount += Number(e.mr_amount || 0);
      if (e.is_eligible) {
        const t = Number(e.tds_amount || 0);
        tdsDeducted += t;
        if (e.payment_status === "PAID") {
          tdsPaid += t;
          paidCount += 1;
        } else {
          tdsPending += t;
          pendingCount += 1;
        }
      }
    }
    return {
      mrCount: scopeEntries.length,
      mrAmount: Number(mrAmount.toFixed(2)),
      tdsDeducted: Number(tdsDeducted.toFixed(2)),
      tdsPaid: Number(tdsPaid.toFixed(2)),
      tdsPending: Number(tdsPending.toFixed(2)),
      paidCount,
      pendingCount,
    };
  }, [scopeEntries]);

  const selectedPendingEntries = useMemo(
    () =>
      filteredEntries.filter(
        (e) => e.is_eligible && e.payment_status !== "PAID" && selectedMrKeys.has(e.mr_no)
      ),
    [filteredEntries, selectedMrKeys]
  );

  const selectedPendingTotal = useMemo(
    () =>
      Number(
        selectedPendingEntries
          .reduce((sum, e) => sum + Number(e.tds_amount || 0), 0)
          .toFixed(2)
      ),
    [selectedPendingEntries]
  );

  const scopePendingEntries = useMemo(
    () => scopeEntries.filter((e) => e.is_eligible && e.payment_status !== "PAID"),
    [scopeEntries]
  );

  const pagePendingEntries = useMemo(
    () => pagedEntries.filter((e) => e.is_eligible && e.payment_status !== "PAID"),
    [pagedEntries]
  );

  const allPagePendingChecked =
    pagePendingEntries.length > 0 &&
    pagePendingEntries.every((e) => selectedMrKeys.has(e.mr_no));

  const toggleSelectAllPagePending = () => {
    setSelectedMrKeys((prev) => {
      const next = new Set(prev);
      if (allPagePendingChecked) {
        pagePendingEntries.forEach((e) => next.delete(e.mr_no));
      } else {
        pagePendingEntries.forEach((e) => next.add(e.mr_no));
      }
      return next;
    });
  };

  const toggleSelectMr = (mrNo: string) => {
    setSelectedMrKeys((prev) => {
      const next = new Set(prev);
      if (next.has(mrNo)) next.delete(mrNo);
      else next.add(mrNo);
      return next;
    });
  };

  if (!ledger) return null;

  const isMonthScoped = scopeMonthKey !== "ALL";
  const scopeTitleLabel = isMonthScoped
    ? formatMonthKeyLabel(scopeMonthKey, "long")
    : `Full FY ${ledger.financialYear}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/65 flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border-2 border-slate-800 w-full max-w-[1440px] max-h-[94vh] flex flex-col shadow-2xl overflow-hidden text-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="bg-slate-900 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <BookOpen className="w-4 h-4 text-rose-400 shrink-0" />
              <h2 className="text-sm sm:text-base font-black uppercase tracking-wide truncate">
                {ledger.supplierName}
              </h2>
              <span
                className={`px-2 py-0.5 text-[10px] font-black uppercase border ${
                  ledger.isEligible
                    ? "bg-red-600 text-white border-red-400"
                    : "bg-slate-700 text-slate-200 border-slate-500"
                }`}
              >
                {ledger.isEligible
                  ? "0.1% TDS Applicable (> ₹50 Lakh FY)"
                  : "Excluded — Below ₹50 Lakh Limit"}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 font-mono mt-0.5">
              PAN: <strong className="text-white">{ledger.supplierPan || "N/A"}</strong> · ID:{" "}
              <strong className="text-white">{ledger.supplierId || ledger.supplierCode || "-"}</strong> · FY:{" "}
              <strong className="text-white">{ledger.financialYear}</strong> · View:{" "}
              <strong className="text-cyan-300">{scopeTitleLabel}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ledger.isEligible && onPrintMonthlyConfirmation && (
              <button
                type="button"
                onClick={() => onPrintMonthlyConfirmation(ledger, scopeEntries, scopeMonthKey)}
                className="h-8 px-3 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer border border-emerald-500"
              >
                <FileCheck2 className="w-3.5 h-3.5" />
                Payment Confirmation
              </button>
            )}
            <button
              type="button"
              onClick={() => onPrintLedger(ledger, scopeEntries, scopeMonthKey)}
              className="h-8 px-3 bg-[#2a3088] hover:bg-indigo-800 text-white text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer border border-indigo-400"
            >
              <Printer className="w-3.5 h-3.5" />
              Print {isMonthScoped ? "Monthly" : "Full FY"} Ledger
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 bg-slate-800 hover:bg-rose-700 text-white flex items-center justify-center cursor-pointer border border-slate-600"
              title="Close Popup"
              aria-label="Close Supplier Ledger Popup"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Metrics Summary Strip (Scope vs Cumulative FY) */}
        <div className="grid grid-cols-2 lg:grid-cols-5 border-b border-slate-300 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-slate-50 text-xs shrink-0">
          <div className="px-3.5 py-2">
            <span className="block text-[10px] font-bold uppercase text-slate-500">
              {isMonthScoped ? `${formatMonthKeyLabel(scopeMonthKey)} MR Amt` : "FY MR Turnover"} (
              {scopeMetrics.mrCount} MRs)
            </span>
            <span className="font-mono font-black text-sm text-slate-950 tabular-nums">
              {formatIndianCurrency(scopeMetrics.mrAmount, true, 2)}
            </span>
          </div>

          <div className="px-3.5 py-2">
            <span className="block text-[10px] font-bold uppercase text-slate-500">
              Cumulative FY Turnover ({ledger.totalMrCount} MRs)
            </span>
            <span className="font-mono font-black text-sm text-slate-800 tabular-nums">
              {formatIndianCurrency(ledger.totalMrAmount, true, 2)}
            </span>
          </div>

          {ledger.isEligible ? (
            <>
              <div className="px-3.5 py-2">
                <span className="block text-[10px] font-bold uppercase text-red-700">
                  TDS Deducted ({scopeTitleLabel})
                </span>
                <span className="font-mono font-black text-sm text-red-700 tabular-nums">
                  {formatIndianCurrency(scopeMetrics.tdsDeducted, true, 2)}
                </span>
              </div>
              <div className="px-3.5 py-2">
                <span className="block text-[10px] font-bold uppercase text-emerald-700">
                  Payment Done ({scopeMetrics.paidCount} MRs)
                </span>
                <span className="font-mono font-black text-sm text-emerald-700 tabular-nums">
                  {formatIndianCurrency(scopeMetrics.tdsPaid, true, 2)}
                </span>
              </div>
              <div className="px-3.5 py-2">
                <span className="block text-[10px] font-bold uppercase text-amber-700">
                  Pending TDS ({scopeMetrics.pendingCount} MRs)
                </span>
                <span className="font-mono font-black text-sm text-amber-700 tabular-nums">
                  {formatIndianCurrency(scopeMetrics.tdsPending, true, 2)}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="px-3.5 py-2">
                <span className="block text-[10px] font-bold uppercase text-slate-500">
                  Threshold Limit
                </span>
                <span className="font-mono font-black text-sm text-slate-800 tabular-nums">
                  {formatIndianCurrency(TDS_THRESHOLD_AMOUNT, true, 2)}
                </span>
              </div>
              <div className="px-3.5 py-2">
                <span className="block text-[10px] font-bold uppercase text-amber-700">
                  Remaining To ₹50L
                </span>
                <span className="font-mono font-black text-sm text-amber-700 tabular-nums">
                  {formatIndianCurrency(ledger.remainingToThreshold, true, 2)}
                </span>
              </div>
              <div className="px-3.5 py-2">
                <span className="block text-[10px] font-bold uppercase text-slate-500">
                  TDS Applicable
                </span>
                <span className="font-mono font-black text-sm text-slate-600 tabular-nums">
                  ₹0.00 (Excluded)
                </span>
              </div>
            </>
          )}
        </div>

        {/* Popup Scope Toggle, Search, Status & Bulk Action Toolbar */}
        <div className="px-3.5 py-2 bg-white border-b border-slate-300 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {/* Month vs Full FY View Toggle */}
            <div className="flex items-center border border-slate-300 bg-slate-100 p-0.5">
              {initialMonthKey && initialMonthKey !== "ALL" && (
                <button
                  type="button"
                  onClick={() => setScopeMonthKey(initialMonthKey)}
                  className={`px-2.5 py-1 text-[11px] font-bold uppercase cursor-pointer ${
                    scopeMonthKey === initialMonthKey
                      ? "bg-blue-700 text-white"
                      : "text-slate-700 hover:bg-white"
                  }`}
                >
                  {formatMonthKeyLabel(initialMonthKey)} Only
                </button>
              )}
              <button
                type="button"
                onClick={() => setScopeMonthKey("ALL")}
                className={`px-2.5 py-1 text-[11px] font-bold uppercase cursor-pointer ${
                  scopeMonthKey === "ALL"
                    ? "bg-blue-700 text-white"
                    : "text-slate-700 hover:bg-white"
                }`}
              >
                Full FY ({ledger.totalMrCount})
              </button>
            </div>

            <select
              value={scopeMonthKey}
              onChange={(e) => setScopeMonthKey(e.target.value)}
              className="h-8 px-2 border border-slate-300 bg-white text-xs font-bold text-slate-800 cursor-pointer"
              aria-label="Filter supplier ledger by deduction month"
            >
              <option value="ALL">All Months (Full FY {ledger.financialYear})</option>
              {fyMonths.map((m) => (
                <option key={m.monthKey} value={m.monthKey}>
                  {m.fullLabel}
                </option>
              ))}
            </select>

            <div className="relative min-w-[210px] sm:min-w-[250px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="MR No, PO No, Ref, Challan..."
                className="w-full h-8 pl-8 pr-7 border border-slate-300 text-xs focus:outline-none focus:border-blue-600"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Clear filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </div>

            {ledger.isEligible && (
              <div className="flex items-center gap-1">
                {(["ALL", "PENDING", "PAID"] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`px-2 py-1 text-[10px] font-bold uppercase border cursor-pointer ${
                      statusFilter === status
                        ? "bg-slate-800 text-white border-slate-900"
                        : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {status === "PAID" ? "Payment Done" : status}
                  </button>
                ))}
              </div>
            )}
          </div>

          {ledger.isEligible && (
            <div className="flex flex-wrap items-center gap-2">
              {selectedPendingEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => onMarkPaymentsDone(selectedPendingEntries)}
                  className="h-8 px-3 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Mark {selectedPendingEntries.length} Selected Done (
                  {formatIndianCurrency(selectedPendingTotal, true, 2)})
                </button>
              )}
              {scopePendingEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => onMarkPaymentsDone(scopePendingEntries)}
                  className="h-8 px-3 border border-emerald-700 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Mark All {scopePendingEntries.length} Pending Done
                </button>
              )}
            </div>
          )}
        </div>

        {/* Top Pagination Bar */}
        <TdsPaginationBar
          currentPage={safePage}
          totalItems={filteredEntries.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          label="MR entries"
        />

        {/* Scrollable MR-Wise Table */}
        <div className="flex-1 overflow-auto">
          <table className="clean-print-table w-full border-collapse text-[11px]">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-800 text-white uppercase text-[10px]">
                <th className="px-2 py-2 text-center border-r border-slate-700 w-8">
                  <input
                    type="checkbox"
                    checked={allPagePendingChecked}
                    disabled={pagePendingEntries.length === 0}
                    onChange={toggleSelectAllPagePending}
                    title="Select all Pending MRs on this page"
                    className="cursor-pointer accent-emerald-500"
                  />
                </th>
                <th className="px-2 py-2 text-center border-r border-slate-700">Sl.</th>
                <th className="px-2 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                  Sett. Date
                </th>
                <th className="px-2 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                  TDS Ded. Date
                </th>
                <th className="px-2 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                  MR Number
                </th>
                <th className="px-2 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                  PO Number
                </th>
                <th className="px-2 py-2 text-right border-r border-slate-700 whitespace-nowrap">
                  MR Amount
                </th>
                <th className="px-2 py-2 text-right border-r border-slate-700 whitespace-nowrap">
                  Rate
                </th>
                <th className="px-2 py-2 text-right border-r border-slate-700 whitespace-nowrap">
                  TDS Amt
                </th>
                <th className="px-2 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                  Ded. Month
                </th>
                <th className="px-2 py-2 text-center border-r border-slate-700 whitespace-nowrap">
                  Pay Status
                </th>
                <th className="px-2 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                  Actual Pay Date
                </th>
                <th className="px-2 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                  External Payment Ref
                </th>
                <th className="px-2 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                  Challan No.
                </th>
                <th className="px-2 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                  Remarks
                </th>
                <th className="px-2 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                  Updated By
                </th>
                <th className="px-2 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                  Updated Date/Time
                </th>
                <th className="px-2 py-2 text-center whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {pagedEntries.length === 0 ? (
                <tr>
                  <td colSpan={18} className="p-8 text-center text-xs text-slate-500 font-semibold">
                    No MR entries match the current month/filter criteria.
                  </td>
                </tr>
              ) : (
                pagedEntries.map((entry, idx) => {
                  const isPaid = entry.payment_status === "PAID";
                  const slNo = startIndex + idx + 1;
                  const canSelect = entry.is_eligible && !isPaid;
                  const isChecked = canSelect && selectedMrKeys.has(entry.mr_no);

                  return (
                    <tr
                      key={entry.mr_no}
                      className={isChecked ? "bg-emerald-50/70" : "hover:bg-slate-50"}
                    >
                      <td className="px-2 py-1.5 text-center border-r border-slate-100">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={!canSelect}
                          onChange={() => toggleSelectMr(entry.mr_no)}
                          className="cursor-pointer accent-emerald-600 disabled:opacity-30"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center font-mono text-slate-500 border-r border-slate-100">
                        {slNo}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                        {formatDateDdMmYyyyHyphen(entry.settlement_date) || "-"}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                        {formatDateDdMmYyyyHyphen(entry.tds_deduction_date || entry.arrival_date) || "-"}
                      </td>
                      <td className="px-2 py-1.5 border-r border-slate-100 whitespace-nowrap">
                        <div className="font-mono font-black text-rose-700">{entry.mr_no}</div>
                        <div className="text-[10px] text-slate-500 font-mono">
                          {entry.tds_voucher_no || ""}
                        </div>
                      </td>
                      <td className="px-2 py-1.5 font-mono font-bold text-slate-800 border-r border-slate-100 whitespace-nowrap">
                        {entry.po_no || "-"}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono font-bold text-slate-900 border-r border-slate-100 tabular-nums whitespace-nowrap">
                        {formatIndianCurrency(entry.mr_amount, true, 2)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-600 border-r border-slate-100 tabular-nums whitespace-nowrap">
                        {entry.is_eligible ? `${Number(entry.tds_rate || 0.1).toFixed(1)}%` : "0%"}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono font-black text-red-700 border-r border-slate-100 tabular-nums whitespace-nowrap">
                        {entry.is_eligible
                          ? formatIndianCurrency(entry.tds_amount, true, 2)
                          : "₹0.00"}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                        {entry.deduction_month
                          ? formatMonthKeyLabel(entry.deduction_month, "short")
                          : "-"}
                      </td>
                      <td className="px-2 py-1.5 text-center border-r border-slate-100 whitespace-nowrap">
                        {!entry.is_eligible ? (
                          <span className="text-[10px] font-bold text-slate-500 uppercase">
                            Excluded
                          </span>
                        ) : isPaid ? (
                          <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black uppercase">
                            Payment Done
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 bg-red-100 text-red-800 border border-red-300 text-[10px] font-black uppercase">
                            Pending
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                        {entry.payment_date ? formatDateDdMmYyyyHyphen(entry.payment_date) : "-"}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                        <div>{entry.payment_reference || "-"}</div>
                        {entry.payment_voucher_no ? (
                          <div className="text-[10px] text-slate-500">{entry.payment_voucher_no}</div>
                        ) : null}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                        {entry.challan_no || "-"}
                      </td>
                      <td
                        className="px-2 py-1.5 text-slate-600 border-r border-slate-100 max-w-[180px] truncate"
                        title={entry.payment_remarks || ""}
                      >
                        {entry.payment_remarks || "-"}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                        {entry.updated_by || entry.paid_by || "-"}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-[10px] text-slate-600 border-r border-slate-100 whitespace-nowrap">
                        {formatUpdatedDateTime(entry.paid_at || entry.updated_at)}
                      </td>
                      <td className="px-2 py-1.5 text-center whitespace-nowrap">
                        {entry.is_eligible ? (
                          <div className="inline-flex items-center gap-1">
                            {!isPaid ? (
                              <button
                                type="button"
                                onClick={() => onMarkPaymentsDone([entry])}
                                className="px-2 py-1 bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                title="Confirm External TDS Payment Done"
                              >
                                <CheckCircle2 className="w-3 h-3" /> Done
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onCorrectStatus(entry)}
                                className="px-2 py-1 border border-slate-300 bg-white hover:bg-amber-50 text-slate-700 text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                title="Authorized Status Correction / Audit Trail"
                              >
                                <Edit3 className="w-3 h-3" /> Correct
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onPrintVoucher(entry)}
                              className="px-2 py-1 bg-[#2a3088] hover:bg-indigo-900 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                              title="Print Individual MR Payment Confirmation"
                            >
                              <Printer className="w-3 h-3" /> Print
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400">No TDS</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 border-t-2 border-slate-400 font-black text-xs">
                <td colSpan={6} className="px-2.5 py-2 text-right uppercase">
                  {scopeTitleLabel} Total ({scopeMetrics.mrCount} MRs)
                </td>
                <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                  {formatIndianCurrency(scopeMetrics.mrAmount, true, 2)}
                </td>
                <td className="px-2.5 py-2 text-right font-mono text-slate-500">0.1%</td>
                <td className="px-2.5 py-2 text-right font-mono text-red-700 tabular-nums">
                  {formatIndianCurrency(scopeMetrics.tdsDeducted, true, 2)}
                </td>
                <td colSpan={9} className="px-3 py-2 text-left font-mono text-[11px]">
                  <span className="text-emerald-700 mr-4">
                    Done: {formatIndianCurrency(scopeMetrics.tdsPaid, true, 2)}
                  </span>
                  <span className="text-amber-700 mr-4">
                    Pending: {formatIndianCurrency(scopeMetrics.tdsPending, true, 2)}
                  </span>
                  {isMonthScoped && (
                    <span className="text-slate-600">
                      (Full FY Turnover: {formatIndianCurrency(ledger.totalMrAmount, true, 2)})
                    </span>
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Bottom Pagination Bar */}
        <div className="shrink-0">
          <TdsPaginationBar
            currentPage={safePage}
            totalItems={filteredEntries.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            label="MR entries"
          />
        </div>
      </div>
    </div>
  );
};

export default TdsSupplierLedgerModal;
