import React from "react";
import {
  ShieldCheck,
  Scale,
  Package,
  CheckSquare,
  Building,
  LogOut,
  ArrowRight,
  Clock,
  AlertTriangle,
} from "lucide-react";
import { FlowStageKey, FlowStageMetric } from "../../types/lorryDispatch.types";

interface GateMovementFlowProps {
  stages: FlowStageMetric[];
  selectedStage: FlowStageKey | "ALL";
  onSelectStage: (stage: FlowStageKey | "ALL") => void;
}

const STAGE_ICONS: Record<FlowStageKey, React.ReactNode> = {
  GATE_ENTRY: <ShieldCheck className="w-4 h-4" />,
  INITIAL_WEIGHMENT: <Scale className="w-4 h-4" />,
  LOADING_UNLOADING: <Package className="w-4 h-4" />,
  FINAL_WEIGHMENT: <Scale className="w-4 h-4" />,
  DEPT_CLEARANCE: <Building className="w-4 h-4" />,
  GATE_EXIT: <LogOut className="w-4 h-4" />,
};

export const GateMovementFlow: React.FC<GateMovementFlowProps> = ({
  stages,
  selectedStage,
  onSelectStage,
}) => {
  return (
    <div className="bg-white border border-[#F4C8C6] rounded-xl p-4 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
            Interactive Vehicle Movement Flow
          </h3>
          <p className="text-[11px] text-slate-600">
            Click any stage below to filter the live vehicle tracking table. Workflows adjust by material category (Raw Jute, Finished Goods, Store Materials, Other).
          </p>
        </div>

        {selectedStage !== "ALL" && (
          <button
            type="button"
            onClick={() => onSelectStage("ALL")}
            className="px-2.5 py-1 text-[11px] font-bold text-[#D94B5A] bg-[#FDE7E6] border border-[#FBCFCB] rounded-lg hover:bg-[#FBCFCB] cursor-pointer transition-colors"
          >
            Clear Stage Filter
          </button>
        )}
      </div>

      {/* Category Flow Quick Legend */}
      <div className="bg-[#FDF6F6] border border-[#F4C8C6]/70 rounded-lg px-3 py-2 text-[11px] text-slate-700 flex flex-wrap items-center gap-x-4 gap-y-1">
        <span>
          <strong className="text-[#D94B5A]">Raw Jute:</strong> Gate Entry → Mill/Elec Gross → Unloading → Mill/Elec Tare → Exit
        </span>
        <span className="text-slate-300">|</span>
        <span>
          <strong className="text-indigo-700">Finished Goods:</strong> Gate Entry → Initial Tare → Loading → Final Gross → Dispatch Exit
        </span>
        <span className="text-slate-300">|</span>
        <span>
          <strong className="text-amber-700">Store / Other:</strong> Gate Entry → Dept Verification / Unloading → Exit
        </span>
      </div>

      {/* 6 Interactive Stage Nodes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
        {stages.map((stage, idx) => {
          const isSelected = selectedStage === stage.stageKey;
          const hasDelayed = stage.delayedCount > 0;
          return (
            <div key={stage.stageKey} className="relative flex items-stretch">
              <button
                type="button"
                onClick={() =>
                  onSelectStage(isSelected ? "ALL" : stage.stageKey)
                }
                className={`w-full text-left rounded-xl p-3 border transition-all cursor-pointer flex flex-col justify-between ${
                  isSelected
                    ? "bg-[#FDE7E6] border-[#D94B5A] ring-2 ring-[#D94B5A]/20 shadow-sm"
                    : hasDelayed
                    ? "bg-rose-50/40 border-rose-200 hover:border-[#D94B5A]"
                    : "bg-slate-50/70 border-slate-200 hover:border-[#D94B5A]"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5 mb-1.5">
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center ${
                        isSelected
                          ? "bg-[#D94B5A] text-white"
                          : "bg-white border border-slate-200 text-[#D94B5A]"
                      }`}
                    >
                      {STAGE_ICONS[stage.stageKey]}
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Step {idx + 1}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-slate-900 leading-tight">
                    {stage.title}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                    {stage.subtitle}
                  </div>
                </div>

                <div className="mt-3 pt-2 border-t border-slate-200/80 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">Active / Waiting:</span>
                    <strong className="tabular-nums text-slate-900">{stage.waitingCount}</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 text-rose-500" />
                      Delayed:
                    </span>
                    <strong
                      className={`tabular-nums ${
                        stage.delayedCount > 0 ? "text-rose-700" : "text-slate-500"
                      }`}
                    >
                      {stage.delayedCount}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 flex items-center gap-1">
                      <CheckSquare className="w-3 h-3 text-emerald-600" />
                      Cleared:
                    </span>
                    <strong className="tabular-nums text-emerald-700">
                      {stage.completedCount}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500 pt-0.5">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Avg Wait:
                    </span>
                    <span className="font-semibold text-slate-700 tabular-nums">
                      {stage.avgWaitingText}
                    </span>
                  </div>
                </div>
              </button>

              {idx < stages.length - 1 && (
                <div className="hidden lg:flex items-center justify-center -mr-2.5 ml-0.5 z-10 pointer-events-none text-slate-300">
                  <ArrowRight className="w-3.5 h-3.5" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
