import React, { useMemo, useState } from "react";
import {
  X,
  Clock,
  CheckCircle2,
  AlertTriangle,
  FileDown,
  Truck,
  History,
  ShieldCheck,
  AlertOctagon,
  MinusCircle,
} from "lucide-react";
import { EnrichedLorryRecord, GateTimelineStep, UserRole } from "../../types/lorryDispatch.types";
import { getVehiclePreviousVisits } from "../../services/gate/gateLifecycleEngine";

interface VehicleHistoryModalProps {
  isOpen: boolean;
  record: EnrichedLorryRecord | null;
  allRecords: EnrichedLorryRecord[];
  currentUserRole: UserRole;
  onClose: () => void;
  onSelectVisit: (visit: EnrichedLorryRecord) => void;
  onPrintThermalSlip: (visit: EnrichedLorryRecord) => void;
  onGateExit?: (visit: EnrichedLorryRecord) => void;
  onReconcileHistorical?: (visit: EnrichedLorryRecord, reason: string) => void;
}

const STEP_STATUS_STYLES: Record<GateTimelineStep["status"], string> = {
  Completed: "bg-emerald-50 text-emerald-800 border-emerald-200",
  Current: "bg-amber-50 text-amber-800 border-amber-300",
  Pending: "bg-slate-50 text-slate-700 border-slate-200",
  "Not Applicable": "bg-slate-50 text-slate-400 border-slate-200",
  "Not Recorded": "bg-rose-50/70 text-rose-800 border-rose-200",
};

