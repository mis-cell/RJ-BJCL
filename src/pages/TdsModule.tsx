import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import {
  Search,
  RefreshCcw,
  Printer,
  CheckCircle2,
  FileText,
  BookOpen,
  Receipt,
  Download,
  Undo2,
  ChevronRight,
  X,
} from "lucide-react";
import Papa from "papaparse";
import LegacyLayout from "../components/LegacyLayout";
import { useLiveAutoRefresh } from "../hooks/useLiveAutoRefresh";
import { formatIndianCurrency, sanitizeCsvData } from "../lib/utils";
import { formatDateDdMmYyyyHyphen } from "../components/settlement/settlementPrintHelpers";
import {
  DEFAULT_TDS_FY,
  TDS_THRESHOLD_AMOUNT,
  SupplierTdsLedger,
  TdsDeductRecord,
  TdsSummaryResult,
  getFinancialYearBounds,
  isRecentInternalTdsSync,
  syncTdsForAllSettledMrs,
  revertTdsPaymentStatus,
} from "../services/tdsService";
import MarkTdsPaymentModal from "../components/tds/MarkTdsPaymentModal";
import TdsVoucherPrintModal from "../components/tds/TdsVoucherPrintModal";
import TdsSupplierLedgerPrintModal from "../components/tds/TdsSupplierLedgerPrintModal";

interface TdsModuleProps {
  onClose?: () => void;
}

const BASE_FY_VALUES = ["2026-2027", "2025-2026", "2027-2028"];

