import React, { useMemo, useState } from "react";
import {
  Search,
  Filter,
  ChevronDown,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  FileDown,
  ArrowUpDown,
  Columns3,
  LogOut,
  CheckCircle2,
  Printer,
  RotateCcw,
  AlertTriangle,
} from "lucide-react";
import {
  DepartmentType,
  EnrichedLorryRecord,
  FlowStageKey,
  GateFilterTab,
  GateKpiMetrics,
  MaterialCategory,
  UserRole,
} from "../../types/lorryDispatch.types";
import { filterRecordsByTab } from "../../services/gate/gateLifecycleEngine";
import {
  exportGateRecordsCsv,
  exportGateRecordsExcel,
  exportGateRecordsPdf,
} from "../../services/gate/gateExportService";

interface GateVehicleTrackingTableProps {
  records: EnrichedLorryRecord[];
  metrics: GateKpiMetrics;
  activeTab: GateFilterTab;
  selectedStage: FlowStageKey | "ALL";
  currentUserRole: UserRole;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSelectTab: (tab: GateFilterTab) => void;
  onClearStageFilter: () => void;
  onViewHistory: (record: EnrichedLorryRecord) => void;
  onPrintSlip: (record: EnrichedLorryRecord) => void;
  onGateExit?: (record: EnrichedLorryRecord) => void;
  onDeptApprove?: (record: EnrichedLorryRecord) => void;
}

type SortKey = "LATEST_ACTIVITY" | "ENTRY_DESC" | "DURATION_DESC" | "LORRY_ASC";