export const VehicleHistoryModal: React.FC<VehicleHistoryModalProps> = ({
  isOpen,
  record,
  allRecords,
  currentUserRole,
  onClose,
  onSelectVisit,
  onPrintThermalSlip,
  onGateExit,
  onReconcileHistorical,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<"timeline" | "visits">("timeline");
  const [reconcileNote, setReconcileNote] = useState("");
  const [showReconcileBox, setShowReconcileBox] = useState(false);

  const sameLorryVisits = useMemo(() => {
    if (!record) return [];
    return getVehiclePreviousVisits(allRecords, record);
  }, [allRecords, record]);

  if (!isOpen || !record) return null;

  const canMarkExit =
    (currentUserRole === "SUPER_ADMIN" || currentUserRole === "MAIN_GATE") &&
    record.classification !== "COMPLETED_VISIT" &&
    record.status === "READY_FOR_GATE_EXIT";

  const canReconcile =
    currentUserRole === "SUPER_ADMIN" &&
    (record.classification === "HISTORICAL_INCOMPLETE" || record.classification === "REQUIRES_VERIFICATION");

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end">
      <div className="w-full max-w-3xl bg-white h-full shadow-2xl border-l border-[#F4C8C6] flex flex-col">
        {/* Header */}
        <div className="bg-[#FDF6F6] border-b border-[#F4C8C6] px-5 py-4 flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Truck className="w-5 h-5 text-[#D94B5A]" />
              <h2 className="text-lg font-extrabold text-slate-900 tracking-tight tabular-nums">
                {record.lorryNo}
              </h2>
              <span className="text-xs font-mono font-semibold text-slate-700 bg-white border border-[#F4C8C6] px-2 py-0.5 rounded">
                {record.gatePassNo}
              </span>
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded border ${
                  record.classification === "COMPLETED_VISIT"
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : record.isOverdue
                    ? "bg-rose-50 text-rose-800 border-rose-300"
                    : record.classification === "VERIFIED_ACTIVE"
                    ? "bg-amber-50 text-amber-800 border-amber-200"
                    : "bg-slate-100 text-slate-700 border-slate-300"
                }`}
              >
                {record.classificationLabel}
              </span>
            </div>

            <div className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{record.materialCategory}</span>
              <span>·</span>
              <span>Party: <strong className="text-slate-800">{record.partyDisplay}</strong></span>
              {record.chalanNo && (
                <>
                  <span>·</span>
                  <span>Challan: <strong className="text-slate-800">{record.chalanNo}</strong></span>
                </>
              )}
              <span>·</span>
              <span>Total Visits by Lorry: <strong className="text-slate-900">{sameLorryVisits.length}</strong></span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-rose-100 cursor-pointer transition-colors"
            aria-label="Close vehicle history"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Key Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 px-5 py-3 bg-slate-50 border-b border-slate-200 text-xs">
          <div>
            <span className="text-[10px] font-bold uppercase text-slate-500 block">Entry (IST)</span>
            <strong className="text-slate-900 block">
              {record.entryDateDisplay}
            </strong>
            <span className="text-[11px] text-slate-600">{record.entryTimeDisplay}</span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase text-slate-500 block">Exit (IST)</span>
            <strong className="text-slate-900 block">{record.exitDateDisplay}</strong>
            <span className="text-[11px] text-slate-600">{record.exitTimeDisplay}</span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase text-slate-500 block">Time Inside Mill</span>
            <strong
              className={`block ${
                record.isOverdue ? "text-rose-700" : "text-slate-900"
              }`}
            >
              {record.durationInsideText}
            </strong>
            <span className="text-[11px] text-slate-600">{record.waitingReason}</span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase text-slate-500 block">Final Net Weight</span>
            <strong className="text-slate-900 block tabular-nums">
              {record.finalNetWeight && record.finalNetWeight > 0
                ? `${record.finalNetWeight.toLocaleString()} KG`
                : "Not Recorded"}
            </strong>
            <span className="text-[11px] text-slate-600">
              {record.rawDescription}
            </span>
          </div>
        </div>

        {/* Review Flags Alert (if historical incomplete or needs verification) */}
        {record.reviewReasons.length > 0 && (
          <div className="mx-5 mt-3 bg-amber-50 border border-amber-300 rounded-xl p-3 text-xs text-amber-900 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <strong className="block">Verification & Data Audit Notes</strong>
                  <ul className="list-disc list-inside text-[11px] text-amber-800 mt-0.5 space-y-0.5">
                    {record.reviewReasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {canReconcile && !showReconcileBox && (
                <button
                  type="button"
                  onClick={() => setShowReconcileBox(true)}
                  className="px-2.5 py-1 bg-amber-700 hover:bg-amber-800 text-white font-bold text-[11px] rounded-lg shrink-0 cursor-pointer"
                >
                  Admin Verify & Close
                </button>
              )}
            </div>

            {canReconcile && showReconcileBox && onReconcileHistorical && (
              <div className="pt-2 border-t border-amber-200 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={reconcileNote}
                  onChange={(e) => setReconcileNote(e.target.value)}
                  placeholder="Enter verification note (e.g., Confirmed physical exit with gate register)..."
                  className="flex-1 min-w-[200px] bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-amber-600"
                />
                <button
                  type="button"
                  onClick={() => {
                    onReconcileHistorical(
                      record,
                      reconcileNote.trim() || "Verified historical exit via Admin Audit"
                    );
                    setShowReconcileBox(false);
                    setReconcileNote("");
                  }}
                  className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-lg cursor-pointer"
                >
                  Confirm Closure
                </button>
                <button
                  type="button"
                  onClick={() => setShowReconcileBox(false)}
                  className="px-2.5 py-1.5 text-xs text-slate-700 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        {/* Sub-Tabs */}
        <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-4">
          <button
            type="button"
            onClick={() => setActiveSubTab("timeline")}
            className={`pb-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeSubTab === "timeline"
                ? "border-[#D94B5A] text-[#D94B5A]"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Visit Movement Timeline ({record.timeline.length} Steps)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab("visits")}
            className={`pb-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeSubTab === "visits"
                ? "border-[#D94B5A] text-[#D94B5A]"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Previous & Repeat Visits ({sameLorryVisits.length})</span>
          </button>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {activeSubTab === "timeline" ? (
            <div className="space-y-3">
              {record.timeline.map((step, index) => (
                <div
                  key={step.id}
                  className="border border-slate-200 rounded-xl p-3.5 bg-white hover:border-[#F4C8C6] transition-colors"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <span className="w-6 h-6 rounded-full bg-[#FDE7E6] text-[#D94B5A] text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        {index + 1}
                      </span>
                      <div>
                        <h4 className="text-xs font-bold text-slate-900">{step.operation}</h4>
                        <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-2 mt-0.5">
                          <span>Dept: <strong>{step.department}</strong></span>
                          <span>·</span>
                          <span>Operator: <strong>{step.operator}</strong></span>
                        </div>
                      </div>
                    </div>

                    <span
                      className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded border ${
                        STEP_STATUS_STYLES[step.status]
                      }`}
                    >
                      {step.status === "Completed" && <CheckCircle2 className="w-3 h-3 inline mr-1" />}
                      {step.status === "Not Recorded" && <AlertOctagon className="w-3 h-3 inline mr-1" />}
                      {step.status === "Not Applicable" && <MinusCircle className="w-3 h-3 inline mr-1" />}
                      {step.status}
                    </span>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-500 block">Date / Time</span>
                      <span className="font-semibold text-slate-800">
                        {step.dateDisplay === "Not Recorded"
                          ? "Not Recorded"
                          : `${step.dateDisplay}, ${step.timeDisplay}`}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Weights (KG)</span>
                      <span className="font-semibold text-slate-800 tabular-nums">
                        {step.grossKg
                          ? `Gross: ${step.grossKg.toLocaleString()}`
                          : step.tareKg
                          ? `Tare: ${step.tareKg.toLocaleString()}`
                          : step.netKg
                          ? `Net: ${step.netKg.toLocaleString()}`
                          : "—"}
                        {step.tareKg && step.netKg ? ` · Net: ${step.netKg.toLocaleString()}` : ""}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Elapsed / Wait</span>
                      <span className="font-semibold text-slate-800">{step.waitingDurationText}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Remarks</span>
                      <span className="text-slate-700">{step.remarks}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2.5">
              {sameLorryVisits.map((visit) => {
                const isCurrent = visit.id === record.id;
                return (
                  <button
                    key={visit.id}
                    type="button"
                    onClick={() => {
                      onSelectVisit(visit);
                      setActiveSubTab("timeline");
                    }}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                      isCurrent
                        ? "bg-[#FDE7E6]/60 border-[#D94B5A]"
                        : "bg-white border-slate-200 hover:border-[#D94B5A]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900">
                          {visit.gatePassNo}
                        </span>
                        {isCurrent && (
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 bg-[#D94B5A] text-white rounded">
                            Viewing
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                          visit.classification === "COMPLETED_VISIT"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-amber-50 text-amber-800 border-amber-200"
                        }`}
                      >
                        {visit.classificationLabel} · {visit.waitingReason}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2 text-[11px] text-slate-600">
                      <div>
                        <span className="text-slate-400 block">Entry</span>
                        <strong className="text-slate-800">
                          {visit.entryDateDisplay} {visit.entryTimeDisplay}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Exit</span>
                        <strong className="text-slate-800">
                          {visit.exitDateDisplay} {visit.exitTimeDisplay}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Duration</span>
                        <strong className="text-slate-800">{visit.durationInsideText}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Category / Net</span>
                        <strong className="text-slate-800 tabular-nums">
                          {visit.materialCategory}
                          {visit.finalNetWeight ? ` · ${visit.finalNetWeight.toLocaleString()} kg` : ""}
                        </strong>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="border-t border-slate-200 px-5 py-3 bg-[#FDF6F6] flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-slate-600 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#D94B5A]" />
            <span>
              {record.classification === "COMPLETED_VISIT"
                ? "Completed visit is locked against routine edits."
                : "Visit audit tracked by Gate Pass ID."}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {canMarkExit && onGateExit && (
              <button
                type="button"
                onClick={() => onGateExit(record)}
                className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-lg cursor-pointer transition-colors"
              >
                Mark Gate Out Exit
              </button>
            )}
            <button
              type="button"
              onClick={() => onPrintThermalSlip(record)}
              className="px-3.5 py-2 bg-[#D94B5A] hover:bg-[#B91C1C] text-white text-xs font-bold rounded-lg cursor-pointer flex items-center gap-1.5 transition-colors"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Thermal Receipt / PDF</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
