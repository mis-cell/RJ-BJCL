import React from "react";
import {
  Truck,
  Building2,
  Scale,
  Package,
  LogOut,
  CheckCircle2,
  AlertOctagon,
  ClipboardCheck,
} from "lucide-react";
import { FlowStageKey, GateFilterTab, GateKpiMetrics } from "../../types/lorryDispatch.types";

interface GateKpiGridProps {
  metrics: GateKpiMetrics;
  activeTab: GateFilterTab;
  activeStageFilter: FlowStageKey | "ALL";
  overdueThresholdHours: number;
  onSelectKpi: (tab: GateFilterTab, stageFilter?: FlowStageKey | "ALL") => void;
}

export const GateKpiGrid: React.FC<GateKpiGridProps> = ({
  metrics,
  activeTab,
  activeStageFilter,
  overdueThresholdHours,
  onSelectKpi,
}) => {
  const cards: Array<{
    id: string;
    title: string;
    value: number;
    description: string;
    icon: React.ReactNode;
    accentClass: string;
    borderClass: string;
    bgClass: string;
    isSelected: boolean;
    onClick: () => void;
  }> = [
    {
      id: "todays-entries",
      title: "Today's Vehicle Entries",
      value: metrics.todaysEntries,
      description: "Registered at Main Gate today (IST)",
      icon: <Truck className="w-4 h-4" />,
      accentClass: "text-[#D94B5A]",
      borderClass: "border-[#F4C8C6]",
      bgClass: "bg-[#FDE7E6]/60",
      isSelected: activeTab === "TODAYS_ENTRIES",
      onClick: () => onSelectKpi("TODAYS_ENTRIES", "ALL"),
    },
    {
      id: "inside-mill",
      title: "Vehicles Inside Mill",
      value: metrics.vehiclesInsideMill,
      description: "Verified active lorries currently inside",
      icon: <Building2 className="w-4 h-4" />,
      accentClass: "text-[#B91C1C]",
      borderClass: "border-[#F4C8C6]",
      bgClass: "bg-white",
      isSelected: activeTab === "LIVE_VEHICLES" && activeStageFilter === "ALL",
      onClick: () => onSelectKpi("LIVE_VEHICLES", "ALL"),
    },
    {
      id: "waiting-weighment",
      title: "Waiting for Weighment",
      value: metrics.waitingForWeighment,
      description: "Active vehicles pending Gross / Tare scale",
      icon: <Scale className="w-4 h-4" />,
      accentClass: "text-amber-700",
      borderClass: "border-amber-200",
      bgClass: "bg-amber-50/40",
      isSelected: activeTab === "WAITING_VEHICLES" && activeStageFilter === "INITIAL_WEIGHMENT",
      onClick: () => onSelectKpi("WAITING_VEHICLES", "INITIAL_WEIGHMENT"),
    },
    {
      id: "loading-unloading",
      title: "Loading / Unloading",
      value: metrics.loadingUnloading,
      description: "Currently at godown or dispatch bay",
      icon: <Package className="w-4 h-4" />,
      accentClass: "text-indigo-700",
      borderClass: "border-indigo-200",
      bgClass: "bg-indigo-50/40",
      isSelected: activeTab === "WAITING_VEHICLES" && activeStageFilter === "LOADING_UNLOADING",
      onClick: () => onSelectKpi("WAITING_VEHICLES", "LOADING_UNLOADING"),
    },
    {
      id: "ready-exit",
      title: "Ready for Exit",
      value: metrics.readyForExit,
      description: "Cleared by departments & weighbridges",
      icon: <LogOut className="w-4 h-4" />,
      accentClass: "text-teal-700",
      borderClass: "border-teal-200",
      bgClass: "bg-teal-50/40",
      isSelected: activeTab === "LIVE_VEHICLES" && activeStageFilter === "GATE_EXIT",
      onClick: () => onSelectKpi("LIVE_VEHICLES", "GATE_EXIT"),
    },
    {
      id: "todays-exits",
      title: "Today's Vehicle Exits",
      value: metrics.todaysExits,
      description: "Completed & checked out today (IST)",
      icon: <CheckCircle2 className="w-4 h-4" />,
      accentClass: "text-emerald-700",
      borderClass: "border-emerald-200",
      bgClass: "bg-emerald-50/40",
      isSelected: activeTab === "TODAYS_EXITS",
      onClick: () => onSelectKpi("TODAYS_EXITS", "ALL"),
    },
    {
      id: "overdue",
      title: "Overdue Vehicles",
      value: metrics.overdueVehicles,
      description: `Active inside > ${overdueThresholdHours}h threshold`,
      icon: <AlertOctagon className="w-4 h-4" />,
      accentClass: "text-rose-700",
      borderClass: "border-rose-300",
      bgClass: "bg-rose-50/60",
      isSelected: activeTab === "OVERDUE_VEHICLES",
      onClick: () => onSelectKpi("OVERDUE_VEHICLES", "ALL"),
    },
    {
      id: "requires-review",
      title: "Records Requiring Review",
      value: metrics.recordsRequiringReview,
      description: "Historical unclosed / missing timestamps",
      icon: <ClipboardCheck className="w-4 h-4" />,
      accentClass: "text-slate-700",
      borderClass: "border-slate-300",
      bgClass: "bg-slate-50",
      isSelected: activeTab === "REQUIRES_REVIEW",
      onClick: () => onSelectKpi("REQUIRES_REVIEW", "ALL"),
    },
  ];

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {cards.map((card) => (
        <button
          key={card.id}
          type="button"
          onClick={card.onClick}
          className={`text-left rounded-xl p-3.5 border transition-all cursor-pointer shadow-xs ${
            card.bgClass
          } ${
            card.isSelected
              ? "border-[#D94B5A] ring-2 ring-[#D94B5A]/25 shadow-sm"
              : `${card.borderClass} hover:border-[#D94B5A]/70`
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 leading-tight">
              {card.title}
            </span>
            <span className={`${card.accentClass} shrink-0`}>{card.icon}</span>
          </div>
          <div className={`text-2xl font-extrabold tabular-nums leading-none mb-1.5 ${card.accentClass}`}>
            {card.value.toLocaleString()}
          </div>
          <p className="text-[11px] text-slate-600 leading-snug">{card.description}</p>
        </button>
      ))}
    </div>
  );
};
