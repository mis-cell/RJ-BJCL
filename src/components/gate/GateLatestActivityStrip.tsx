import React from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Activity,
  ChevronRight,
  ShieldCheck,
  AlertTriangle,
  Archive,
  CheckCircle2,
} from "lucide-react";
import {
  EnrichedLorryRecord,
  GateFilterTab,
  GateKpiMetrics,
  LatestVehicleActivitySummary,
} from "../../types/lorryDispatch.types";

interface GateLatestActivityStripProps {
  latestActivity: LatestVehicleActivitySummary;
  metrics: GateKpiMetrics;
  activeTab: GateFilterTab;
  onSelectTab: (tab: GateFilterTab) => void;
  onInspectVehicle: (record: EnrichedLorryRecord) => void;
}

export const GateLatestActivityStrip: React.FC<GateLatestActivityStripProps> = ({
  latestActivity,
  metrics,
  activeTab,
  onSelectTab,
  onInspectVehicle,
}) => {
  const { latestEntry, latestExit, latestOperation } = latestActivity;
  const { classificationBreakdown } = metrics;

  return (
    <div className="space-y-3">
      {/* Classification Summary Strip (Replaces legacy "Pending Queue 354" confusion) */}
      <div className="bg-white border border-[#F4C8C6] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#D94B5A]" />
          <span className="text-xs font-bold uppercase tracking-wider text-[#1E293B]">
            Vehicles Inside Mill – Live Status Classification
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <button
            type="button"
            onClick={() => onSelectTab("LIVE_VEHICLES")}
            className={`flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === "LIVE_VEHICLES" ? "font-bold text-[#D94B5A]" : "text-slate-700 hover:text-[#D94B5A]"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Verified Active Inside:</span>
            <strong className="tabular-nums text-slate-900">{classificationBreakdown.verifiedActive}</strong>
          </button>

          <span className="text-slate-300">·</span>

          <button
            type="button"
            onClick={() => onSelectTab("VEHICLE_HISTORY")}
            className={`flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === "VEHICLE_HISTORY" ? "font-bold text-[#D94B5A]" : "text-slate-700 hover:text-[#D94B5A]"
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-slate-500" />
            <span>Completed Visits:</span>
            <strong className="tabular-nums text-slate-900">{classificationBreakdown.completedVisits}</strong>
          </button>

          <span className="text-slate-300">·</span>

          <button
            type="button"
            onClick={() => onSelectTab("REQUIRES_REVIEW")}
            className={`flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === "REQUIRES_REVIEW" ? "font-bold text-[#D94B5A]" : "text-slate-700 hover:text-[#D94B5A]"
            }`}
          >
            <Archive className="w-3.5 h-3.5 text-amber-600" />
            <span>Historical Incomplete:</span>
            <strong className="tabular-nums text-amber-700">{classificationBreakdown.historicalIncomplete}</strong>
          </button>

          <span className="text-slate-300">·</span>

          <button
            type="button"
            onClick={() => onSelectTab("REQUIRES_REVIEW")}
            className="flex items-center gap-1.5 text-slate-700 hover:text-[#D94B5A] cursor-pointer transition-colors"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
            <span>Needs Verification:</span>
            <strong className="tabular-nums text-rose-700">{classificationBreakdown.requiresVerification}</strong>
          </button>
        </div>
      </div>

      {/* 3 Latest Vehicle Activity Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* 1. Latest Vehicle Entry */}
        <div
          onClick={() => latestEntry && onInspectVehicle(latestEntry)}
          className={`bg-white border border-[#F4C8C6] rounded-xl p-3.5 shadow-xs transition-all ${
            latestEntry ? "cursor-pointer hover:border-[#D94B5A] hover:shadow-sm" : ""
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-[#FDE7E6] text-[#D94B5A] flex items-center justify-center">
                <ArrowDownLeft className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Latest Vehicle Entry
              </span>
            </div>
            {latestEntry && <ChevronRight className="w-4 h-4 text-slate-400" />}
          </div>

          {latestEntry ? (
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-base font-extrabold text-slate-900 tracking-tight tabular-nums">
                  {latestEntry.lorryNo}
                </span>
                <span className="text-[11px] font-semibold text-[#D94B5A]">
                  {latestEntry.materialCategory}
                </span>
              </div>
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-mono text-[11px] text-slate-800">{latestEntry.gatePassNo}</span>
                <span>·</span>
                <span>
                  {latestEntry.entryDateDisplay}, {latestEntry.entryTimeDisplay}
                </span>
              </div>
              <div className="text-[11px] text-slate-700 pt-1 border-t border-slate-100 flex items-center justify-between">
                <span>Stage: <strong className="text-slate-900">{latestEntry.currentStageLabel}</strong></span>
                <span className="text-[#D94B5A] font-semibold">Inspect →</span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-2">No valid vehicle entry timestamp recorded yet.</p>
          )}
        </div>

        {/* 2. Latest Vehicle Exit */}
        <div
          onClick={() => latestExit && onInspectVehicle(latestExit)}
          className={`bg-white border border-[#F4C8C6] rounded-xl p-3.5 shadow-xs transition-all ${
            latestExit ? "cursor-pointer hover:border-emerald-500 hover:shadow-sm" : ""
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <ArrowUpRight className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Latest Vehicle Exit
              </span>
            </div>
            {latestExit && <ChevronRight className="w-4 h-4 text-slate-400" />}
          </div>

          {latestExit ? (
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-base font-extrabold text-slate-900 tracking-tight tabular-nums">
                  {latestExit.lorryNo}
                </span>
                <span className="text-[11px] font-semibold text-emerald-700">Exited</span>
              </div>
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-mono text-[11px] text-slate-800">{latestExit.gatePassNo}</span>
                <span>·</span>
                <span>
                  {latestExit.exitDateDisplay}, {latestExit.exitTimeDisplay}
                </span>
              </div>
              <div className="text-[11px] text-slate-700 pt-1 border-t border-slate-100 flex items-center justify-between">
                <span>
                  Total Inside: <strong className="text-slate-900">{latestExit.durationInsideText}</strong>
                </span>
                <span className="text-emerald-700 font-semibold">Inspect →</span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-2">No vehicle exit recorded yet.</p>
          )}
        </div>

        {/* 3. Latest Operational Activity */}
        <div
          onClick={() => latestOperation && onInspectVehicle(latestOperation)}
          className={`bg-white border border-[#F4C8C6] rounded-xl p-3.5 shadow-xs transition-all ${
            latestOperation ? "cursor-pointer hover:border-amber-500 hover:shadow-sm" : ""
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
                <Activity className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Latest Operational Activity
              </span>
            </div>
            {latestOperation && <ChevronRight className="w-4 h-4 text-slate-400" />}
          </div>

          {latestOperation ? (
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-base font-extrabold text-slate-900 tracking-tight tabular-nums">
                  {latestOperation.lorryNo}
                </span>
                <span className="text-[11px] font-semibold text-amber-700">
                  {latestOperation.responsibleDept}
                </span>
              </div>
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <strong className="text-slate-800">{latestOperation.lastActivityLabel}</strong>
                <span>·</span>
                <span>
                  {latestOperation.lastActivityDateDisplay}, {latestOperation.lastActivityTimeDisplay}
                </span>
              </div>
              <div className="text-[11px] text-slate-700 pt-1 border-t border-slate-100 flex items-center justify-between gap-2">
                <span className="truncate">
                  Next: <strong className="text-slate-900">{latestOperation.nextRequiredAction}</strong>
                </span>
                <span className="text-amber-700 font-semibold shrink-0">Inspect →</span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-2">No operational activity recorded yet.</p>
          )}
        </div>
      </div>
    </div>
  );
};
