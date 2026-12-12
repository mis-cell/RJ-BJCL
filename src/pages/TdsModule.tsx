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
  Eye,
  X,
  ShieldOff,
  SlidersHorizontal,
  Edit3,
  ChevronDown,
  Calendar,
  AlertTriangle,
} from "lucide-react";
import Papa from "papaparse";
import LegacyLayout from "../components/LegacyLayout";
import { useLiveAutoRefresh } from "../hooks/useLiveAutoRefresh";
import { formatIndianCurrency, sanitizeCsvData } from "../lib/utils";
import { formatDateDdMmYyyyHyphen } from "../components/settlement/settlementPrintHelpers";
import {
  DEFAULT_TDS_FY,
  TDS_THRESHOLD_AMOUNT,
  MonthSupplierSummaryRow,
  SupplierTdsLedger,
  TdsDeductRecord,
  TdsFilterCriteria,
  TdsMonthSummary,
  TdsSummaryResult,
  computeMonthSupplierSummaries,
  computeMonthlyTdsSummary,
  filterTdsEntries,
  formatMonthKeyLabel,
  getCurrentDefaultMonthForFy,
  getFinancialYearBounds,
  isRecentInternalTdsSync,
  syncTdsForAllSettledMrs,
} from "../services/tdsService";
import MarkTdsPaymentModal from "../components/tds/MarkTdsPaymentModal";
import CorrectTdsStatusModal from "../components/tds/CorrectTdsStatusModal";
import TdsVoucherPrintModal from "../components/tds/TdsVoucherPrintModal";
import TdsSupplierLedgerPrintModal, {
  TdsPrintReportMode,
} from "../components/tds/TdsSupplierLedgerPrintModal";
import TdsSupplierLedgerModal from "../components/tds/TdsSupplierLedgerModal";
import TdsPaginationBar from "../components/tds/TdsPaginationBar";

interface TdsModuleProps {
  onClose?: () => void;
}

const BASE_FY_VALUES = ["2026-2027", "2025-2026", "2027-2028"];

const MONTH_STATUS_META: Record<
  TdsMonthSummary["paymentStatus"],
  { cardClass: string; badgeClass: string; label: string }
> = {
  PAID: {
    cardClass: "bg-emerald-50/85 border-emerald-300 hover:border-emerald-500",
    badgeClass: "text-emerald-800 bg-emerald-100 border-emerald-300",
    label: "Payment Done",
  },
  PENDING: {
    cardClass: "bg-red-50/85 border-red-300 hover:border-red-500",
    badgeClass: "text-red-800 bg-red-100 border-red-300",
    label: "Payment Pending",
  },
  PARTIAL: {
    cardClass: "bg-amber-50/85 border-amber-300 hover:border-amber-500",
    badgeClass: "text-amber-800 bg-amber-100 border-amber-300",
    label: "Partially Done",
  },
  NONE: {
    cardClass: "bg-slate-50 border-slate-200 hover:border-slate-400",
    badgeClass: "text-slate-600 bg-slate-100 border-slate-300",
    label: "No TDS Deduction",
  },
};