export const GateVehicleTrackingTable: React.FC<GateVehicleTrackingTableProps> = ({
  records,
  metrics,
  activeTab,
  selectedStage,
  currentUserRole,
  searchQuery,
  onSearchChange,
  onSelectTab,
  onClearStageFilter,
  onViewHistory,
  onPrintSlip,
  onGateExit,
  onDeptApprove,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<MaterialCategory | "ALL">("ALL");
  const [deptFilter, setDeptFilter] = useState<DepartmentType | "ALL">("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [onlyOverdue, setOnlyOverdue] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<SortKey>("LATEST_ACTIVITY");
  const [showWeightCols, setShowWeightCols] = useState<boolean>(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  const tabs: Array<{ id: GateFilterTab; label: string; count: number }> = [
    { id: "LIVE_VEHICLES", label: "Live Vehicles", count: metrics.vehiclesInsideMill },
    { id: "TODAYS_ENTRIES", label: "Today's Entries", count: metrics.todaysEntries },
    { id: "TODAYS_EXITS", label: "Today's Exits", count: metrics.todaysExits },
    {
      id: "WAITING_VEHICLES",
      label: "Waiting Vehicles",
      count: metrics.waitingForWeighment + metrics.loadingUnloading,
    },
    { id: "OVERDUE_VEHICLES", label: "Overdue Vehicles", count: metrics.overdueVehicles },
    {
      id: "VEHICLE_HISTORY",
      label: "Vehicle History",
      count: metrics.classificationBreakdown.completedVisits,
    },
    { id: "ALL_RECORDS", label: "All Records", count: records.length },
    {
      id: "REQUIRES_REVIEW",
      label: "Records Requiring Review",
      count: metrics.recordsRequiringReview,
    },
  ];

  // Collect distinct waiting reasons for status dropdown
  const uniqueWaitingReasons = useMemo(() => {
    const set = new Set<string>();
    records.forEach((r) => set.add(r.waitingReason));
    return Array.from(set).sort();
  }, [records]);

  const filteredRecords = useMemo(() => {
    const base = filterRecordsByTab(records, activeTab);
    const q = searchQuery.trim().toLowerCase();

    const matched = base.filter((r) => {
      if (selectedStage !== "ALL" && r.currentStageKey !== selectedStage) return false;
      if (categoryFilter !== "ALL" && r.materialCategory !== categoryFilter) return false;
      if (deptFilter !== "ALL" && r.department !== deptFilter) return false;
      if (statusFilter !== "ALL" && r.waitingReason !== statusFilter) return false;
      if (onlyOverdue && !r.isOverdue) return false;

      if (dateFrom && r.entryDate) {
        if (r.entryDate < dateFrom) return false;
      }
      if (dateTo && r.entryDate) {
        if (r.entryDate > dateTo) return false;
      }

      if (q) {
        const hay = `${r.lorryNo} ${r.gatePassNo} ${r.partyDisplay} ${r.chalanNo || ""} ${
          r.materialCategory
        } ${r.rawDescription} ${r.waitingReason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const sorted = [...matched];
    sorted.sort((a, b) => {
      if (sortBy === "LATEST_ACTIVITY") {
        return (b.lastActivityTimestampMs ?? 0) - (a.lastActivityTimestampMs ?? 0);
      }
      if (sortBy === "ENTRY_DESC") {
        return (b.entryTimestampMs ?? 0) - (a.entryTimestampMs ?? 0);
      }
      if (sortBy === "DURATION_DESC") {
        return (b.durationInsideMs ?? -1) - (a.durationInsideMs ?? -1);
      }
      return a.lorryNo.localeCompare(b.lorryNo);
    });

    return sorted;
  }, [
    records,
    activeTab,
    selectedStage,
    categoryFilter,
    deptFilter,
    statusFilter,
    onlyOverdue,
    dateFrom,
    dateTo,
    searchQuery,
    sortBy,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, safePage, pageSize]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const resetAllFilters = () => {
    onSearchChange("");
    setCategoryFilter("ALL");
    setDeptFilter("ALL");
    setStatusFilter("ALL");
    setDateFrom("");
    setDateTo("");
    setOnlyOverdue(false);
    onClearStageFilter();
    setPage(1);
  };

  const hasActiveFilters =
    Boolean(searchQuery) ||
    categoryFilter !== "ALL" ||
    deptFilter !== "ALL" ||
    statusFilter !== "ALL" ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    onlyOverdue ||
    selectedStage !== "ALL";

  return (
    <div className="bg-white border border-[#F4C8C6] rounded-xl shadow-xs overflow-hidden">
      {/* Navigation Tabs */}
      <div className="border-b border-[#F4C8C6] bg-[#FDF6F6] px-4 pt-3 flex items-center gap-1.5 overflow-x-auto">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                onSelectTab(tab.id);
                setPage(1);
              }}
              className={`px-3 py-2 text-xs font-bold rounded-t-lg border-t border-l border-r whitespace-nowrap shrink-0 cursor-pointer transition-colors flex items-center gap-1.5 ${
                isActive
                  ? "bg-white text-[#D94B5A] border-[#F4C8C6] -mb-px pb-2.5"
                  : "bg-transparent text-slate-600 border-transparent hover:text-slate-900 hover:bg-white/60"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[11px] font-extrabold tabular-nums ${
                  isActive ? "text-[#D94B5A]" : "text-slate-500"
                }`}
              >
                ({tab.count})
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter & Export Toolbar */}
      <div className="p-3.5 border-b border-slate-200 space-y-2.5 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Search */}
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                onSearchChange(e.target.value);
                setPage(1);
              }}
              placeholder="Search Lorry No, Gate Pass, Party / Broker, Challan, Material..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder-slate-400 outline-none focus:border-[#D94B5A] focus:bg-white"
            />
          </div>

          {/* Sort & Column Config & Exports */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="bg-transparent text-xs font-semibold text-slate-800 outline-none cursor-pointer"
                aria-label="Sort vehicles"
              >
                <option value="LATEST_ACTIVITY">Sort: Latest Activity</option>
                <option value="ENTRY_DESC">Sort: Latest Entry</option>
                <option value="DURATION_DESC">Sort: Longest Time Inside</option>
                <option value="LORRY_ASC">Sort: Lorry No (A–Z)</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setShowWeightCols((prev) => !prev)}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer flex items-center gap-1.5 transition-colors ${
                showWeightCols
                  ? "bg-[#FDE7E6] text-[#D94B5A] border-[#FBCFCB]"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>{showWeightCols ? "Hide Weight Cols" : "Show Weight Cols"}</span>
            </button>

            <button
              type="button"
              onClick={() => exportGateRecordsExcel(filteredRecords, activeTab.toLowerCase())}
              className="px-2.5 py-1.5 text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg cursor-pointer flex items-center gap-1.5 transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={() => exportGateRecordsCsv(filteredRecords, activeTab.toLowerCase())}
              className="px-2.5 py-1.5 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg cursor-pointer flex items-center gap-1.5 transition-colors"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportGateRecordsPdf(
                  filteredRecords,
                  `Bally Jute Mill — ${tabs.find((t) => t.id === activeTab)?.label || "Gate Report"}`
                )
              }
              className="px-2.5 py-1.5 text-xs font-bold bg-[#FDE7E6] hover:bg-[#FBCFCB] text-[#D94B5A] border border-[#FBCFCB] rounded-lg cursor-pointer flex items-center gap-1.5 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
          </div>
        </div>

        {/* Secondary Filter Controls */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1 text-slate-500 font-semibold mr-1">
            <Filter className="w-3.5 h-3.5" />
            <span>Filters:</span>
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value as MaterialCategory | "ALL");
              setPage(1);
            }}
            className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#D94B5A]"
            aria-label="Filter by material category"
          >
            <option value="ALL">All Material Categories</option>
            <option value="Raw Jute">Raw Jute</option>
            <option value="Finished Goods">Finished Goods</option>
            <option value="Store Materials">Store Materials</option>
            <option value="Other Vehicles">Other Vehicles</option>
          </select>

          <select
            value={deptFilter}
            onChange={(e) => {
              setDeptFilter(e.target.value as DepartmentType | "ALL");
              setPage(1);
            }}
            className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#D94B5A]"
            aria-label="Filter by department"
          >
            <option value="ALL">All Departments</option>
            <option value="Jute">Jute</option>
            <option value="Finish Good">Finish Good</option>
            <option value="Store">Store</option>
            <option value="Other">Other</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#D94B5A] max-w-[210px]"
            aria-label="Filter by operational waiting status"
          >
            <option value="ALL">All Waiting / Operational Statuses</option>
            {uniqueWaitingReasons.map((reason) => (
              <option key={reason} value={reason}>
                {reason}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
            <span className="text-[11px] text-slate-500">From:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="bg-transparent text-xs text-slate-800 outline-none"
              aria-label="Entry date from"
            />
            <span className="text-[11px] text-slate-500">To:</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="bg-transparent text-xs text-slate-800 outline-none"
              aria-label="Entry date to"
            />
          </div>

          <label className="flex items-center gap-1.5 px-2.5 py-1.5 bg-rose-50/70 border border-rose-200 rounded-lg cursor-pointer text-rose-800 font-semibold">
            <input
              type="checkbox"
              checked={onlyOverdue}
              onChange={(e) => {
                setOnlyOverdue(e.target.checked);
                setPage(1);
              }}
              className="accent-[#D94B5A]"
            />
            <span>Overdue Only</span>
          </label>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="px-2.5 py-1.5 text-xs font-bold text-[#D94B5A] hover:bg-[#FDE7E6] rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filters</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Sticky Header Table */}
      <div className="overflow-x-auto max-h-[600px]">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-[#FDF6F6] border-b border-[#F4C8C6] text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
            <tr>
              <th className="py-2.5 px-3 w-10">#</th>
              <th className="py-2.5 px-3">Lorry No</th>
              <th className="py-2.5 px-3">Gate Pass No</th>
              <th className="py-2.5 px-3">Material Category</th>
              <th className="py-2.5 px-3">Party / Broker</th>
              <th className="py-2.5 px-3">Entry Date & Time</th>
              <th className="py-2.5 px-3">Current Stage</th>
              <th className="py-2.5 px-3">Time Inside Mill</th>
              <th className="py-2.5 px-3">Next Required Action</th>
              <th className="py-2.5 px-3">Vehicle Status</th>
              {showWeightCols && (
                <>
                  <th className="py-2.5 px-3 text-right">Challan</th>
                  <th className="py-2.5 px-3 text-right">Gross (KG)</th>
                  <th className="py-2.5 px-3 text-right">Tare (KG)</th>
                  <th className="py-2.5 px-3 text-right">Net (KG)</th>
                </>
              )}
              <th className="py-2.5 px-3 text-right">Actions</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {paginatedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={showWeightCols ? 15 : 11}
                  className="py-10 px-4 text-center text-slate-500 text-xs"
                >
                  No vehicle records match the current tab and filter criteria.
                </td>
              </tr>
            ) : (
              paginatedRows.map((row, idx) => {
                const serialNo = (safePage - 1) * pageSize + idx + 1;
                const isExpanded = Boolean(expandedIds[row.id]);
                const bestGross = row.electricGrossWeight || row.millGrossWeight || row.gateGrossWeight || 0;
                const bestTare = row.electricTareWeight || row.millTareWeight || row.gateTareWeight || 0;

                const canGateExit =
                  (currentUserRole === "SUPER_ADMIN" || currentUserRole === "MAIN_GATE") &&
                  row.classification !== "COMPLETED_VISIT" &&
                  row.status === "READY_FOR_GATE_EXIT" &&
                  Boolean(onGateExit);

                const canDeptApprove =
                  (currentUserRole === "SUPER_ADMIN" || currentUserRole === "STORE_DEPT") &&
                  (row.status === "STORE_PENDING" ||
                    row.status === "FINISH_GOOD_PENDING" ||
                    row.status === "OTHER_PENDING") &&
                  Boolean(onDeptApprove);

                return (
                  <React.Fragment key={row.id}>
                    <tr
                      className={`hover:bg-[#FDF6F6]/80 transition-colors ${
                        row.isOverdue ? "bg-rose-50/40" : ""
                      }`}
                    >
                      <td className="py-2.5 px-3 text-slate-500 font-mono tabular-nums">
                        <button
                          type="button"
                          onClick={() => toggleExpand(row.id)}
                          className="flex items-center gap-1 cursor-pointer hover:text-[#D94B5A]"
                          title="Expand details"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                          <span>{serialNo}</span>
                        </button>
                      </td>

                      <td className="py-2.5 px-3 font-extrabold text-slate-900 whitespace-nowrap tabular-nums">
                        <div>{row.lorryNo}</div>
                        {row.hasSubsequentLorryVisit && (
                          <span className="text-[10px] font-medium text-amber-700">
                            Repeat lorry · newer visit exists
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 font-mono text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                        {row.gatePassNo}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{row.materialCategory}</div>
                        {row.rawDescription &&
                          row.rawDescription.toLowerCase() !== row.materialCategory.toLowerCase() && (
                            <div className="text-[10px] text-slate-500 truncate max-w-[140px]">
                              {row.rawDescription}
                            </div>
                          )}
                      </td>

                      <td className="py-2.5 px-3 text-slate-700 max-w-[150px] truncate">
                        {row.partyDisplay}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{row.entryDateDisplay}</div>
                        <div className="text-[11px] text-slate-500">{row.entryTimeDisplay}</div>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-800">{row.currentStageLabel}</div>
                        <div className="text-[10px] text-slate-500">{row.responsibleDept}</div>
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div
                          className={`font-bold tabular-nums ${
                            row.isOverdue
                              ? "text-rose-700"
                              : !row.hasValidEntryTimestamp
                              ? "text-amber-700"
                              : "text-slate-900"
                          }`}
                        >
                          {row.durationInsideText}
                        </div>
                        {row.isOverdue && (
                          <span className="text-[10px] font-bold uppercase text-rose-700">
                            Overdue
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-slate-700 max-w-[190px]">
                        {row.nextRequiredAction}
                      </td>

                      <td className="py-2.5 px-3">
                        <div
                          className={`font-semibold text-[11px] ${
                            row.classification === "COMPLETED_VISIT"
                              ? "text-emerald-700"
                              : row.classification === "REQUIRES_VERIFICATION"
                              ? "text-rose-700"
                              : row.classification === "HISTORICAL_INCOMPLETE"
                              ? "text-amber-800"
                              : "text-slate-800"
                          }`}
                        >
                          {row.waitingReason}
                        </div>
                        <div className="text-[10px] text-slate-500 flex items-center gap-1">
                          {row.reviewReasons.length > 0 && (
                            <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                          )}
                          <span>{row.classificationLabel}</span>
                        </div>
                      </td>

                      {showWeightCols && (
                        <>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                            {row.chalanNo || "—"}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                            {bestGross > 0 ? bestGross.toLocaleString() : "—"}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                            {bestTare > 0 ? bestTare.toLocaleString() : "—"}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-900">
                            {row.finalNetWeight && row.finalNetWeight > 0
                              ? row.finalNetWeight.toLocaleString()
                              : "—"}
                          </td>
                        </>
                      )}

                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onViewHistory(row)}
                            className="px-2 py-1 text-[11px] font-bold text-[#D94B5A] bg-[#FDE7E6] hover:bg-[#FBCFCB] border border-[#FBCFCB] rounded cursor-pointer flex items-center gap-1 transition-colors"
                          >
                            <Eye className="w-3 h-3" />
                            <span>History</span>
                          </button>

                          {canGateExit && onGateExit && (
                            <button
                              type="button"
                              onClick={() => onGateExit(row)}
                              className="px-2 py-1 text-[11px] font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer flex items-center gap-1 transition-colors"
                              title="Mark Vehicle Gate Out Exit"
                            >
                              <LogOut className="w-3 h-3" />
                              <span>Exit</span>
                            </button>
                          )}

                          {canDeptApprove && onDeptApprove && (
                            <button
                              type="button"
                              onClick={() => onDeptApprove(row)}
                              className="px-2 py-1 text-[11px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded cursor-pointer flex items-center gap-1 transition-colors"
                              title="Approve Department Clearance"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Clear</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onPrintSlip(row)}
                            className="p-1 text-slate-500 hover:text-[#D94B5A] rounded cursor-pointer"
                            title="Thermal Slip / PDF"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-slate-50/90">
                        <td colSpan={showWeightCols ? 15 : 11} className="px-6 py-3">
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-[11px]">
                            <div>
                              <span className="text-slate-500 block">Challan No</span>
                              <strong className="text-slate-900">{row.chalanNo || "Not Recorded"}</strong>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Mill Weights (G / T)</span>
                              <strong className="text-slate-900 tabular-nums">
                                {(row.millGrossWeight || 0).toLocaleString()} /{" "}
                                {(row.millTareWeight || 0).toLocaleString()} kg
                              </strong>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Electric Weights (G / T)</span>
                              <strong className="text-slate-900 tabular-nums">
                                {(row.electricGrossWeight || 0).toLocaleString()} /{" "}
                                {(row.electricTareWeight || 0).toLocaleString()} kg
                              </strong>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Gate Exit (IST)</span>
                              <strong className="text-slate-900">
                                {row.exitDateDisplay} {row.exitTimeDisplay}
                              </strong>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Remarks / Audit</span>
                              <span className="text-slate-800">
                                {row.outRemarks || row.remarks || row.classificationReason}
                              </span>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="px-4 py-2.5 bg-[#FDF6F6] border-t border-[#F4C8C6] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div>
          Showing{" "}
          <strong className="text-slate-900 tabular-nums">
            {filteredRecords.length === 0 ? 0 : (safePage - 1) * pageSize + 1}
          </strong>{" "}
          –{" "}
          <strong className="text-slate-900 tabular-nums">
            {Math.min(safePage * pageSize, filteredRecords.length)}
          </strong>{" "}
          of <strong className="text-slate-900 tabular-nums">{filteredRecords.length}</strong> records
        </div>

        <div className="flex items-center gap-2">
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="bg-white border border-slate-200 rounded px-2 py-1 text-xs text-slate-800 outline-none"
            aria-label="Rows per page"
          >
            <option value={25}>25 / page</option>
            <option value={50}>50 / page</option>
            <option value={100}>100 / page</option>
          </select>

          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-2.5 py-1 bg-white border border-slate-200 rounded text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            Prev
          </button>
          <span className="font-mono text-xs font-semibold tabular-nums">
            {safePage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-2.5 py-1 bg-white border border-slate-200 rounded text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
};