export default function TdsModule({ onClose }: TdsModuleProps) {
  const [selectedFy, setSelectedFy] = useState<string>(DEFAULT_TDS_FY);
  const [activeTab, setActiveTab] = useState<"ledger" | "vouchers">("ledger");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAllSuppliers, setShowAllSuppliers] = useState(true);
  const [voucherStatusFilter, setVoucherStatusFilter] = useState<"ALL" | "PENDING" | "PAID">("ALL");

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [summary, setSummary] = useState<TdsSummaryResult | null>(null);
  const [selectedSupplierKey, setSelectedSupplierKey] = useState<string>("");

  const [payModalEntry, setPayModalEntry] = useState<TdsDeductRecord | null>(null);
  const [printVoucherEntry, setPrintVoucherEntry] = useState<TdsDeductRecord | null>(null);
  const [ledgerPrintState, setLedgerPrintState] = useState<{
    isOpen: boolean;
    mode: "supplier" | "consolidated";
    ledger: SupplierTdsLedger | null;
  }>({ isOpen: false, mode: "supplier", ledger: null });

  const bounds = useMemo(() => getFinancialYearBounds(selectedFy), [selectedFy]);

  const fyOptions = useMemo(() => {
    const fySet = new Set<string>(BASE_FY_VALUES);
    for (const avail of summary?.availableFinancialYears || []) {
      if (avail.fy) fySet.add(avail.fy);
    }
    return Array.from(fySet)
      .sort((a, b) => b.localeCompare(a))
      .map((fyVal) => {
        const b = getFinancialYearBounds(fyVal);
        const match = summary?.availableFinancialYears?.find((x) => x.fy === fyVal);
        const countSuffix = match ? ` • ${match.mrCount} MRs` : "";
        return {
          value: fyVal,
          label: `FY ${b.fy} (${b.displayLabel})${countSuffix}`,
        };
      });
  }, [summary?.availableFinancialYears]);

  const loadedFyRef = useRef<string>("");

  const loadAndSyncTds = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setSyncing(true);
      try {
        const res = await syncTdsForAllSettledMrs({ financialYear: selectedFy });
        loadedFyRef.current = selectedFy;
        setSummary(res);
      } catch (err) {
        console.error("Failed to load TDS register:", err);
      } finally {
        setLoading(false);
        setSyncing(false);
      }
    },
    [selectedFy]
  );

  useLiveAutoRefresh(
    async () => {
      // Skip self-triggered echoes while syncTdsForAllSettledMrs just wrote to tds_deduct for this FY
      if (loadedFyRef.current === selectedFy && isRecentInternalTdsSync()) {
        return;
      }
      await loadAndSyncTds(true);
    },
    [selectedFy],
    {
      tables: ["tds_deduct", "mr_settlement_master", "supply_master"],
      debounceMs: 500,
    }
  );

  // Auto-select the first supplier when list loads or selection becomes stale
  useEffect(() => {
    if (!summary) return;
    const pool = showAllSuppliers ? summary.supplierLedgers : summary.eligibleSupplierLedgers;
    if (pool.length === 0) {
      if (!showAllSuppliers && summary.supplierLedgers.length > 0) {
        // Keep selection empty or let user toggle showAllSuppliers
      }
      setSelectedSupplierKey("");
      return;
    }
    const stillExists = pool.some((l) => l.supplierKey === selectedSupplierKey);
    if (!stillExists) {
      setSelectedSupplierKey(pool[0].supplierKey);
    }
  }, [summary, showAllSuppliers, selectedSupplierKey]);

  const filteredSupplierLedgers = useMemo(() => {
    if (!summary) return [];
    const base = showAllSuppliers ? summary.supplierLedgers : summary.eligibleSupplierLedgers;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (l) =>
        l.supplierName.toLowerCase().includes(q) ||
        l.supplierPan.toLowerCase().includes(q) ||
        l.supplierCode.toLowerCase().includes(q) ||
        l.entries.some(
          (e) =>
            e.mr_no.toLowerCase().includes(q) ||
            e.po_no.toLowerCase().includes(q) ||
            (e.tds_voucher_no || "").toLowerCase().includes(q)
        )
    );
  }, [summary, showAllSuppliers, searchQuery]);

  const activeLedger = useMemo(() => {
    if (!summary) return null;
    return (
      filteredSupplierLedgers.find((l) => l.supplierKey === selectedSupplierKey) ||
      filteredSupplierLedgers[0] ||
      null
    );
  }, [summary, filteredSupplierLedgers, selectedSupplierKey]);

  const filteredVoucherEntries = useMemo(() => {
    if (!summary) return [];
    let list = summary.allEligibleMrs;
    if (voucherStatusFilter !== "ALL") {
      list = list.filter((e) => e.payment_status === voucherStatusFilter);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (e) =>
          e.mr_no.toLowerCase().includes(q) ||
          e.po_no.toLowerCase().includes(q) ||
          e.supplier_name.toLowerCase().includes(q) ||
          (e.supplier_pan || "").toLowerCase().includes(q) ||
          (e.tds_voucher_no || "").toLowerCase().includes(q) ||
          (e.payment_voucher_no || "").toLowerCase().includes(q)
      );
    }
    return list;
  }, [summary, voucherStatusFilter, searchQuery]);

  const handleRevertPaid = async (entry: TdsDeductRecord) => {
    if (
      !window.confirm(
        `Mark TDS payment for MR #${entry.mr_no} (${entry.supplier_name}) back to PENDING?`
      )
    ) {
      return;
    }
    await revertTdsPaymentStatus(entry);
    await loadAndSyncTds(true);
  };

  const handleExportCsv = () => {
    if (!summary || summary.allEligibleMrs.length === 0) return;
    const rows = summary.allEligibleMrs.map((e, idx) => ({
      "Sl No": idx + 1,
      "Financial Year": e.financial_year,
      "Settlement Date": formatDateDdMmYyyyHyphen(e.settlement_date),
      "Supplier Name": e.supplier_name,
      "Supplier PAN": e.supplier_pan || "",
      "MR No": e.mr_no,
      "PO No": e.po_no,
      "Party Bill No": e.bill_no || "",
      "Total MR Amount (INR)": e.mr_amount,
      "Supplier FY Total (INR)": e.cumulative_fy_amount,
      "TDS Rate (%)": e.tds_rate,
      "TDS Deducted (INR)": e.tds_amount,
      "TDS Voucher No": e.tds_voucher_no,
      "Payment Status": e.payment_status,
      "Payment Voucher No": e.payment_voucher_no || "",
      "Payment Date": e.payment_date ? formatDateDdMmYyyyHyphen(e.payment_date) : "",
      "Payment Mode": e.payment_mode || "",
      "Challan / UTR Ref": e.payment_reference || "",
    }));
    const csv = Papa.unparse(sanitizeCsvData(rows));
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `TDS_Register_${selectedFy}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <LegacyLayout
      title="TDS"
      subtitle={`Supplier TDS Accounting Ledger & Payment Vouchers (Sec. 194Q • 0.1% > ₹50 Lakh) • ${bounds.displayLabel}`}
      activeNavTab="tds_module"
      onClose={onClose}
    >
      <div className="p-3 sm:p-4 space-y-3 bg-[#f6f7f9] min-h-full text-slate-900">
        {/* Top Action & Filter Toolbar */}
        <div className="bg-white border border-slate-300 p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div>
              <label htmlFor="tds-fy-select" className="sr-only">
                Financial Year
              </label>
              <select
                id="tds-fy-select"
                value={selectedFy}
                onChange={(e) => setSelectedFy(e.target.value)}
                className="h-8 px-2.5 border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-rose-600 cursor-pointer"
              >
                {fyOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative min-w-[240px] sm:min-w-[290px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Supplier, PAN, MR No, PO No, Voucher..."
                className="w-full h-8 pl-8 pr-7 border border-slate-300 text-xs focus:outline-none focus:border-rose-600"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => loadAndSyncTds(false)}
              disabled={syncing}
              className="h-8 px-3 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCcw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing..." : "Sync Settled MRs"}
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!summary || summary.allEligibleMrs.length === 0}
              className="h-8 px-3 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>

            <button
              type="button"
              onClick={() =>
                setLedgerPrintState({ isOpen: true, mode: "consolidated", ledger: null })
              }
              disabled={!summary || summary.allEligibleMrs.length === 0}
              className="h-8 px-3.5 bg-[#2a3088] hover:bg-indigo-900 text-white text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Print FY TDS Register
            </button>
          </div>
        </div>

        {/* KPI Accounting Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-300 px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Suppliers &gt; ₹50 Lakh
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-xl font-black text-slate-900 font-mono tabular-nums">
                {summary?.totals.eligibleSuppliersCount ?? 0}
              </span>
              <span className="text-[11px] font-semibold text-slate-500">
                of {summary?.totals.allSuppliersCount ?? 0} FY suppliers ({summary?.totals.eligibleMrCount ?? 0} MRs)
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-300 px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Eligible FY MR Turnover
            </div>
            <div className="mt-1 text-xl font-black text-slate-900 font-mono tabular-nums">
              {formatIndianCurrency(summary?.totals.totalEligibleMrAmount || 0, true, 2)}
            </div>
          </div>

          <div className="bg-white border border-slate-300 px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-red-700">
              Total 0.1% TDS Deducted
            </div>
            <div className="mt-1 text-xl font-black text-red-700 font-mono tabular-nums">
              {formatIndianCurrency(summary?.totals.totalTdsDeducted || 0, true, 2)}
            </div>
          </div>

          <div className="bg-white border border-slate-300 px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Paid vs Pending Balance
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2 font-mono tabular-nums">
              <span className="text-base font-black text-emerald-700">
                {formatIndianCurrency(summary?.totals.totalTdsPaid || 0, true, 2)}
              </span>
              <span className="text-xs font-bold text-amber-700">
                Due: {formatIndianCurrency(summary?.totals.totalTdsPending || 0, true, 2)}
              </span>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="bg-white border border-slate-300 flex items-center justify-between flex-wrap gap-2 px-3 py-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab("ledger")}
              className={`px-3.5 py-1.5 text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer border ${
                activeTab === "ledger"
                  ? "bg-rose-700 text-white border-rose-800"
                  : "bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100"
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Supplier Ledger ({filteredSupplierLedgers.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("vouchers")}
              className={`px-3.5 py-1.5 text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer border ${
                activeTab === "vouchers"
                  ? "bg-rose-700 text-white border-rose-800"
                  : "bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100"
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              MR Deductions & Payment Vouchers ({summary?.allEligibleMrs.length ?? 0})
            </button>
          </div>

          {activeTab === "ledger" ? (
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showAllSuppliers}
                onChange={(e) => setShowAllSuppliers(e.target.checked)}
                className="accent-rose-700"
              />
              Include suppliers below ₹50 Lakh threshold
            </label>
          ) : (
            <div className="flex items-center gap-1">
              {(["ALL", "PENDING", "PAID"] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setVoucherStatusFilter(status)}
                  className={`px-2.5 py-1 text-[11px] font-bold uppercase border cursor-pointer ${
                    voucherStatusFilter === status
                      ? "bg-slate-800 text-white border-slate-900"
                      : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Main View Content */}
        {loading && !summary ? (
          <div className="bg-white border border-slate-300 p-12 text-center text-xs font-bold uppercase tracking-wider text-slate-500">
            Calculating Supplier-Wise TDS Ledgers for {bounds.fy}...
          </div>
        ) : activeTab === "ledger" ? (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
            {/* Left Panel: Supplier List */}
            <div className="xl:col-span-4 bg-white border border-slate-300 overflow-hidden">
              <div className="bg-slate-100 border-b border-slate-300 px-3 py-2 flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                  Suppliers ({filteredSupplierLedgers.length})
                </span>
                <span className="text-[10px] font-bold text-slate-500 uppercase">
                  Limit: {formatIndianCurrency(TDS_THRESHOLD_AMOUNT, true, 0)}
                </span>
              </div>

              {filteredSupplierLedgers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-600 space-y-2.5">
                  <p className="font-bold text-slate-800">
                    {showAllSuppliers
                      ? `No settled M.R. records found in FY ${bounds.fy} (${bounds.displayLabel}).`
                      : `No suppliers have crossed ₹50,00,000 in FY ${bounds.fy} yet.`}
                  </p>
                  {summary && summary.supplierLedgers.length > 0 && !showAllSuppliers ? (
                    <button
                      type="button"
                      onClick={() => setShowAllSuppliers(true)}
                      className="text-rose-700 underline font-bold cursor-pointer"
                    >
                      Show all {summary.supplierLedgers.length} settled suppliers in FY {bounds.fy}
                    </button>
                  ) : null}
                  {summary &&
                    summary.supplierLedgers.length === 0 &&
                    summary.availableFinancialYears.length > 0 && (
                      <div className="pt-2 border-t border-slate-200 space-y-2">
                        <p className="text-[11px] text-slate-500 font-semibold">
                          Settled M.R. data found in other Financial Years:
                        </p>
                        <div className="flex flex-wrap justify-center gap-1.5">
                          {summary.availableFinancialYears.map((avail) => (
                            <button
                              key={avail.fy}
                              type="button"
                              onClick={() => setSelectedFy(avail.fy)}
                              className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-800 text-[11px] font-bold cursor-pointer"
                            >
                              Switch to FY {avail.fy} ({avail.mrCount} MRs • {avail.supplierCount} Suppliers)
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                </div>
              ) : (
                <div className="divide-y divide-slate-200 max-h-[620px] overflow-y-auto">
                  {filteredSupplierLedgers.map((sup) => {
                    const isSelected = activeLedger?.supplierKey === sup.supplierKey;
                    const pct = Math.min(100, Math.round((sup.totalMrAmount / TDS_THRESHOLD_AMOUNT) * 100));
                    return (
                      <div
                        key={sup.supplierKey}
                        onClick={() => setSelectedSupplierKey(sup.supplierKey)}
                        className={`px-3 py-2.5 cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-rose-50 border-l-2 border-l-rose-700"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-black text-slate-900 uppercase truncate">
                              {sup.supplierName}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                              {sup.supplierPan ? `PAN: ${sup.supplierPan} • ` : ""}
                              {sup.totalMrCount} MRs
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        </div>

                        <div className="mt-2 flex items-baseline justify-between text-[11px] font-mono tabular-nums">
                          <span className="font-bold text-slate-800">
                            {formatIndianCurrency(sup.totalMrAmount, true, 2)}
                          </span>
                          {sup.isEligible ? (
                            <span className="font-black text-red-700">
                              TDS: {formatIndianCurrency(sup.totalTdsAmount, true, 2)}
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold text-slate-500">
                              {pct}% of 50L
                            </span>
                          )}
                        </div>

                        {sup.isEligible && (
                          <div className="mt-1 flex items-center justify-between text-[10px] font-mono">
                            <span className="text-emerald-700 font-bold">
                              Paid: {formatIndianCurrency(sup.totalTdsPaid, true, 2)}
                            </span>
                            <span className="text-amber-700 font-bold">
                              Due: {formatIndianCurrency(sup.totalTdsPending, true, 2)}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Panel: Selected Supplier MR-Wise Accounting Ledger */}
            <div className="xl:col-span-8 bg-white border border-slate-300 overflow-hidden">
              {!activeLedger ? (
                <div className="p-10 text-center text-xs text-slate-500 font-semibold">
                  Select a supplier on the left to view their MR-wise TDS Accounting Ledger.
                </div>
              ) : (
                <>
                  {/* Supplier Ledger Header */}
                  <div className="bg-slate-100 border-b border-slate-300 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-sm font-black uppercase text-slate-950">
                          {activeLedger.supplierName}
                        </h2>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-black uppercase border ${
                            activeLedger.isEligible
                              ? "bg-red-50 text-red-700 border-red-300"
                              : "bg-slate-200 text-slate-700 border-slate-300"
                          }`}
                        >
                          {activeLedger.isEligible
                            ? "0.1% TDS Applicable (>₹50L)"
                            : "Below ₹50L Limit"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 font-mono mt-0.5">
                        PAN: <strong>{activeLedger.supplierPan || "N/A"}</strong> • Code:{" "}
                        <strong>{activeLedger.supplierCode || "-"}</strong> • FY:{" "}
                        <strong>{activeLedger.financialYear}</strong>
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setLedgerPrintState({
                          isOpen: true,
                          mode: "supplier",
                          ledger: activeLedger,
                        })
                      }
                      className="h-8 px-3 bg-[#2a3088] hover:bg-indigo-900 text-white text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print Supplier Ledger
                    </button>
                  </div>

                  {/* Ledger Metrics Bar */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 border-b border-slate-300 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/70 text-xs">
                    <div className="px-3 py-2">
                      <span className="block text-[10px] font-bold uppercase text-slate-500">
                        FY Total MR Amt ({activeLedger.totalMrCount} MRs)
                      </span>
                      <span className="font-mono font-black text-slate-900 tabular-nums">
                        {formatIndianCurrency(activeLedger.totalMrAmount, true, 2)}
                      </span>
                    </div>
                    <div className="px-3 py-2">
                      <span className="block text-[10px] font-bold uppercase text-red-700">
                        Total TDS @ 0.1%
                      </span>
                      <span className="font-mono font-black text-red-700 tabular-nums">
                        {formatIndianCurrency(activeLedger.totalTdsAmount, true, 2)}
                      </span>
                    </div>
                    <div className="px-3 py-2">
                      <span className="block text-[10px] font-bold uppercase text-emerald-700">
                        TDS Paid ({activeLedger.paidMrCount})
                      </span>
                      <span className="font-mono font-black text-emerald-700 tabular-nums">
                        {formatIndianCurrency(activeLedger.totalTdsPaid, true, 2)}
                      </span>
                    </div>
                    <div className="px-3 py-2">
                      <span className="block text-[10px] font-bold uppercase text-amber-700">
                        Balance Pending ({activeLedger.pendingMrCount})
                      </span>
                      <span className="font-mono font-black text-amber-700 tabular-nums">
                        {formatIndianCurrency(activeLedger.totalTdsPending, true, 2)}
                      </span>
                    </div>
                  </div>

                  {/* MR-Wise Ledger Table */}
                  <div className="overflow-x-auto">
                    <table className="clean-print-table w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-800 text-white uppercase text-[10px]">
                          <th className="px-2.5 py-2 text-center border-r border-slate-700">Sl.</th>
                          <th className="px-2.5 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                            Sett. Date
                          </th>
                          <th className="px-2.5 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                            M.R. Number
                          </th>
                          <th className="px-2.5 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                            P.O. Number
                          </th>
                          <th className="px-2.5 py-2 text-right border-r border-slate-700 whitespace-nowrap">
                            Total MR Amt
                          </th>
                          <th className="px-2.5 py-2 text-right border-r border-slate-700 whitespace-nowrap">
                            Running FY Total
                          </th>
                          <th className="px-2.5 py-2 text-right border-r border-slate-700 whitespace-nowrap">
                            TDS 0.1%
                          </th>
                          <th className="px-2.5 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                            Voucher / Status
                          </th>
                          <th className="px-2.5 py-2 text-center whitespace-nowrap">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {activeLedger.entries.map((entry, idx) => {
                          const isPaid = entry.payment_status === "PAID";
                          return (
                            <tr key={entry.mr_no} className="hover:bg-slate-50">
                              <td className="px-2.5 py-2 text-center font-mono text-slate-500 border-r border-slate-100">
                                {idx + 1}
                              </td>
                              <td className="px-2.5 py-2 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                                {formatDateDdMmYyyyHyphen(entry.settlement_date) || "-"}
                              </td>
                              <td className="px-2.5 py-2 border-r border-slate-100 whitespace-nowrap">
                                <div className="font-mono font-black text-rose-700">
                                  {entry.mr_no}
                                </div>
                                {entry.bill_no ? (
                                  <div className="text-[10px] text-slate-500 font-mono">
                                    Bill: {entry.bill_no}
                                  </div>
                                ) : null}
                              </td>
                              <td className="px-2.5 py-2 font-mono font-bold text-slate-800 border-r border-slate-100 whitespace-nowrap">
                                {entry.po_no || "-"}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900 border-r border-slate-100 tabular-nums whitespace-nowrap">
                                {formatIndianCurrency(entry.mr_amount, true, 2)}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono text-slate-600 border-r border-slate-100 tabular-nums whitespace-nowrap">
                                {formatIndianCurrency(entry.running_fy_amount || 0, true, 2)}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono font-black text-red-700 border-r border-slate-100 tabular-nums whitespace-nowrap">
                                {entry.is_eligible
                                  ? formatIndianCurrency(entry.tds_amount, true, 2)
                                  : "₹0.00"}
                              </td>
                              <td className="px-2.5 py-2 border-r border-slate-100 whitespace-nowrap">
                                {entry.is_eligible ? (
                                  <div>
                                    <div className="font-mono text-[10px] font-bold text-slate-700">
                                      {entry.tds_voucher_no}
                                    </div>
                                    {isPaid ? (
                                      <div className="text-[10px] font-black text-emerald-700 uppercase">
                                        PAID • {entry.payment_voucher_no || ""}
                                      </div>
                                    ) : (
                                      <div className="text-[10px] font-black text-amber-700 uppercase">
                                        PENDING PAYMENT
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-[10px] text-slate-400">Below Limit</span>
                                )}
                              </td>
                              <td className="px-2.5 py-2 text-center whitespace-nowrap">
                                {entry.is_eligible ? (
                                  <div className="inline-flex items-center gap-1">
                                    {!isPaid ? (
                                      <button
                                        type="button"
                                        onClick={() => setPayModalEntry(entry)}
                                        className="px-2 py-1 bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                        title="Mark TDS Payment Done"
                                      >
                                        <CheckCircle2 className="w-3 h-3" /> Mark Done
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handleRevertPaid(entry)}
                                        className="px-2 py-1 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                        title="Revert back to Pending"
                                      >
                                        <Undo2 className="w-3 h-3" /> Paid
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setPrintVoucherEntry(entry)}
                                      className="px-2 py-1 bg-[#2a3088] hover:bg-indigo-900 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                      title="Print Individual TDS Payment Voucher"
                                    >
                                      <Printer className="w-3 h-3" /> Voucher
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-[10px] text-slate-400">-</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-100 border-t-2 border-slate-300 font-black text-xs">
                          <td colSpan={4} className="px-2.5 py-2 text-right uppercase">
                            Total ({activeLedger.totalMrCount} MRs)
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                            {formatIndianCurrency(activeLedger.totalMrAmount, true, 2)}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono text-slate-500">-</td>
                          <td className="px-2.5 py-2 text-right font-mono text-red-700 tabular-nums">
                            {formatIndianCurrency(activeLedger.totalTdsAmount, true, 2)}
                          </td>
                          <td colSpan={2} className="px-2.5 py-2 text-right text-[11px] font-mono">
                            Due: {formatIndianCurrency(activeLedger.totalTdsPending, true, 2)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        ) : (
          /* MR Deductions & Individual Payment Vouchers Tab */
          <div className="bg-white border border-slate-300 overflow-hidden">
            <div className="bg-slate-100 border-b border-slate-300 px-3 py-2 flex items-center justify-between">
              <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-rose-700" />
                Individual MR TDS Deductions & Payment Vouchers ({filteredVoucherEntries.length})
              </span>
              <span className="text-[11px] text-slate-600 font-mono">
                0.1% Deduction on Suppliers Exceeding ₹50,00,000 in FY {bounds.fy}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="clean-print-table w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-800 text-white uppercase text-[10px]">
                    <th className="px-2.5 py-2 text-center border-r border-slate-700">Sl.</th>
                    <th className="px-2.5 py-2 text-left border-r border-slate-700">TDS Voucher</th>
                    <th className="px-2.5 py-2 text-left border-r border-slate-700">Sett. Date</th>
                    <th className="px-2.5 py-2 text-left border-r border-slate-700">M.R. No.</th>
                    <th className="px-2.5 py-2 text-left border-r border-slate-700">P.O. No.</th>
                    <th className="px-2.5 py-2 text-left border-r border-slate-700">Supplier & PAN</th>
                    <th className="px-2.5 py-2 text-right border-r border-slate-700">Total MR Amt</th>
                    <th className="px-2.5 py-2 text-right border-r border-slate-700">TDS (0.1%)</th>
                    <th className="px-2.5 py-2 text-left border-r border-slate-700">Payment Details</th>
                    <th className="px-2.5 py-2 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredVoucherEntries.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-xs text-slate-500 font-semibold">
                        No TDS-eligible MR records found for the selected filter in FY {bounds.fy}.
                      </td>
                    </tr>
                  ) : (
                    filteredVoucherEntries.map((entry, idx) => {
                      const isPaid = entry.payment_status === "PAID";
                      return (
                        <tr key={entry.mr_no} className="hover:bg-slate-50">
                          <td className="px-2.5 py-2 text-center font-mono text-slate-500 border-r border-slate-100">
                            {idx + 1}
                          </td>
                          <td className="px-2.5 py-2 font-mono font-bold text-slate-800 border-r border-slate-100 whitespace-nowrap">
                            {entry.tds_voucher_no}
                          </td>
                          <td className="px-2.5 py-2 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                            {formatDateDdMmYyyyHyphen(entry.settlement_date) || "-"}
                          </td>
                          <td className="px-2.5 py-2 font-mono font-black text-rose-700 border-r border-slate-100 whitespace-nowrap">
                            {entry.mr_no}
                          </td>
                          <td className="px-2.5 py-2 font-mono font-bold text-slate-800 border-r border-slate-100 whitespace-nowrap">
                            {entry.po_no || "-"}
                          </td>
                          <td className="px-2.5 py-2 border-r border-slate-100">
                            <div className="font-bold uppercase text-slate-900">
                              {entry.supplier_name}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500">
                              PAN: {entry.supplier_pan || "N/A"}
                            </div>
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900 border-r border-slate-100 tabular-nums whitespace-nowrap">
                            {formatIndianCurrency(entry.mr_amount, true, 2)}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono font-black text-red-700 border-r border-slate-100 tabular-nums whitespace-nowrap">
                            {formatIndianCurrency(entry.tds_amount, true, 2)}
                          </td>
                          <td className="px-2.5 py-2 border-r border-slate-100 whitespace-nowrap">
                            {isPaid ? (
                              <div>
                                <span className="text-[10px] font-black text-emerald-700 uppercase">
                                  PAID ({entry.payment_mode || "NEFT"})
                                </span>
                                <div className="text-[10px] font-mono text-slate-600">
                                  {entry.payment_voucher_no} •{" "}
                                  {entry.payment_date
                                    ? formatDateDdMmYyyyHyphen(entry.payment_date)
                                    : ""}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[10px] font-black text-amber-700 uppercase">
                                PENDING
                              </span>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {!isPaid ? (
                                <button
                                  type="button"
                                  onClick={() => setPayModalEntry(entry)}
                                  className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3 h-3" /> Mark Payment Done
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleRevertPaid(entry)}
                                  className="px-2 py-1 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                >
                                  <Undo2 className="w-3 h-3" /> Unmark
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setPrintVoucherEntry(entry)}
                                className="px-2.5 py-1 bg-[#2a3088] hover:bg-indigo-900 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                              >
                                <Printer className="w-3 h-3" /> Print Voucher
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Mark Payment Done Modal */}
      <MarkTdsPaymentModal
        entry={payModalEntry}
        onClose={() => setPayModalEntry(null)}
        onSuccess={async (updated, openPrintAfter) => {
          setPayModalEntry(null);
          await loadAndSyncTds(true);
          if (openPrintAfter) {
            setPrintVoucherEntry(updated);
          }
        }}
      />

      {/* Individual TDS Payment Voucher Print Modal */}
      <TdsVoucherPrintModal
        entry={printVoucherEntry}
        isOpen={Boolean(printVoucherEntry)}
        onClose={() => setPrintVoucherEntry(null)}
      />

      {/* Supplier Ledger / Consolidated FY Register Print Modal */}
      <TdsSupplierLedgerPrintModal
        isOpen={ledgerPrintState.isOpen}
        mode={ledgerPrintState.mode}
        ledger={ledgerPrintState.ledger}
        summary={summary}
        onClose={() =>
          setLedgerPrintState({ isOpen: false, mode: "supplier", ledger: null })
        }
      />
    </LegacyLayout>
  );
}