export default function TdsModule({ onClose }: TdsModuleProps) {
  const [selectedFy, setSelectedFy] = useState<string>(DEFAULT_TDS_FY);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() =>
    getCurrentDefaultMonthForFy(DEFAULT_TDS_FY)
  );
  const [activeTab, setActiveTab] = useState<"ledger" | "vouchers" | "excluded">("ledger");
  const [excludedViewMode, setExcludedViewMode] = useState<"mrs" | "suppliers">("mrs");

  // Combined filters state
  const [searchQuery, setSearchQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [filterSupplier, setFilterSupplier] = useState("");
  const [filterPan, setFilterPan] = useState("");
  const [filterMrNo, setFilterMrNo] = useState("");
  const [filterPoNo, setFilterPoNo] = useState("");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<
    "ALL" | "PENDING" | "PARTIAL" | "PAID"
  >("ALL");
  const [dedDateFrom, setDedDateFrom] = useState("");
  const [dedDateTo, setDedDateTo] = useState("");
  const [payDateFrom, setPayDateFrom] = useState("");
  const [payDateTo, setPayDateTo] = useState("");

  // Multi-selection sets
  const [selectedSupplierKeys, setSelectedSupplierKeys] = useState<Set<string>>(new Set());
  const [selectedMrNos, setSelectedMrNos] = useState<Set<string>>(new Set());

  // Reports dropdown state
  const [showReportsMenu, setShowReportsMenu] = useState(false);
  const reportsMenuRef = useRef<HTMLDivElement>(null);

  // Strict 100 or 200 max pagination state per table view
  const [supplierPage, setSupplierPage] = useState(1);
  const [supplierPageSize, setSupplierPageSize] = useState<100 | 200>(100);
  const [voucherPage, setVoucherPage] = useState(1);
  const [voucherPageSize, setVoucherPageSize] = useState<100 | 200>(100);
  const [excludedPage, setExcludedPage] = useState(1);
  const [excludedPageSize, setExcludedPageSize] = useState<100 | 200>(100);

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [summary, setSummary] = useState<TdsSummaryResult | null>(null);

  // Modals state
  const [openLedgerSupplierKey, setOpenLedgerSupplierKey] = useState<string | null>(null);
  const [payModalState, setPayModalState] = useState<{
    entries: TdsDeductRecord[];
    monthLabel?: string;
  } | null>(null);
  const [correctModalEntry, setCorrectModalEntry] = useState<TdsDeductRecord | null>(null);
  const [printVoucherEntry, setPrintVoucherEntry] = useState<TdsDeductRecord | null>(null);
  const [ledgerPrintState, setLedgerPrintState] = useState<{
    isOpen: boolean;
    mode: TdsPrintReportMode;
    ledger?: SupplierTdsLedger | null;
    entries?: TdsDeductRecord[] | null;
    supplierSummaryRows?: MonthSupplierSummaryRow[] | null;
    monthKey?: string;
  }>({ isOpen: false, mode: "consolidated", ledger: null });

  const bounds = useMemo(() => getFinancialYearBounds(selectedFy), [selectedFy]);

  // Auto-select current month when switching FY if current date falls inside it
  const handleFyChange = (nextFy: string) => {
    setSelectedFy(nextFy);
    setSelectedMonthKey(getCurrentDefaultMonthForFy(nextFy));
    setSelectedSupplierKeys(new Set());
    setSelectedMrNos(new Set());
  };

  // Close reports menu on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (reportsMenuRef.current && !reportsMenuRef.current.contains(e.target as Node)) {
        setShowReportsMenu(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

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
        const countSuffix = match ? ` · ${match.mrCount} MRs` : "";
        return {
          value: fyVal,
          label: `FY ${b.fy} (${b.displayLabel})${countSuffix}`,
        };
      });
  }, [summary?.availableFinancialYears]);

  const loadedFyRef = useRef<string>("");

  const loadAndSyncTds = useCallback(
    async (silent = false, forceRefresh = false) => {
      if (!silent) setLoading(true);
      setSyncing(true);
      try {
        const res = await syncTdsForAllSettledMrs({
          financialYear: selectedFy,
          forceRefresh,
          backgroundPersist: true,
          onComputed: (computed) => {
            loadedFyRef.current = selectedFy;
            setSummary(computed);
            setLoading(false);
          },
        });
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
      if (loadedFyRef.current === selectedFy && isRecentInternalTdsSync()) {
        return;
      }
      await loadAndSyncTds(true, false);
    },
    [selectedFy],
    {
      tables: ["tds_deduct", "mr_settlement_master", "supply_master"],
      debounceMs: 500,
    }
  );

  // Reset pagination & selections on filter changes
  useEffect(() => {
    setSupplierPage(1);
    setVoucherPage(1);
    setExcludedPage(1);
    setSelectedSupplierKeys(new Set());
    setSelectedMrNos(new Set());
  }, [
    searchQuery,
    selectedFy,
    selectedMonthKey,
    filterSupplier,
    filterPan,
    filterMrNo,
    filterPoNo,
    paymentStatusFilter,
    dedDateFrom,
    dedDateTo,
    payDateFrom,
    payDateTo,
    excludedViewMode,
  ]);

  const activeFilterCriteria: TdsFilterCriteria = useMemo(
    () => ({
      monthKey: selectedMonthKey,
      supplierName: filterSupplier,
      pan: filterPan,
      mrNo: filterMrNo,
      poNo: filterPoNo,
      paymentStatus: paymentStatusFilter,
      deductionDateFrom: dedDateFrom,
      deductionDateTo: dedDateTo,
      actualPaymentDateFrom: payDateFrom,
      actualPaymentDateTo: payDateTo,
      searchQuery,
    }),
    [
      selectedMonthKey,
      filterSupplier,
      filterPan,
      filterMrNo,
      filterPoNo,
      paymentStatusFilter,
      dedDateFrom,
      dedDateTo,
      payDateFrom,
      payDateTo,
      searchQuery,
    ]
  );

  const hasNonMonthFilters = Boolean(
    searchQuery.trim() ||
      filterSupplier.trim() ||
      filterPan.trim() ||
      filterMrNo.trim() ||
      filterPoNo.trim() ||
      paymentStatusFilter !== "ALL" ||
      dedDateFrom ||
      dedDateTo ||
      payDateFrom ||
      payDateTo
  );

  const clearAllFilters = () => {
    setSearchQuery("");
    setFilterSupplier("");
    setFilterPan("");
    setFilterMrNo("");
    setFilterPoNo("");
    setPaymentStatusFilter("ALL");
    setDedDateFrom("");
    setDedDateTo("");
    setPayDateFrom("");
    setPayDateTo("");
  };

  // 12 Compact Monthly Cards (Apr -> Mar of selected FY)
  const monthlySummaries = useMemo(() => {
    if (!summary) return [];
    return computeMonthlyTdsSummary(summary, {
      supplierName: filterSupplier,
      pan: filterPan,
      mrNo: filterMrNo,
      poNo: filterPoNo,
      deductionDateFrom: dedDateFrom,
      deductionDateTo: dedDateTo,
      actualPaymentDateFrom: payDateFrom,
      actualPaymentDateTo: payDateTo,
      searchQuery,
    });
  }, [
    summary,
    filterSupplier,
    filterPan,
    filterMrNo,
    filterPoNo,
    dedDateFrom,
    dedDateTo,
    payDateFrom,
    payDateTo,
    searchQuery,
  ]);

  // Month-wise Supplier Summary Rows
  const filteredMonthSuppliers = useMemo(() => {
    if (!summary) return [];
    return computeMonthSupplierSummaries(summary, activeFilterCriteria);
  }, [summary, activeFilterCriteria]);

  // MR-wise filtered rows
  const filteredVoucherEntries = useMemo(() => {
    if (!summary) return [];
    // If PARTIAL filter is set on supplier view, MR list shows PENDING & PAID matching supplier keys or simply treats PARTIAL as ALL for individual MRs unless filtered
    const mrCriteria: TdsFilterCriteria = {
      ...activeFilterCriteria,
      paymentStatus:
        paymentStatusFilter === "PARTIAL" ? "ALL" : paymentStatusFilter,
    };
    const base = filterTdsEntries(summary.allEligibleMrs, mrCriteria);
    if (paymentStatusFilter === "PARTIAL") {
      const partialKeys = new Set(filteredMonthSuppliers.map((s) => s.supplierKey));
      return base.filter((e) => partialKeys.has(e.supplier_name.trim().toUpperCase().replace(/\s+/g, " ")));
    }
    return base;
  }, [summary, activeFilterCriteria, paymentStatusFilter, filteredMonthSuppliers]);

  // Below ₹50 Lakh (Excluded MRs & Suppliers — filtered consistently by Settlement Arrival Date month/date range)
  const excludedFilterCriteria = useMemo<TdsFilterCriteria>(
    () => ({
      monthKey: selectedMonthKey,
      supplierName: filterSupplier,
      pan: filterPan,
      mrNo: filterMrNo,
      poNo: filterPoNo,
      deductionDateFrom: dedDateFrom,
      deductionDateTo: dedDateTo,
      searchQuery,
    }),
    [
      selectedMonthKey,
      filterSupplier,
      filterPan,
      filterMrNo,
      filterPoNo,
      dedDateFrom,
      dedDateTo,
      searchQuery,
    ]
  );

  const filteredExcludedMrs = useMemo(() => {
    if (!summary) return [];
    return filterTdsEntries(summary.allExcludedMrs, excludedFilterCriteria, {
      ignoreEntryPaymentStatus: true,
    });
  }, [summary, excludedFilterCriteria]);

  const filteredExcludedSuppliers = useMemo(() => {
    if (!summary) return [];
    const q = searchQuery.trim().toLowerCase();
    const hasEntryScopeFilter = Boolean(
      (selectedMonthKey && selectedMonthKey !== "ALL") ||
        dedDateFrom ||
        dedDateTo ||
        filterMrNo ||
        filterPoNo
    );

    const results: Array<SupplierTdsLedger & { scopedMrCount: number }> = [];
    for (const l of summary.excludedSupplierLedgers) {
      if (filterSupplier && !l.supplierName.toLowerCase().includes(filterSupplier.toLowerCase())) {
        continue;
      }
      if (filterPan && !l.supplierPan.toLowerCase().includes(filterPan.toLowerCase())) {
        continue;
      }
      const matchingEntries = filterTdsEntries(l.entries, excludedFilterCriteria, {
        ignoreEntryPaymentStatus: true,
      });

      if (hasEntryScopeFilter) {
        if (matchingEntries.length === 0) continue;
        results.push({ ...l, scopedMrCount: matchingEntries.length });
        continue;
      }

      if (q) {
        const matchedSupplier =
          l.supplierName.toLowerCase().includes(q) ||
          l.supplierPan.toLowerCase().includes(q) ||
          l.supplierCode.toLowerCase().includes(q) ||
          matchingEntries.length > 0;
        if (!matchedSupplier) continue;
      }

      results.push({
        ...l,
        scopedMrCount: matchingEntries.length > 0 ? matchingEntries.length : l.totalMrCount,
      });
    }
    return results;
  }, [
    summary,
    searchQuery,
    filterSupplier,
    filterPan,
    selectedMonthKey,
    dedDateFrom,
    dedDateTo,
    filterMrNo,
    filterPoNo,
    excludedFilterCriteria,
  ]);

  // Paginated slices (strictly 100 or 200 max rows per page)
  const pagedMonthSuppliers = useMemo(() => {
    const start = (supplierPage - 1) * supplierPageSize;
    return filteredMonthSuppliers.slice(start, start + supplierPageSize);
  }, [filteredMonthSuppliers, supplierPage, supplierPageSize]);

  const pagedVoucherEntries = useMemo(() => {
    const start = (voucherPage - 1) * voucherPageSize;
    return filteredVoucherEntries.slice(start, start + voucherPageSize);
  }, [filteredVoucherEntries, voucherPage, voucherPageSize]);

  const pagedExcludedMrs = useMemo(() => {
    const start = (excludedPage - 1) * excludedPageSize;
    return filteredExcludedMrs.slice(start, start + excludedPageSize);
  }, [filteredExcludedMrs, excludedPage, excludedPageSize]);

  const pagedExcludedSuppliers = useMemo(() => {
    const start = (excludedPage - 1) * excludedPageSize;
    return filteredExcludedSuppliers.slice(start, start + excludedPageSize);
  }, [filteredExcludedSuppliers, excludedPage, excludedPageSize]);

  // Active period totals banner
  const activeScopeTotals = useMemo(() => {
    const tDed = filteredVoucherEntries.reduce((s, e) => s + Number(e.tds_amount || 0), 0);
    const tPaid = filteredVoucherEntries.reduce(
      (s, e) => s + (e.payment_status === "PAID" ? Number(e.tds_amount || 0) : 0),
      0
    );
    const tMr = filteredVoucherEntries.reduce((s, e) => s + Number(e.mr_amount || 0), 0);
    return {
      supplierCount: filteredMonthSuppliers.length,
      mrCount: filteredVoucherEntries.length,
      totalMrAmount: Number(tMr.toFixed(2)),
      totalTdsDeducted: Number(tDed.toFixed(2)),
      totalTdsPaid: Number(tPaid.toFixed(2)),
      totalTdsPending: Number((tDed - tPaid).toFixed(2)),
    };
  }, [filteredMonthSuppliers.length, filteredVoucherEntries]);

  // Multi-supplier selection pending entries
  const selectedSuppliersPendingEntries = useMemo(() => {
    const list: TdsDeductRecord[] = [];
    for (const sup of filteredMonthSuppliers) {
      if (selectedSupplierKeys.has(sup.supplierKey)) {
        for (const e of sup.entries) {
          if (e.payment_status !== "PAID") list.push(e);
        }
      }
    }
    return list;
  }, [filteredMonthSuppliers, selectedSupplierKeys]);

  const selectedSuppliersPendingTotal = useMemo(
    () =>
      Number(
        selectedSuppliersPendingEntries
          .reduce((s, e) => s + Number(e.tds_amount || 0), 0)
          .toFixed(2)
      ),
    [selectedSuppliersPendingEntries]
  );

  // Multi-MR selection pending entries
  const selectedMrsPendingEntries = useMemo(
    () =>
      filteredVoucherEntries.filter(
        (e) => e.payment_status !== "PAID" && selectedMrNos.has(e.mr_no)
      ),
    [filteredVoucherEntries, selectedMrNos]
  );

  const selectedMrsPendingTotal = useMemo(
    () =>
      Number(
        selectedMrsPendingEntries.reduce((s, e) => s + Number(e.tds_amount || 0), 0).toFixed(2)
      ),
    [selectedMrsPendingEntries]
  );

  const pageSuppliersWithPending = useMemo(
    () => pagedMonthSuppliers.filter((s) => s.pendingMrCount > 0),
    [pagedMonthSuppliers]
  );
  const allPageSuppliersChecked =
    pageSuppliersWithPending.length > 0 &&
    pageSuppliersWithPending.every((s) => selectedSupplierKeys.has(s.supplierKey));

  const pagePendingMrs = useMemo(
    () => pagedVoucherEntries.filter((e) => e.payment_status !== "PAID"),
    [pagedVoucherEntries]
  );
  const allPageMrsChecked =
    pagePendingMrs.length > 0 && pagePendingMrs.every((e) => selectedMrNos.has(e.mr_no));

  const openModalLedger = useMemo(() => {
    if (!openLedgerSupplierKey || !summary) return null;
    return (
      summary.supplierLedgers.find((l) => l.supplierKey === openLedgerSupplierKey) || null
    );
  }, [openLedgerSupplierKey, summary]);

  const selectedMonthLabel =
    selectedMonthKey === "ALL"
      ? `All Months (FY ${bounds.fy})`
      : formatMonthKeyLabel(selectedMonthKey, "long");

  const openMarkPaymentModal = (entriesToMark: TdsDeductRecord[]) => {
    const pending = entriesToMark.filter((e) => e.payment_status !== "PAID");
    if (pending.length === 0) return;
    setPayModalState({
      entries: pending,
      monthLabel: selectedMonthLabel,
    });
  };

  const openReportPrint = (reportMode: TdsPrintReportMode) => {
    setShowReportsMenu(false);
    if (!summary) return;
    const isFullFy = reportMode === "consolidated";
    setLedgerPrintState({
      isOpen: true,
      mode: reportMode,
      ledger: null,
      entries: isFullFy ? summary.allEligibleMrs : filteredVoucherEntries,
      supplierSummaryRows: filteredMonthSuppliers,
      monthKey: isFullFy ? "ALL" : selectedMonthKey,
    });
  };

  const handleExportCsv = () => {
    if (!summary) return;
    if (activeTab === "excluded") {
      if (filteredExcludedMrs.length === 0) return;
      const rows = filteredExcludedMrs.map((e, idx) => ({
        "Sl No": idx + 1,
        "Financial Year": e.financial_year,
        "Arrival Month": e.deduction_month ? formatMonthKeyLabel(e.deduction_month, "short") : "",
        "Arrival Date": formatDateDdMmYyyyHyphen(e.arrival_date || e.tds_deduction_date),
        "Settlement Date": formatDateDdMmYyyyHyphen(e.settlement_date),
        "Supplier Name": e.supplier_name,
        "Supplier PAN": e.supplier_pan || "",
        "MR No": e.mr_no,
        "PO No": e.po_no,
        "Total MR Amount (INR)": e.mr_amount,
        "Supplier FY Total (INR)": e.cumulative_fy_amount,
        "Remaining To 50L Limit (INR)": e.remaining_to_threshold,
        "TDS Status": "EXCLUDED (< 50 LAKH)",
      }));
      const csv = Papa.unparse(sanitizeCsvData(rows));
      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        `TDS_Excluded_Below50L_${selectedMonthKey === "ALL" ? selectedFy : selectedMonthKey}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      return;
    }

    if (filteredVoucherEntries.length === 0) return;
    const rows = filteredVoucherEntries.map((e, idx) => ({
      "Sl No": idx + 1,
      "Financial Year": e.financial_year,
      "Deduction Month": e.deduction_month ? formatMonthKeyLabel(e.deduction_month, "short") : "",
      "Arrival Date": formatDateDdMmYyyyHyphen(e.arrival_date || e.tds_deduction_date),
      "Settlement Date": formatDateDdMmYyyyHyphen(e.settlement_date),
      "TDS Deduction Date": formatDateDdMmYyyyHyphen(e.tds_deduction_date || e.arrival_date),
      "Supplier ID": e.supplier_id || e.supplier_code || "",
      "Supplier Name": e.supplier_name,
      "Supplier PAN": e.supplier_pan || "",
      "MR No": e.mr_no,
      "PO No": e.po_no,
      "Total MR Amount (INR)": e.mr_amount,
      "FY Cumulative Turnover (INR)": e.cumulative_fy_amount,
      "TDS Rate (%)": e.tds_rate,
      "TDS Deducted (INR)": e.tds_amount,
      "Payment Status": e.payment_status === "PAID" ? "Payment Done" : "Pending",
      "Actual Payment Date": e.payment_date ? formatDateDdMmYyyyHyphen(e.payment_date) : "",
      "External Payment Ref": e.payment_reference || "",
      "Challan No": e.challan_no || "",
      Remarks: e.payment_remarks || "",
      "Updated By": e.updated_by || e.paid_by || "",
    }));
    const csv = Papa.unparse(sanitizeCsvData(rows));
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute(
      "download",
      `TDS_${selectedMonthKey === "ALL" ? selectedFy : selectedMonthKey}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <LegacyLayout
      title="TDS"
      subtitle={`Month-wise & Supplier-wise TDS Ledger and Payment Tracking (Sec. 194Q · 0.1% > ₹50 Lakh) · ${bounds.displayLabel}`}
      activeNavTab="tds_module"
      onClose={onClose}
    >
      <div className="p-3 sm:p-4 space-y-3 bg-[#f6f7f9] min-h-full text-slate-900">
        {/* Top Action & Filter Toolbar */}
        <div className="bg-white border border-slate-300 p-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="tds-fy-select"
                className="text-[11px] font-bold uppercase text-slate-600 whitespace-nowrap"
              >
                FY:
              </label>
              <select
                id="tds-fy-select"
                value={selectedFy}
                onChange={(e) => handleFyChange(e.target.value)}
                className="h-8 px-2.5 border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-blue-600 cursor-pointer"
              >
                {fyOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative min-w-[220px] sm:min-w-[260px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Quick Search Supplier, PAN, MR, PO, Challan..."
                className="w-full h-8 pl-8 pr-7 border border-slate-300 text-xs focus:outline-none focus:border-blue-600"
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

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className={`h-8 px-2.5 border text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer ${
                showFilters || hasNonMonthFilters
                  ? "bg-blue-50 border-blue-600 text-blue-900"
                  : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filters
              {hasNonMonthFilters ? " (Active)" : ""}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => loadAndSyncTds(false, true)}
              disabled={syncing}
              className="h-8 px-3 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCcw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing..." : "Sync Settled MRs"}
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={
                !summary ||
                (activeTab === "excluded"
                  ? filteredExcludedMrs.length === 0
                  : filteredVoucherEntries.length === 0)
              }
              className="h-8 px-3 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>

            {/* All A4 Print / PDF Reports Menu */}
            <div className="relative" ref={reportsMenuRef}>
              <button
                type="button"
                onClick={() => setShowReportsMenu((v) => !v)}
                disabled={!summary || summary.allEligibleMrs.length === 0}
                className="h-8 px-3 bg-[#2a3088] hover:bg-indigo-900 text-white text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" />
                Reports & Print
                <ChevronDown className="w-3.5 h-3.5" />
              </button>

              {showReportsMenu && (
                <div className="absolute right-0 mt-1 w-72 bg-white border border-slate-300 shadow-xl z-40 py-1 text-xs">
                  <div className="px-3 py-1.5 text-[10px] font-black uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                    A4 Print Preview · Print · PDF Download
                  </div>
                  <button
                    type="button"
                    onClick={() => openReportPrint("monthly_consolidated")}
                    className="w-full text-left px-3 py-2 hover:bg-blue-50 font-semibold text-slate-800 cursor-pointer"
                  >
                    Monthly Consolidated TDS Report ({selectedMonthLabel})
                  </button>
                  <button
                    type="button"
                    onClick={() => openReportPrint("consolidated")}
                    className="w-full text-left px-3 py-2 hover:bg-blue-50 font-semibold text-slate-800 cursor-pointer"
                  >
                    Financial Year TDS Report (FY {bounds.fy})
                  </button>
                  <button
                    type="button"
                    onClick={() => openReportPrint("mr_wise")}
                    className="w-full text-left px-3 py-2 hover:bg-blue-50 font-semibold text-slate-800 cursor-pointer"
                  >
                    MR-Wise TDS Deduction Report
                  </button>
                  <button
                    type="button"
                    onClick={() => openReportPrint("pending")}
                    className="w-full text-left px-3 py-2 hover:bg-red-50 font-semibold text-red-800 cursor-pointer"
                  >
                    Pending TDS Report
                  </button>
                  <button
                    type="button"
                    onClick={() => openReportPrint("paid")}
                    className="w-full text-left px-3 py-2 hover:bg-emerald-50 font-semibold text-emerald-800 cursor-pointer"
                  >
                    Payment Done Report
                  </button>
                  <div className="border-t border-slate-200 my-1" />
                  <button
                    type="button"
                    onClick={() => openReportPrint("monthly_confirmation")}
                    className="w-full text-left px-3 py-2 hover:bg-indigo-50 font-bold text-indigo-900 cursor-pointer"
                  >
                    Consolidated Monthly Payment Confirmation
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Collapsible Combined Multi-Filter Drawer */}
        {showFilters && (
          <div className="bg-white border border-slate-300 p-3 space-y-2.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
              <span className="text-[11px] font-black uppercase text-slate-700">
                Combined Filters (Works Together with Monthly Card & FY Selection)
              </span>
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-[11px] font-bold text-rose-700 hover:underline cursor-pointer"
              >
                Reset All Filters
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Supplier Name
                </label>
                <input
                  type="text"
                  value={filterSupplier}
                  onChange={(e) => setFilterSupplier(e.target.value)}
                  placeholder="Supplier..."
                  className="w-full h-7 px-2 border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  PAN Number
                </label>
                <input
                  type="text"
                  value={filterPan}
                  onChange={(e) => setFilterPan(e.target.value)}
                  placeholder="PAN..."
                  className="w-full h-7 px-2 border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  MR Number
                </label>
                <input
                  type="text"
                  value={filterMrNo}
                  onChange={(e) => setFilterMrNo(e.target.value)}
                  placeholder="MR No..."
                  className="w-full h-7 px-2 border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  PO Number
                </label>
                <input
                  type="text"
                  value={filterPoNo}
                  onChange={(e) => setFilterPoNo(e.target.value)}
                  placeholder="PO No..."
                  className="w-full h-7 px-2 border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Payment Status
                </label>
                <select
                  value={paymentStatusFilter}
                  onChange={(e) =>
                    setPaymentStatusFilter(
                      e.target.value as "ALL" | "PENDING" | "PARTIAL" | "PAID"
                    )
                  }
                  className="w-full h-7 px-1.5 border border-slate-300 text-xs font-bold bg-white"
                >
                  <option value="ALL">All Status</option>
                  <option value="PENDING">Pending</option>
                  <option value="PARTIAL">Partially Completed</option>
                  <option value="PAID">Payment Done</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Ded. Date From
                </label>
                <input
                  type="date"
                  value={dedDateFrom}
                  onChange={(e) => setDedDateFrom(e.target.value)}
                  className="w-full h-7 px-1.5 border border-slate-300 text-[11px] font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Ded. Date To
                </label>
                <input
                  type="date"
                  value={dedDateTo}
                  onChange={(e) => setDedDateTo(e.target.value)}
                  className="w-full h-7 px-1.5 border border-slate-300 text-[11px] font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Actual Pay Date Range
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type="date"
                    value={payDateFrom}
                    onChange={(e) => setPayDateFrom(e.target.value)}
                    title="Actual Payment Date From"
                    className="w-1/2 h-7 px-1 border border-slate-300 text-[10px] font-mono"
                  />
                  <input
                    type="date"
                    value={payDateTo}
                    onChange={(e) => setPayDateTo(e.target.value)}
                    title="Actual Payment Date To"
                    className="w-1/2 h-7 px-1 border border-slate-300 text-[10px] font-mono"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* FY Accounting Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="bg-white border border-slate-300 px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              FY Suppliers &gt; ₹50 Lakh
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-1">
              <span className="text-lg font-black text-slate-900 font-mono tabular-nums">
                {summary?.totals.eligibleSuppliersCount ?? 0}
              </span>
              <span className="text-[11px] font-semibold text-slate-500">
                of {summary?.totals.allSuppliersCount ?? 0} ({summary?.totals.eligibleMrCount ?? 0} MRs)
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-300 px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              FY Eligible MR Turnover
            </div>
            <div className="mt-0.5 text-base font-black text-slate-900 font-mono tabular-nums">
              {formatIndianCurrency(summary?.totals.totalEligibleMrAmount || 0, true, 2)}
            </div>
          </div>

          <div className="bg-white border border-slate-300 px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-red-700">
              FY Total 0.1% TDS Deducted
            </div>
            <div className="mt-0.5 text-base font-black text-red-700 font-mono tabular-nums">
              {formatIndianCurrency(summary?.totals.totalTdsDeducted || 0, true, 2)}
            </div>
          </div>

          <div className="bg-white border border-slate-300 px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              FY Payment Done vs Pending
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-2 font-mono tabular-nums">
              <span className="text-sm font-black text-emerald-700">
                {formatIndianCurrency(summary?.totals.totalTdsPaid || 0, true, 2)}
              </span>
              <span className="text-xs font-bold text-amber-700">
                Due: {formatIndianCurrency(summary?.totals.totalTdsPending || 0, true, 2)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab("excluded")}
            className="text-left bg-amber-50/70 hover:bg-amber-50 border border-amber-300 px-3 py-2 cursor-pointer transition-colors"
            title="Inspect suppliers and MRs below ₹50 Lakh excluded from TDS"
          >
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800 flex items-center justify-between">
              <span>Below ₹50L (Excluded)</span>
              <ShieldOff className="w-3.5 h-3.5 text-amber-700" />
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono tabular-nums">
              <span className="text-base font-black text-amber-900">
                {summary?.totals.excludedMrCount ?? 0} MRs
              </span>
              <span className="text-[11px] font-bold text-amber-800">
                {summary?.totals.excludedSuppliersCount ?? 0} Suppliers
              </span>
            </div>
          </button>
        </div>

        {/* Missing / Invalid Settlement Arrival Date Alert */}
        {summary && summary.invalidArrivalDateRecords.length > 0 && (
          <div className="bg-amber-50 border border-amber-400 px-3 py-2 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <span className="font-black uppercase">
                  {summary.invalidArrivalDateRecords.length} Settled MR Record
                  {summary.invalidArrivalDateRecords.length === 1 ? "" : "s"} Missing/Invalid
                  Settlement Arrival Date:
                </span>{" "}
                <span className="font-mono font-semibold">
                  {summary.invalidArrivalDateRecords
                    .slice(0, 6)
                    .map(
                      (r) =>
                        `${r.mrNo} (${r.supplierName}${
                          r.rawArrivalDate !== "MISSING" ? ` · Raw: ${r.rawArrivalDate}` : ""
                        })`
                    )
                    .join(", ")}
                  {summary.invalidArrivalDateRecords.length > 6
                    ? ` +${summary.invalidArrivalDateRecords.length - 6} more`
                    : ""}
                </span>
                <span className="ml-1 text-amber-900">
                  — Excluded from month-wise TDS counting until Settlement Arrival Date is updated.
                </span>
              </div>
            </div>
          </div>
        )}

        {/* 12 Compact Monthly TDS Cards (6 cards per row on desktop = 2 compact rows) */}
        <div className="bg-white border border-slate-300 p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-black uppercase text-slate-800">
              <Calendar className="w-3.5 h-3.5 text-blue-700" />
              <span>Month-wise TDS Overview · FY {bounds.fy}</span>
              <span className="text-[11px] font-normal text-slate-500 normal-case">
                (Click any month to view suppliers & reconciliation status; FY ₹50L calculation stays intact)
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedMonthKey("ALL")}
                className={`px-2.5 py-1 text-[11px] font-bold uppercase border cursor-pointer transition-colors ${
                  selectedMonthKey === "ALL"
                    ? "bg-blue-700 text-white border-blue-800 ring-2 ring-blue-300"
                    : "bg-slate-100 text-slate-800 border-slate-300 hover:bg-slate-200"
                }`}
              >
                All Months / Full FY ({summary?.totals.eligibleMrCount ?? 0} MRs)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
            {monthlySummaries.map((m) => {
              const meta = MONTH_STATUS_META[m.paymentStatus];
              const isSelected = selectedMonthKey === m.monthKey;
              return (
                <button
                  key={m.monthKey}
                  type="button"
                  onClick={() => setSelectedMonthKey(m.monthKey)}
                  className={`text-left p-2 border transition-all cursor-pointer ${meta.cardClass} ${
                    isSelected
                      ? "ring-2 ring-blue-600 border-blue-600 shadow-sm"
                      : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="text-[11px] font-black text-slate-900 whitespace-nowrap">
                      {m.label}
                    </span>
                    <span
                      className={`text-[9px] font-black uppercase px-1 border whitespace-nowrap ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                  </div>

                  <div className="space-y-0.5 text-[10px] font-mono tabular-nums">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600">Deducted</span>
                      <span className="font-black text-slate-950">
                        {formatIndianCurrency(m.totalTdsDeducted, true, 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-emerald-800">Done</span>
                      <span className="font-bold text-emerald-800">
                        {formatIndianCurrency(m.totalTdsPaid, true, 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-red-700">Pending</span>
                      <span className="font-bold text-red-700">
                        {formatIndianCurrency(m.totalTdsPending, true, 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-0.5 border-t border-black/10 text-slate-600 font-sans">
                      <span>Suppliers</span>
                      <span className="font-mono font-bold text-slate-900">
                        {m.supplierCount} ({m.totalMrCount} MRs)
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Navigation Tabs & Active Period Summary Strip */}
        <div className="bg-white border border-slate-300 flex items-center justify-between flex-wrap gap-2 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab("ledger")}
              className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer border ${
                activeTab === "ledger"
                  ? "bg-rose-700 text-white border-rose-800"
                  : "bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100"
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Supplier Summary ({filteredMonthSuppliers.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("vouchers")}
              className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer border ${
                activeTab === "vouchers"
                  ? "bg-rose-700 text-white border-rose-800"
                  : "bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100"
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              MR Deductions & Payment Tracking ({filteredVoucherEntries.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("excluded")}
              className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer border ${
                activeTab === "excluded"
                  ? "bg-amber-700 text-white border-amber-800"
                  : "bg-amber-50/70 text-amber-900 border-amber-300 hover:bg-amber-100"
              }`}
            >
              <ShieldOff className="w-3.5 h-3.5" />
              Below ₹50 Lakh — Excluded ({filteredExcludedMrs.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            {activeTab !== "excluded" ? (
              <div className="flex items-center gap-2 bg-slate-100 border border-slate-200 px-2.5 py-1">
                <span className="font-sans font-bold text-slate-700 uppercase">
                  {selectedMonthLabel}:
                </span>
                <span className="text-slate-900 font-bold">
                  TDS {formatIndianCurrency(activeScopeTotals.totalTdsDeducted, true, 2)}
                </span>
                <span className="text-emerald-700 font-bold">
                  Done {formatIndianCurrency(activeScopeTotals.totalTdsPaid, true, 2)}
                </span>
                <span className="text-red-700 font-bold">
                  Pending {formatIndianCurrency(activeScopeTotals.totalTdsPending, true, 2)}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setExcludedViewMode("mrs");
                    setExcludedPage(1);
                  }}
                  className={`px-2.5 py-1 text-[11px] font-bold uppercase border cursor-pointer ${
                    excludedViewMode === "mrs"
                      ? "bg-slate-800 text-white border-slate-900"
                      : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  MR-Wise Excluded ({filteredExcludedMrs.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExcludedViewMode("suppliers");
                    setExcludedPage(1);
                  }}
                  className={`px-2.5 py-1 text-[11px] font-bold uppercase border cursor-pointer ${
                    excludedViewMode === "suppliers"
                      ? "bg-slate-800 text-white border-slate-900"
                      : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  Supplier-Wise Below ₹50L ({filteredExcludedSuppliers.length})
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Main View Content */}
        {loading && !summary ? (
          <div className="bg-white border border-slate-300 p-10 text-center text-xs font-bold uppercase tracking-wider text-slate-500">
            Loading Month-wise & Supplier-wise TDS Ledger for {bounds.fy}...
          </div>
        ) : activeTab === "ledger" ? (
          /* TAB 1: Month-wise Supplier-wise TDS Summary Table */
          <div className="bg-white border border-slate-300 overflow-hidden">
            <div className="bg-slate-100 border-b border-slate-300 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-rose-700" />
                  Supplier-wise TDS Summary · {selectedMonthLabel} ({filteredMonthSuppliers.length}{" "}
                  Suppliers)
                </span>
                <div className="flex items-center gap-1 ml-2">
                  {(["ALL", "PENDING", "PARTIAL", "PAID"] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setPaymentStatusFilter(st)}
                      className={`px-2 py-0.5 text-[10px] font-bold uppercase border cursor-pointer ${
                        paymentStatusFilter === st
                          ? "bg-slate-800 text-white border-slate-900"
                          : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      {st === "PAID"
                        ? "Done"
                        : st === "PARTIAL"
                        ? "Partial"
                        : st === "PENDING"
                        ? "Pending"
                        : "All"}
                    </button>
                  ))}
                </div>
              </div>

              {selectedSuppliersPendingEntries.length > 0 ? (
                <button
                  type="button"
                  onClick={() => openMarkPaymentModal(selectedSuppliersPendingEntries)}
                  className="h-7 px-3 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold uppercase flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Update Status for {selectedSupplierKeys.size} Selected Suppliers (
                  {selectedSuppliersPendingEntries.length} MRs ·{" "}
                  {formatIndianCurrency(selectedSuppliersPendingTotal, true, 2)})
                </button>
              ) : (
                <span className="text-[11px] font-mono text-slate-600">
                  Click any Supplier Name to open Individual TDS Ledger
                </span>
              )}
            </div>

            {filteredMonthSuppliers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-600 space-y-2.5">
                <p className="font-bold text-slate-800">
                  No TDS deductions found for {selectedMonthLabel}.
                </p>
                {selectedMonthKey !== "ALL" && (summary?.totals.eligibleMrCount ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedMonthKey("ALL")}
                    className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 border border-blue-300 text-blue-900 font-bold text-xs cursor-pointer"
                  >
                    Switch to All Months / Full FY {bounds.fy} ({summary?.totals.eligibleMrCount}{" "}
                    Eligible MRs)
                  </button>
                )}
                {summary && summary.totals.excludedSuppliersCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("excluded")}
                    className="ml-2 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-bold text-xs cursor-pointer"
                  >
                    View {summary.totals.excludedSuppliersCount} Below-₹50L Suppliers
                  </button>
                )}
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
                            onClick={() => handleFyChange(avail.fy)}
                            className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-800 text-[11px] font-bold cursor-pointer"
                          >
                            Switch to FY {avail.fy} ({avail.mrCount} MRs · {avail.supplierCount}{" "}
                            Suppliers)
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="clean-print-table w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-800 text-white uppercase text-[10px]">
                        <th className="px-2 py-2 text-center border-r border-slate-700 w-8">
                          <input
                            type="checkbox"
                            checked={allPageSuppliersChecked}
                            disabled={pageSuppliersWithPending.length === 0}
                            onChange={() => {
                              setSelectedSupplierKeys((prev) => {
                                const next = new Set(prev);
                                if (allPageSuppliersChecked) {
                                  pageSuppliersWithPending.forEach((s) => next.delete(s.supplierKey));
                                } else {
                                  pageSuppliersWithPending.forEach((s) => next.add(s.supplierKey));
                                }
                                return next;
                              });
                            }}
                            title="Select all Suppliers on page with pending TDS"
                            className="cursor-pointer accent-emerald-500"
                          />
                        </th>
                        <th className="px-2 py-2 text-center border-r border-slate-700">Sl.</th>
                        <th className="px-2.5 py-2 text-left border-r border-slate-700">
                          Supplier Name
                        </th>
                        <th className="px-2 py-2 text-left border-r border-slate-700 whitespace-nowrap">
                          PAN Number
                        </th>
                        <th className="px-2 py-2 text-center border-r border-slate-700 whitespace-nowrap">
                          MR Count
                        </th>
                        <th className="px-2 py-2 text-right border-r border-slate-700 whitespace-nowrap">
                          MR Amount
                        </th>
                        <th className="px-2 py-2 text-right border-r border-slate-700 whitespace-nowrap">
                          FY Cumulative Amt
                        </th>
                        <th className="px-2 py-2 text-right border-r border-slate-700 whitespace-nowrap">
                          TDS Deducted
                        </th>
                        <th className="px-2 py-2 text-right border-r border-slate-700 whitespace-nowrap">
                          TDS Done
                        </th>
                        <th className="px-2 py-2 text-right border-r border-slate-700 whitespace-nowrap">
                          Pending TDS
                        </th>
                        <th className="px-2 py-2 text-center border-r border-slate-700 whitespace-nowrap">
                          Payment Status
                        </th>
                        <th className="px-2.5 py-2 text-center whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {pagedMonthSuppliers.map((sup, idx) => {
                        const slNo = (supplierPage - 1) * supplierPageSize + idx + 1;
                        const canCheck = sup.pendingMrCount > 0;
                        const isChecked = canCheck && selectedSupplierKeys.has(sup.supplierKey);

                        return (
                          <tr
                            key={sup.supplierKey}
                            onClick={() => setOpenLedgerSupplierKey(sup.supplierKey)}
                            className={`cursor-pointer transition-colors ${
                              isChecked ? "bg-emerald-50/70" : "hover:bg-rose-50/60"
                            }`}
                          >
                            <td
                              className="px-2 py-2 text-center border-r border-slate-100"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={!canCheck}
                                onChange={() => {
                                  setSelectedSupplierKeys((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(sup.supplierKey)) next.delete(sup.supplierKey);
                                    else next.add(sup.supplierKey);
                                    return next;
                                  });
                                }}
                                className="cursor-pointer accent-emerald-600 disabled:opacity-30"
                              />
                            </td>
                            <td className="px-2 py-2 text-center font-mono text-slate-500 border-r border-slate-100">
                              {slNo}
                            </td>
                            <td className="px-2.5 py-2 border-r border-slate-100">
                              <div className="font-black text-slate-900 uppercase hover:text-rose-700">
                                {sup.supplierName}
                              </div>
                              {sup.supplierId || sup.supplierCode ? (
                                <div className="text-[10px] font-mono text-slate-500">
                                  ID: {sup.supplierId || sup.supplierCode}
                                </div>
                              ) : null}
                            </td>
                            <td className="px-2 py-2 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                              {sup.supplierPan || "N/A"}
                            </td>
                            <td className="px-2 py-2 text-center font-mono font-bold text-slate-900 border-r border-slate-100">
                              {sup.mrCount}
                            </td>
                            <td className="px-2 py-2 text-right font-mono font-bold text-slate-900 border-r border-slate-100 tabular-nums whitespace-nowrap">
                              {formatIndianCurrency(sup.totalMrAmount, true, 2)}
                            </td>
                            <td className="px-2 py-2 text-right font-mono text-slate-700 border-r border-slate-100 tabular-nums whitespace-nowrap">
                              {formatIndianCurrency(sup.cumulativeFyAmount, true, 2)}
                            </td>
                            <td className="px-2 py-2 text-right font-mono font-black text-red-700 border-r border-slate-100 tabular-nums whitespace-nowrap">
                              {formatIndianCurrency(sup.totalTdsDeducted, true, 2)}
                            </td>
                            <td className="px-2 py-2 text-right font-mono font-bold text-emerald-700 border-r border-slate-100 tabular-nums whitespace-nowrap">
                              {formatIndianCurrency(sup.totalTdsPaid, true, 2)}
                            </td>
                            <td className="px-2 py-2 text-right font-mono font-bold text-amber-700 border-r border-slate-100 tabular-nums whitespace-nowrap">
                              {formatIndianCurrency(sup.totalTdsPending, true, 2)}
                            </td>
                            <td className="px-2 py-2 text-center border-r border-slate-100 whitespace-nowrap">
                              {sup.paymentStatus === "PAID" ? (
                                <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black uppercase">
                                  Payment Done
                                </span>
                              ) : sup.paymentStatus === "PARTIAL" ? (
                                <span className="px-1.5 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-black uppercase">
                                  Partially Completed
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 bg-red-100 text-red-800 border border-red-300 text-[10px] font-black uppercase">
                                  Pending
                                </span>
                              )}
                            </td>
                            <td
                              className="px-2.5 py-2 text-center whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setOpenLedgerSupplierKey(sup.supplierKey)}
                                  className="px-2 py-1 bg-rose-700 hover:bg-rose-800 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                  title="Open Supplier TDS Ledger Popup"
                                >
                                  <Eye className="w-3 h-3" /> View Ledger
                                </button>
                                {sup.pendingMrCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => openMarkPaymentModal(sup.entries)}
                                    className="px-2 py-1 bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                    title="Mark Pending TDS for this Supplier as Payment Done"
                                  >
                                    <CheckCircle2 className="w-3 h-3" /> Update Status
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLedgerPrintState({
                                      isOpen: true,
                                      mode:
                                        selectedMonthKey === "ALL"
                                          ? "supplier"
                                          : "supplier_monthly",
                                      ledger: sup.fullFyLedger,
                                      entries: sup.entries,
                                      monthKey: selectedMonthKey,
                                    })
                                  }
                                  className="px-2 py-1 bg-[#2a3088] hover:bg-indigo-900 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                  title="Print Supplier Ledger"
                                >
                                  <Printer className="w-3 h-3" /> Print
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <TdsPaginationBar
                  currentPage={supplierPage}
                  totalItems={filteredMonthSuppliers.length}
                  pageSize={supplierPageSize}
                  onPageChange={setSupplierPage}
                  onPageSizeChange={setSupplierPageSize}
                  label="suppliers"
                />
              </>
            )}
          </div>
        ) : activeTab === "vouchers" ? (
          /* TAB 2: MR Deductions & Payment Status Tracking (100 / 200 max per page) */
          <div className="bg-white border border-slate-300 overflow-hidden">
            <div className="bg-slate-100 border-b border-slate-300 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-rose-700" />
                  MR TDS Deductions · {selectedMonthLabel} ({filteredVoucherEntries.length} MRs)
                </span>
                <div className="flex items-center gap-1 ml-2">
                  {(["ALL", "PENDING", "PAID"] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setPaymentStatusFilter(status)}
                      className={`px-2 py-0.5 text-[10px] font-bold uppercase border cursor-pointer ${
                        paymentStatusFilter === status
                          ? "bg-slate-800 text-white border-slate-900"
                          : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      {status === "PAID"
                        ? "Payment Done"
                        : status === "PENDING"
                        ? "Pending"
                        : "All MRs"}
                    </button>
                  ))}
                </div>
              </div>

              {selectedMrsPendingEntries.length > 0 ? (
                <button
                  type="button"
                  onClick={() => openMarkPaymentModal(selectedMrsPendingEntries)}
                  className="h-7 px-3 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold uppercase flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Mark {selectedMrsPendingEntries.length} Selected MRs Done (
                  {formatIndianCurrency(selectedMrsPendingTotal, true, 2)})
                </button>
              ) : (
                <span className="text-[11px] text-slate-600 font-mono">
                  External Software Reconciliation Only · FY {bounds.fy}
                </span>
              )}
            </div>

            <TdsPaginationBar
              currentPage={voucherPage}
              totalItems={filteredVoucherEntries.length}
              pageSize={voucherPageSize}
              onPageChange={setVoucherPage}
              onPageSizeChange={setVoucherPageSize}
              label="eligible MRs"
            />

            <div className="overflow-x-auto">
              <table className="clean-print-table w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-800 text-white uppercase text-[10px]">
                    <th className="px-2 py-2 text-center border-r border-slate-700 w-8">
                      <input
                        type="checkbox"
                        checked={allPageMrsChecked}
                        disabled={pagePendingMrs.length === 0}
                        onChange={() => {
                          setSelectedMrNos((prev) => {
                            const next = new Set(prev);
                            if (allPageMrsChecked) {
                              pagePendingMrs.forEach((e) => next.delete(e.mr_no));
                            } else {
                              pagePendingMrs.forEach((e) => next.add(e.mr_no));
                            }
                            return next;
                          });
                        }}
                        title="Select all Pending MRs on this page"
                        className="cursor-pointer accent-emerald-500"
                      />
                    </th>
                    <th className="px-2 py-2 text-center border-r border-slate-700">Sl.</th>
                    <th className="px-2 py-2 text-left border-r border-slate-700">Ded. Month / Ref</th>
                    <th className="px-2 py-2 text-left border-r border-slate-700">Ded. Date</th>
                    <th className="px-2 py-2 text-left border-r border-slate-700">M.R. No.</th>
                    <th className="px-2 py-2 text-left border-r border-slate-700">P.O. No.</th>
                    <th className="px-2 py-2 text-left border-r border-slate-700">Supplier & PAN</th>
                    <th className="px-2 py-2 text-right border-r border-slate-700">MR Amt</th>
                    <th className="px-2 py-2 text-right border-r border-slate-700">TDS (0.1%)</th>
                    <th className="px-2 py-2 text-left border-r border-slate-700">
                      External Status / Ref / Challan
                    </th>
                    <th className="px-2 py-2 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pagedVoucherEntries.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="p-8 text-center text-xs text-slate-500 font-semibold">
                        No TDS-eligible MR records found for {selectedMonthLabel} matching the filter.
                      </td>
                    </tr>
                  ) : (
                    pagedVoucherEntries.map((entry, idx) => {
                      const isPaid = entry.payment_status === "PAID";
                      const slNo = (voucherPage - 1) * voucherPageSize + idx + 1;
                      const isChecked = !isPaid && selectedMrNos.has(entry.mr_no);
                      return (
                        <tr
                          key={entry.mr_no}
                          className={isChecked ? "bg-emerald-50/70" : "hover:bg-slate-50"}
                        >
                          <td className="px-2 py-2 text-center border-r border-slate-100">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={isPaid}
                              onChange={() => {
                                setSelectedMrNos((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(entry.mr_no)) next.delete(entry.mr_no);
                                  else next.add(entry.mr_no);
                                  return next;
                                });
                              }}
                              className="cursor-pointer accent-emerald-600 disabled:opacity-30"
                            />
                          </td>
                          <td className="px-2 py-2 text-center font-mono text-slate-500 border-r border-slate-100">
                            {slNo}
                          </td>
                          <td className="px-2 py-2 font-mono border-r border-slate-100 whitespace-nowrap">
                            <div className="font-bold text-slate-800">
                              {entry.deduction_month
                                ? formatMonthKeyLabel(entry.deduction_month, "short")
                                : "-"}
                            </div>
                            <div className="text-[10px] text-slate-500">{entry.tds_voucher_no}</div>
                          </td>
                          <td className="px-2 py-2 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                            {formatDateDdMmYyyyHyphen(
                              entry.tds_deduction_date || entry.arrival_date
                            ) || "-"}
                          </td>
                          <td className="px-2 py-2 font-mono font-black text-rose-700 border-r border-slate-100 whitespace-nowrap">
                            {entry.mr_no}
                          </td>
                          <td className="px-2 py-2 font-mono font-bold text-slate-800 border-r border-slate-100 whitespace-nowrap">
                            {entry.po_no || "-"}
                          </td>
                          <td className="px-2 py-2 border-r border-slate-100">
                            <button
                              type="button"
                              onClick={() => {
                                const found = summary?.supplierLedgers.find(
                                  (l) => l.supplierName === entry.supplier_name
                                );
                                if (found) setOpenLedgerSupplierKey(found.supplierKey);
                              }}
                              className="font-bold uppercase text-slate-900 hover:text-rose-700 hover:underline text-left cursor-pointer"
                              title="Open Supplier Ledger Popup"
                            >
                              {entry.supplier_name}
                            </button>
                            <div className="text-[10px] font-mono text-slate-500">
                              PAN: {entry.supplier_pan || "N/A"}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-right font-mono font-bold text-slate-900 border-r border-slate-100 tabular-nums whitespace-nowrap">
                            {formatIndianCurrency(entry.mr_amount, true, 2)}
                          </td>
                          <td className="px-2 py-2 text-right font-mono font-black text-red-700 border-r border-slate-100 tabular-nums whitespace-nowrap">
                            {formatIndianCurrency(entry.tds_amount, true, 2)}
                          </td>
                          <td className="px-2 py-2 border-r border-slate-100 whitespace-nowrap">
                            {isPaid ? (
                              <div>
                                <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black uppercase">
                                  Payment Done
                                </span>
                                <div className="text-[10px] font-mono text-slate-600 mt-0.5">
                                  {entry.payment_date
                                    ? formatDateDdMmYyyyHyphen(entry.payment_date)
                                    : ""}{" "}
                                  {entry.payment_reference ? `· Ref: ${entry.payment_reference}` : ""}{" "}
                                  {entry.challan_no ? `· Ch: ${entry.challan_no}` : ""}
                                </div>
                              </div>
                            ) : (
                              <span className="px-1.5 py-0.5 bg-red-100 text-red-800 border border-red-300 text-[10px] font-black uppercase">
                                Pending
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {!isPaid ? (
                                <button
                                  type="button"
                                  onClick={() => openMarkPaymentModal([entry])}
                                  className="px-2 py-1 bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3 h-3" /> Update Status
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setCorrectModalEntry(entry)}
                                  className="px-2 py-1 border border-slate-300 bg-white hover:bg-amber-50 text-slate-700 text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" /> Correct
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setPrintVoucherEntry(entry)}
                                className="px-2 py-1 bg-[#2a3088] hover:bg-indigo-900 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                              >
                                <Printer className="w-3 h-3" /> Print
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

            <TdsPaginationBar
              currentPage={voucherPage}
              totalItems={filteredVoucherEntries.length}
              pageSize={voucherPageSize}
              onPageChange={setVoucherPage}
              onPageSizeChange={setVoucherPageSize}
              label="eligible MRs"
            />
          </div>
        ) : (
          /* TAB 3: Below ₹50 Lakh — Excluded MRs & Suppliers (100 / 200 max per page) */
          <div className="bg-white border border-slate-300 overflow-hidden">
            <div className="bg-amber-50 border-b border-amber-300 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-amber-950 flex items-center gap-1.5">
                <ShieldOff className="w-3.5 h-3.5 text-amber-700" />
                Excluded From TDS — {selectedMonthLabel} ({filteredExcludedSuppliers.length}{" "}
                Suppliers · {filteredExcludedMrs.length} MRs | FY {bounds.fy} Total:{" "}
                {summary?.totals.excludedMrCount ?? 0} MRs · Turnover:{" "}
                {formatIndianCurrency(summary?.totals.totalExcludedMrAmount || 0, true, 2)})
              </span>
              <span className="text-[11px] font-mono text-amber-900">
                TDS = ₹0.00 until supplier FY turnover crosses ₹50,00,000
              </span>
            </div>

            {excludedViewMode === "mrs" ? (
              <>
                <TdsPaginationBar
                  currentPage={excludedPage}
                  totalItems={filteredExcludedMrs.length}
                  pageSize={excludedPageSize}
                  onPageChange={setExcludedPage}
                  onPageSizeChange={setExcludedPageSize}
                  label="excluded MRs"
                />

                <div className="overflow-x-auto">
                  <table className="clean-print-table w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-800 text-white uppercase text-[10px]">
                        <th className="px-2.5 py-2 text-center border-r border-slate-700">Sl.</th>
                        <th className="px-2.5 py-2 text-left border-r border-slate-700">Arrival Date</th>
                        <th className="px-2.5 py-2 text-left border-r border-slate-700">M.R. No.</th>
                        <th className="px-2.5 py-2 text-left border-r border-slate-700">P.O. No.</th>
                        <th className="px-2.5 py-2 text-left border-r border-slate-700">Supplier & PAN</th>
                        <th className="px-2.5 py-2 text-right border-r border-slate-700">Total MR Amt</th>
                        <th className="px-2.5 py-2 text-right border-r border-slate-700">Supplier FY Total</th>
                        <th className="px-2.5 py-2 text-right border-r border-slate-700">Remaining To ₹50L</th>
                        <th className="px-2.5 py-2 text-center">TDS Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {pagedExcludedMrs.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="p-8 text-center text-xs text-slate-500 font-semibold space-y-2">
                            <div>
                              No excluded MRs below ₹50,00,000 found for {selectedMonthLabel}.
                            </div>
                            {selectedMonthKey !== "ALL" &&
                              (summary?.totals.excludedMrCount ?? 0) > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedMonthKey("ALL")}
                                  className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 border border-blue-300 text-blue-900 font-bold text-xs cursor-pointer"
                                >
                                  Switch to All Months / Full FY {bounds.fy} (
                                  {summary?.totals.excludedMrCount} Excluded MRs)
                                </button>
                              )}
                          </td>
                        </tr>
                      ) : (
                        pagedExcludedMrs.map((entry, idx) => {
                          const slNo = (excludedPage - 1) * excludedPageSize + idx + 1;
                          return (
                            <tr key={entry.mr_no} className="hover:bg-amber-50/40">
                              <td className="px-2.5 py-2 text-center font-mono text-slate-500 border-r border-slate-100">
                                {slNo}
                              </td>
                              <td className="px-2.5 py-2 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                                <div>
                                  {formatDateDdMmYyyyHyphen(
                                    entry.arrival_date || entry.tds_deduction_date
                                  ) || "-"}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {entry.deduction_month
                                    ? formatMonthKeyLabel(entry.deduction_month, "short")
                                    : "Missing Arrival Date"}
                                </div>
                              </td>
                              <td className="px-2.5 py-2 font-mono font-black text-slate-900 border-r border-slate-100 whitespace-nowrap">
                                <div>{entry.mr_no}</div>
                                {entry.bill_no ? (
                                  <div className="text-[10px] font-normal text-slate-500">
                                    Bill: {entry.bill_no}
                                  </div>
                                ) : null}
                              </td>
                              <td className="px-2.5 py-2 font-mono font-bold text-slate-700 border-r border-slate-100 whitespace-nowrap">
                                {entry.po_no || "-"}
                              </td>
                              <td className="px-2.5 py-2 border-r border-slate-100">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const found = summary?.supplierLedgers.find(
                                      (l) => l.supplierName === entry.supplier_name
                                    );
                                    if (found) setOpenLedgerSupplierKey(found.supplierKey);
                                  }}
                                  className="font-bold uppercase text-slate-900 hover:text-amber-800 hover:underline text-left cursor-pointer"
                                  title="Open Supplier Ledger Popup"
                                >
                                  {entry.supplier_name}
                                </button>
                                <div className="text-[10px] font-mono text-slate-500">
                                  PAN: {entry.supplier_pan || "N/A"}
                                </div>
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900 border-r border-slate-100 tabular-nums whitespace-nowrap">
                                {formatIndianCurrency(entry.mr_amount, true, 2)}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-700 border-r border-slate-100 tabular-nums whitespace-nowrap">
                                {formatIndianCurrency(entry.cumulative_fy_amount, true, 2)}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-amber-800 border-r border-slate-100 tabular-nums whitespace-nowrap">
                                {formatIndianCurrency(entry.remaining_to_threshold, true, 2)}
                              </td>
                              <td className="px-2.5 py-2 text-center whitespace-nowrap">
                                <span className="px-2 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black uppercase">
                                  EXCLUDED (&lt; ₹50L)
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <TdsPaginationBar
                  currentPage={excludedPage}
                  totalItems={filteredExcludedMrs.length}
                  pageSize={excludedPageSize}
                  onPageChange={setExcludedPage}
                  onPageSizeChange={setExcludedPageSize}
                  label="excluded MRs"
                />
              </>
            ) : (
              <>
                <TdsPaginationBar
                  currentPage={excludedPage}
                  totalItems={filteredExcludedSuppliers.length}
                  pageSize={excludedPageSize}
                  onPageChange={setExcludedPage}
                  onPageSizeChange={setExcludedPageSize}
                  label="below-50L suppliers"
                />

                <div className="overflow-x-auto">
                  <table className="clean-print-table w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-800 text-white uppercase text-[10px]">
                        <th className="px-2.5 py-2 text-center border-r border-slate-700">Sl.</th>
                        <th className="px-2.5 py-2 text-left border-r border-slate-700">Supplier Name</th>
                        <th className="px-2.5 py-2 text-left border-r border-slate-700">PAN / Code</th>
                        <th className="px-2.5 py-2 text-center border-r border-slate-700">Excluded MRs</th>
                        <th className="px-2.5 py-2 text-right border-r border-slate-700">FY Total MR Amt</th>
                        <th className="px-2.5 py-2 text-right border-r border-slate-700">Remaining To ₹50L</th>
                        <th className="px-2.5 py-2 text-center border-r border-slate-700">% of ₹50L</th>
                        <th className="px-2.5 py-2 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {pagedExcludedSuppliers.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="p-8 text-center text-xs text-slate-500 font-semibold">
                            No below-₹50 Lakh suppliers found for FY {bounds.fy}.
                          </td>
                        </tr>
                      ) : (
                        pagedExcludedSuppliers.map((sup, idx) => {
                          const slNo = (excludedPage - 1) * excludedPageSize + idx + 1;
                          const pct = Math.min(
                            100,
                            Math.round((sup.totalMrAmount / TDS_THRESHOLD_AMOUNT) * 100)
                          );
                          return (
                            <tr
                              key={sup.supplierKey}
                              onClick={() => setOpenLedgerSupplierKey(sup.supplierKey)}
                              className="hover:bg-amber-50/50 cursor-pointer"
                            >
                              <td className="px-2.5 py-2 text-center font-mono text-slate-500 border-r border-slate-100">
                                {slNo}
                              </td>
                              <td className="px-2.5 py-2 font-black uppercase text-slate-900 border-r border-slate-100">
                                {sup.supplierName}
                              </td>
                              <td className="px-2.5 py-2 font-mono text-slate-700 border-r border-slate-100 whitespace-nowrap">
                                <div>PAN: {sup.supplierPan || "N/A"}</div>
                                {sup.supplierCode ? (
                                  <div className="text-[10px] text-slate-500">Code: {sup.supplierCode}</div>
                                ) : null}
                              </td>
                              <td className="px-2.5 py-2 text-center font-mono font-bold text-slate-900 border-r border-slate-100">
                                {sup.scopedMrCount}
                                {selectedMonthKey !== "ALL" && sup.scopedMrCount !== sup.totalMrCount ? (
                                  <span className="text-[10px] font-normal text-slate-500 ml-1">
                                    (FY: {sup.totalMrCount})
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900 border-r border-slate-100 tabular-nums whitespace-nowrap">
                                {formatIndianCurrency(sup.totalMrAmount, true, 2)}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-amber-800 border-r border-slate-100 tabular-nums whitespace-nowrap">
                                {formatIndianCurrency(sup.remainingToThreshold, true, 2)}
                              </td>
                              <td className="px-2.5 py-2 text-center font-mono font-bold text-slate-700 border-r border-slate-100">
                                {pct}%
                              </td>
                              <td
                                className="px-2.5 py-2 text-center whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setOpenLedgerSupplierKey(sup.supplierKey)}
                                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-900 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                  >
                                    <Eye className="w-3 h-3" /> View MRs
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLedgerPrintState({
                                        isOpen: true,
                                        mode: "supplier",
                                        ledger: sup,
                                        monthKey: "ALL",
                                      })
                                    }
                                    className="px-2 py-1 bg-[#2a3088] hover:bg-indigo-900 text-white text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                                  >
                                    <Printer className="w-3 h-3" /> Print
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

                <TdsPaginationBar
                  currentPage={excludedPage}
                  totalItems={filteredExcludedSuppliers.length}
                  pageSize={excludedPageSize}
                  onPageChange={setExcludedPage}
                  onPageSizeChange={setExcludedPageSize}
                  label="below-50L suppliers"
                />
              </>
            )}
          </div>
        )}
      </div>

      {/* Individual Supplier TDS Ledger Modal (Selected Month vs Full FY toggle, 100/200 rows/page) */}
      <TdsSupplierLedgerModal
        ledger={openModalLedger}
        initialMonthKey={selectedMonthKey}
        onClose={() => setOpenLedgerSupplierKey(null)}
        onPrintLedger={(ledger, scopeEntries, mKey) =>
          setLedgerPrintState({
            isOpen: true,
            mode: mKey === "ALL" ? "supplier" : "supplier_monthly",
            ledger,
            entries: scopeEntries,
            monthKey: mKey,
          })
        }
        onPrintMonthlyConfirmation={(ledger, scopeEntries, mKey) =>
          setLedgerPrintState({
            isOpen: true,
            mode: "supplier_monthly_confirmation",
            ledger,
            entries: scopeEntries,
            monthKey: mKey,
          })
        }
        onMarkPaymentsDone={(entriesToMark) => openMarkPaymentModal(entriesToMark)}
        onCorrectStatus={(entry) => setCorrectModalEntry(entry)}
        onPrintVoucher={(entry) => setPrintVoucherEntry(entry)}
      />

      {/* External TDS Payment Status Confirmation Modal */}
      <MarkTdsPaymentModal
        entries={payModalState?.entries || null}
        selectedMonthLabel={payModalState?.monthLabel}
        onClose={() => setPayModalState(null)}
        onSuccess={async (updatedList, openPrintAfter) => {
          setPayModalState(null);
          setSelectedSupplierKeys(new Set());
          setSelectedMrNos(new Set());
          await loadAndSyncTds(true, true);
          if (openPrintAfter && updatedList.length > 0) {
            if (updatedList.length === 1) {
              setPrintVoucherEntry(updatedList[0]);
            } else {
              const firstSupplier = updatedList[0].supplier_name;
              const sameSupplier = updatedList.every((u) => u.supplier_name === firstSupplier);
              const matchedLedger = sameSupplier
                ? summary?.supplierLedgers.find((l) => l.supplierName === firstSupplier) || null
                : null;
              setLedgerPrintState({
                isOpen: true,
                mode: sameSupplier
                  ? "supplier_monthly_confirmation"
                  : "monthly_confirmation",
                ledger: matchedLedger,
                entries: updatedList,
                monthKey: selectedMonthKey,
              });
            }
          }
        }}
      />

      {/* Authorized TDS Payment Status Correction & Audit History Modal */}
      <CorrectTdsStatusModal
        entry={correctModalEntry}
        onClose={() => setCorrectModalEntry(null)}
        onSuccess={async () => {
          setCorrectModalEntry(null);
          await loadAndSyncTds(true, true);
        }}
      />

      {/* Individual MR TDS Payment Confirmation Print/PDF Modal */}
      <TdsVoucherPrintModal
        entry={printVoucherEntry}
        isOpen={Boolean(printVoucherEntry)}
        onClose={() => setPrintVoucherEntry(null)}
      />

      {/* Ledger & Consolidated A4 Report / Confirmation Print/PDF Modal */}
      <TdsSupplierLedgerPrintModal
        isOpen={ledgerPrintState.isOpen}
        mode={ledgerPrintState.mode}
        ledger={ledgerPrintState.ledger}
        summary={summary}
        entries={ledgerPrintState.entries}
        supplierSummaryRows={ledgerPrintState.supplierSummaryRows}
        monthKey={ledgerPrintState.monthKey}
        onClose={() =>
          setLedgerPrintState({ isOpen: false, mode: "consolidated", ledger: null })
        }
      />
    </LegacyLayout>
  );
}
