import React, { useMemo, useState } from "react";
import {
  Plus,
  QrCode,
  ShieldAlert,
  Users,
  X,
  AlertTriangle,
  CheckCircle2,
  LogOut,
  Truck,
} from "lucide-react";
import {
  DepartmentType,
  EnrichedLorryRecord,
  FlowStageKey,
  GateFilterTab,
  LorryRecord,
  MasterOptions,
  SystemSettings,
  UserRole,
} from "../types/lorryDispatch.types";
import {
  computeFlowStageMetrics,
  computeGateKpiMetrics,
  computeLatestActivity,
  DEFAULT_GATE_SETTINGS,
  enrichLorryRecords,
  normalizeLorryKey,
} from "../services/gate/gateLifecycleEngine";
import { getIstTodayYmd } from "../services/gate/gateDateTime";
import { GateLatestActivityStrip } from "./gate/GateLatestActivityStrip";
import { GateKpiGrid } from "./gate/GateKpiGrid";
import { GateMovementFlow } from "./gate/GateMovementFlow";
import { GateVehicleTrackingTable } from "./gate/GateVehicleTrackingTable";
import { VehicleHistoryModal } from "./gate/VehicleHistoryModal";

function safeStr(val: unknown, fallback = ""): string {
  if (val === null || val === undefined || val === "") return fallback;
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return String(val);
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    for (const key of ["name", "supp_name", "brok_name", "supplier_name", "broker_name"]) {
      if (typeof obj[key] === "string") return obj[key] as string;
    }
  }
  return fallback;
}

export interface GateEntryFormInput {
  lorryNo: string;
  driverPhone: string;
  driverName?: string;
  department: DepartmentType;
  broker: string;
  quality: string;
  mokam: string;
  marka: string;
  chalanNo?: string;
  quantity?: number;
  unit?: string;
}

interface MainGateSectionProps {
  lorries: LorryRecord[];
  masters: MasterOptions;
  currentUserRole?: UserRole;
  settings?: SystemSettings;
  onRegisterGateEntry: (formData: GateEntryFormInput) => void;
  onGateOutExit: (lorry: LorryRecord, outRemarks?: string) => void;
  onDepartmentApprove?: (lorryId: string) => void;
  onReconcileHistorical?: (lorry: LorryRecord, reason: string) => void;
  onSelectLorry: (lorry: LorryRecord) => void;
  triggerNotification: (
    title: string,
    message: string,
    targetRole: UserRole | "ALL",
    type?: "info" | "success" | "warning" | "alert",
    lorryNo?: string,
    gatePassNo?: string
  ) => void;
}

export default function MainGateSection({
  lorries,
  masters,
  currentUserRole = "MAIN_GATE",
  settings = DEFAULT_GATE_SETTINGS,
  onRegisterGateEntry,
  onGateOutExit,
  onDepartmentApprove,
  onReconcileHistorical,
  onSelectLorry,
  triggerNotification,
}: MainGateSectionProps) {
  const [activeTab, setActiveTab] = useState<GateFilterTab>("LIVE_VEHICLES");
  const [selectedStage, setSelectedStage] = useState<FlowStageKey | "ALL">("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [historyRecordId, setHistoryRecordId] = useState<string | null>(null);
  const [exitModalRecord, setExitModalRecord] = useState<EnrichedLorryRecord | null>(null);
  const [exitRemarksInput, setExitRemarksInput] = useState<string>("");

  const [activeModal, setActiveModal] = useState<"entry" | "qr" | "handover" | "incident" | null>(null);
  const [entryLorryInput, setEntryLorryInput] = useState<string>("");
  const [entryError, setEntryError] = useState<string>("");
  const [qrCodeInput, setQrCodeInput] = useState<string>("");
  const [qrError, setQrError] = useState<string>("");
  const [handoverNotes, setHandoverNotes] = useState<string>("");
  const [incidentData, setIncidentData] = useState({
    category: "Unscheduled Entry",
    severity: "Medium",
    details: "",
  });

  const [feedbackToast, setFeedbackToast] = useState<{
    message: string;
    tone: "success" | "warning" | "error";
  } | null>(null);

  const showFeedback = (message: string, tone: "success" | "warning" | "error" = "success") => {
    setFeedbackToast({ message, tone });
    setTimeout(() => {
      setFeedbackToast((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  };

  // Enrich all DB rows deterministically in IST
  const enrichedRecords = useMemo(
    () => enrichLorryRecords(lorries, settings),
    [lorries, settings]
  );

  const kpiMetrics = useMemo(
    () => computeGateKpiMetrics(enrichedRecords),
    [enrichedRecords]
  );

  const latestActivity = useMemo(
    () => computeLatestActivity(enrichedRecords),
    [enrichedRecords]
  );

  const flowStages = useMemo(
    () => computeFlowStageMetrics(enrichedRecords),
    [enrichedRecords]
  );

  const activeHistoryRecord = useMemo(() => {
    if (!historyRecordId) return null;
    return enrichedRecords.find((r) => r.id === historyRecordId) || null;
  }, [enrichedRecords, historyRecordId]);

  // Duplicate active entry check inside New Entry Modal
  const duplicateActiveMatch = useMemo(() => {
    const clean = normalizeLorryKey(entryLorryInput);
    if (clean.length < 4) return null;
    return (
      enrichedRecords.find(
        (r) => r.classification === "VERIFIED_ACTIVE" && normalizeLorryKey(r.lorryNo) === clean
      ) || null
    );
  }, [enrichedRecords, entryLorryInput]);

  const canRegisterEntry =
    currentUserRole === "SUPER_ADMIN" || currentUserRole === "MAIN_GATE";

  const handleSelectKpi = (tab: GateFilterTab, stageFilter: FlowStageKey | "ALL" = "ALL") => {
    setActiveTab(tab);
    setSelectedStage(stageFilter);
  };

  const handleConfirmGateExit = () => {
    if (!exitModalRecord) return;
    if (exitModalRecord.classification === "COMPLETED_VISIT") {
      showFeedback("This vehicle visit is already marked exited.", "warning");
      setExitModalRecord(null);
      return;
    }
    onGateOutExit(
      exitModalRecord,
      exitRemarksInput.trim() || "Lorry Out - Gate Security Clearance Completed"
    );
    showFeedback(`Gate Exit recorded for ${exitModalRecord.lorryNo} (${exitModalRecord.gatePassNo}).`);
    setExitModalRecord(null);
    setExitRemarksInput("");
  };

  return (
    <div className="space-y-4 text-slate-900">
      {/* Inline Operational Feedback Banner */}
      {feedbackToast && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 shadow-xs ${
            feedbackToast.tone === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : feedbackToast.tone === "warning"
              ? "bg-amber-50 border-amber-200 text-amber-900"
              : "bg-rose-50 border-rose-300 text-rose-900"
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedbackToast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackToast(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Gate Action Control Strip */}
      <div className="bg-white border border-[#F4C8C6] rounded-xl px-4 py-3 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900 tracking-tight">
            Main Gate Security & Vehicle Movement Control
          </h2>
          <p className="text-[11px] text-slate-600">
            IST Date: <strong className="text-slate-800">{getIstTodayYmd()}</strong> · Overdue Threshold:{" "}
            <strong className="text-slate-800">{settings.overdueThresholdHours}h</strong> · Active Role:{" "}
            <strong className="text-[#D94B5A]">{currentUserRole.replace(/_/g, " ")}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setQrCodeInput("");
              setQrError("");
              setActiveModal("qr");
            }}
            className="px-3 py-1.5 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg cursor-pointer flex items-center gap-1.5 transition-colors"
          >
            <QrCode className="w-3.5 h-3.5 text-[#D94B5A]" />
            <span>Find Gate Pass</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveModal("handover")}
            className="px-3 py-1.5 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg cursor-pointer flex items-center gap-1.5 transition-colors"
          >
            <Users className="w-3.5 h-3.5 text-slate-600" />
            <span>Shift Handover</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveModal("incident")}
            className="px-3 py-1.5 text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 rounded-lg cursor-pointer flex items-center gap-1.5 transition-colors"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Log Incident</span>
          </button>

          {canRegisterEntry && (
            <button
              type="button"
              onClick={() => {
                setEntryLorryInput("");
                setEntryError("");
                setActiveModal("entry");
              }}
              className="px-3.5 py-1.5 text-xs font-extrabold bg-[#D94B5A] hover:bg-[#B91C1C] text-white rounded-lg shadow-xs cursor-pointer flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Register Gate Entry</span>
            </button>
          )}
        </div>
      </div>

      {/* Latest Vehicle Activity & Classification Strip */}
      <GateLatestActivityStrip
        latestActivity={latestActivity}
        metrics={kpiMetrics}
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setSelectedStage("ALL");
        }}
        onInspectVehicle={(rec) => setHistoryRecordId(rec.id)}
      />

      {/* 8 Clickable KPI Cards */}
      <GateKpiGrid
        metrics={kpiMetrics}
        activeTab={activeTab}
        activeStageFilter={selectedStage}
        overdueThresholdHours={settings.overdueThresholdHours}
        onSelectKpi={handleSelectKpi}
      />

      {/* Interactive Vehicle Movement Flow */}
      <GateMovementFlow
        stages={flowStages}
        selectedStage={selectedStage}
        onSelectStage={(stage) => {
          setSelectedStage(stage);
          if (stage !== "ALL" && activeTab !== "LIVE_VEHICLES" && activeTab !== "WAITING_VEHICLES") {
            setActiveTab("LIVE_VEHICLES");
          }
        }}
      />

      {/* Advanced Live Vehicle Tracking Table */}
      <GateVehicleTrackingTable
        records={enrichedRecords}
        metrics={kpiMetrics}
        activeTab={activeTab}
        selectedStage={selectedStage}
        currentUserRole={currentUserRole}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setSelectedStage("ALL");
        }}
        onClearStageFilter={() => setSelectedStage("ALL")}
        onViewHistory={(rec) => setHistoryRecordId(rec.id)}
        onPrintSlip={(rec) => onSelectLorry(rec)}
        onGateExit={(rec) => {
          setExitRemarksInput("Lorry Out - Weight & Gate Clearance Verified");
          setExitModalRecord(rec);
        }}
        onDeptApprove={
          onDepartmentApprove
            ? (rec) => {
                onDepartmentApprove(rec.id);
                showFeedback(`Cleared ${rec.lorryNo} (${rec.gatePassNo}) for Main Gate Exit.`);
              }
            : undefined
        }
      />

      {/* Complete Vehicle Journey & History Side Drawer */}
      <VehicleHistoryModal
        isOpen={Boolean(activeHistoryRecord)}
        record={activeHistoryRecord}
        allRecords={enrichedRecords}
        currentUserRole={currentUserRole}
        onClose={() => setHistoryRecordId(null)}
        onSelectVisit={(visit) => setHistoryRecordId(visit.id)}
        onPrintThermalSlip={(visit) => onSelectLorry(visit)}
        onGateExit={(visit) => {
          setExitRemarksInput("Lorry Out - Weight & Gate Clearance Verified");
          setExitModalRecord(visit);
        }}
        onReconcileHistorical={
          onReconcileHistorical
            ? (visit, reason) => {
                onReconcileHistorical(visit, reason);
                showFeedback(`Verified and closed historical record ${visit.gatePassNo}.`);
              }
            : undefined
        }
      />

      {/* Gate Out Exit Confirmation Modal */}
      {exitModalRecord && (
        <div className="fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#F4C8C6] w-full max-w-md rounded-2xl shadow-2xl overflow-hidden">
            <div className="bg-[#FDF6F6] border-b border-[#F4C8C6] px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <LogOut className="w-4 h-4 text-emerald-700" />
                <h3 className="text-sm font-extrabold text-slate-900">Confirm Gate Out Exit</h3>
              </div>
              <button
                type="button"
                onClick={() => setExitModalRecord(null)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <strong className="text-sm text-slate-900">{exitModalRecord.lorryNo}</strong>
                  <span className="font-mono text-slate-700">{exitModalRecord.gatePassNo}</span>
                </div>
                <div className="text-slate-600">
                  {exitModalRecord.materialCategory} · Entered {exitModalRecord.entryDateDisplay}{" "}
                  {exitModalRecord.entryTimeDisplay}
                </div>
                <div className="text-slate-700">
                  Time Inside Mill: <strong>{exitModalRecord.durationInsideText}</strong>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase text-slate-600 block mb-1">
                  Exit Verification Remarks
                </label>
                <textarea
                  rows={2}
                  value={exitRemarksInput}
                  onChange={(e) => setExitRemarksInput(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-lg p-2.5 text-xs text-slate-900 outline-none focus:border-[#D94B5A]"
                  placeholder="Enter security seal / weight clearance remarks..."
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setExitModalRecord(null)}
                  className="px-3.5 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmGateExit}
                  className="px-4 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  Confirm Gate Exit
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 1. Register New Gate Entry Modal */}
      {activeModal === "entry" && (
        <div className="fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#F4C8C6] w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden text-slate-900">
            <div className="bg-[#FDF6F6] border-b border-[#F4C8C6] px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#D94B5A]" />
                <h3 className="text-sm font-extrabold text-slate-900">Register New Gate Entry</h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="p-1 hover:bg-rose-100 rounded-lg cursor-pointer text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setEntryError("");
                const form = e.currentTarget;
                const lorryNo = entryLorryInput.trim().toUpperCase();
                if (!lorryNo) {
                  setEntryError("Lorry number is required.");
                  return;
                }
                if (duplicateActiveMatch) {
                  setEntryError(
                    `Active visit already open for ${duplicateActiveMatch.lorryNo} (${duplicateActiveMatch.gatePassNo}). Close or verify prior visit before creating a duplicate.`
                  );
                  return;
                }
                onRegisterGateEntry({
                  lorryNo,
                  driverPhone: (form.elements.namedItem("driverPhone") as HTMLInputElement).value.trim(),
                  driverName: (form.elements.namedItem("driverName") as HTMLInputElement).value.trim(),
                  department: (form.elements.namedItem("department") as HTMLSelectElement).value as DepartmentType,
                  broker: (form.elements.namedItem("broker") as HTMLInputElement).value.trim(),
                  quality: (form.elements.namedItem("quality") as HTMLInputElement).value.trim(),
                  mokam: (form.elements.namedItem("mokam") as HTMLInputElement).value.trim(),
                  marka: (form.elements.namedItem("marka") as HTMLInputElement).value.trim(),
                  chalanNo: (form.elements.namedItem("chalanNo") as HTMLInputElement).value.trim(),
                  quantity: Number((form.elements.namedItem("quantity") as HTMLInputElement).value || 0),
                  unit: (form.elements.namedItem("unit") as HTMLSelectElement).value,
                });
                showFeedback(`Gate Entry registered for Lorry ${lorryNo}.`);
                setActiveModal(null);
              }}
              className="p-5 space-y-3 text-xs"
            >
              {entryError && (
                <div className="bg-rose-50 border border-rose-300 text-rose-800 px-3 py-2 rounded-lg font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{entryError}</span>
                </div>
              )}

              {duplicateActiveMatch && !entryError && (
                <div className="bg-amber-50 border border-amber-300 text-amber-900 px-3 py-2 rounded-lg flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    Notice: <strong>{duplicateActiveMatch.lorryNo}</strong> currently has an active pass{" "}
                    <strong className="font-mono">{duplicateActiveMatch.gatePassNo}</strong> (
                    {duplicateActiveMatch.waitingReason}).
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="entry_lorryNo" className="text-[11px] font-bold text-slate-700 block mb-1">
                    Lorry Number *
                  </label>
                  <input
                    id="entry_lorryNo"
                    required
                    name="lorryNo"
                    value={entryLorryInput}
                    onChange={(e) => setEntryLorryInput(e.target.value.toUpperCase())}
                    placeholder="WB-26-AY-4444"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold outline-none focus:border-[#D94B5A]"
                  />
                </div>
                <div>
                  <label htmlFor="entry_department" className="text-[11px] font-bold text-slate-700 block mb-1">
                    Material Category / Dept *
                  </label>
                  <select
                    id="entry_department"
                    name="department"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-bold outline-none focus:border-[#D94B5A]"
                  >
                    <option value="Jute">Raw Jute (Jute)</option>
                    <option value="Finish Good">Finished Goods (Finish Good)</option>
                    <option value="Store">Store Materials (Store)</option>
                    <option value="Other">Other Vehicles (Other)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="entry_driverPhone" className="text-[11px] font-bold text-slate-700 block mb-1">
                    Driver Phone *
                  </label>
                  <input
                    id="entry_driverPhone"
                    required
                    name="driverPhone"
                    placeholder="+91 98300 00000"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono outline-none focus:border-[#D94B5A]"
                  />
                </div>
                <div>
                  <label htmlFor="entry_driverName" className="text-[11px] font-bold text-slate-700 block mb-1">
                    Driver Name
                  </label>
                  <input
                    id="entry_driverName"
                    name="driverName"
                    placeholder="Driver full name"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs outline-none focus:border-[#D94B5A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="entry_broker" className="text-[11px] font-bold text-slate-700 block mb-1">
                    Party / Broker Name
                  </label>
                  <input
                    id="entry_broker"
                    name="broker"
                    list="broker-options"
                    autoComplete="off"
                    placeholder="Select or type Party / Broker..."
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs outline-none focus:border-[#D94B5A]"
                  />
                  <datalist id="broker-options">
                    {masters.brokers.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </datalist>
                </div>

                <div>
                  <label htmlFor="entry_quality" className="text-[11px] font-bold text-slate-700 block mb-1">
                    Description / Quality
                  </label>
                  <input
                    id="entry_quality"
                    name="quality"
                    list="quality-options"
                    autoComplete="off"
                    placeholder="Raw Jute / Finish Good / Store..."
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs outline-none focus:border-[#D94B5A]"
                  />
                  <datalist id="quality-options">
                    {masters.qualities.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="entry_chalanNo" className="text-[11px] font-bold text-slate-700 block mb-1">
                    Challan No
                  </label>
                  <input
                    id="entry_chalanNo"
                    name="chalanNo"
                    placeholder="CH-001"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono outline-none focus:border-[#D94B5A]"
                  />
                </div>
                <div>
                  <label htmlFor="entry_quantity" className="text-[11px] font-bold text-slate-700 block mb-1">
                    Quantity
                  </label>
                  <input
                    id="entry_quantity"
                    name="quantity"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono outline-none focus:border-[#D94B5A]"
                  />
                </div>
                <div>
                  <label htmlFor="entry_unit" className="text-[11px] font-bold text-slate-700 block mb-1">
                    Unit
                  </label>
                  <select
                    id="entry_unit"
                    name="unit"
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-bold outline-none focus:border-[#D94B5A]"
                  >
                    <option value="BALES">BALES</option>
                    <option value="BAGS">BAGS</option>
                    <option value="MT">MT</option>
                    <option value="KGS">KGS</option>
                    <option value="NOS">NOS</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="entry_mokam" className="text-[11px] font-bold text-slate-700 block mb-1">
                    Mokam / Origin
                  </label>
                  <input
                    id="entry_mokam"
                    name="mokam"
                    list="mokam-options"
                    autoComplete="off"
                    placeholder="Type or select Mokam..."
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs outline-none focus:border-[#D94B5A]"
                  />
                  <datalist id="mokam-options">
                    {masters.mokams.map((m, idx) => {
                      const val = safeStr(m);
                      return (
                        <option key={val + idx} value={val}>
                          {val}
                        </option>
                      );
                    })}
                  </datalist>
                </div>
                <div>
                  <label htmlFor="entry_marka" className="text-[11px] font-bold text-slate-700 block mb-1">
                    Marka
                  </label>
                  <input
                    id="entry_marka"
                    name="marka"
                    list="marka-options"
                    autoComplete="off"
                    placeholder="Type or select Marka..."
                    className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs outline-none focus:border-[#D94B5A]"
                  />
                  <datalist id="marka-options">
                    {masters.markas.map((mk, idx) => {
                      const val = safeStr(mk);
                      return (
                        <option key={val + idx} value={val}>
                          {val}
                        </option>
                      );
                    })}
                  </datalist>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#D94B5A] hover:bg-[#B91C1C] text-white font-extrabold text-xs rounded-lg cursor-pointer shadow-xs"
                >
                  Submit & Issue Gate Pass
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Gate Pass Lookup Modal */}
      {activeModal === "qr" && (
        <div className="fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#F4C8C6] w-full max-w-sm p-6 rounded-2xl shadow-2xl space-y-4 text-center">
            <QrCode className="w-10 h-10 text-[#D94B5A] mx-auto" />
            <h3 className="text-sm font-extrabold text-slate-900">Gate Pass / Lorry Lookup</h3>
            <p className="text-xs text-slate-600">
              Scan or enter a Gate Pass number or Lorry No to view full vehicle journey:
            </p>
            <input
              type="text"
              value={qrCodeInput}
              onChange={(e) => {
                setQrCodeInput(e.target.value);
                setQrError("");
              }}
              placeholder="e.g. JUTE-20260930-1290"
              className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5 text-xs text-center font-mono font-bold outline-none focus:border-[#D94B5A]"
            />
            {qrError && <p className="text-xs font-semibold text-rose-700">{qrError}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const needle = qrCodeInput.toLowerCase().trim();
                  const found = enrichedRecords.find(
                    (l) =>
                      l.gatePassNo.toLowerCase().includes(needle) ||
                      normalizeLorryKey(l.lorryNo).includes(normalizeLorryKey(needle))
                  );
                  if (found) {
                    setHistoryRecordId(found.id);
                    setActiveModal(null);
                  } else {
                    setQrError("No matching Gate Pass or Lorry found.");
                  }
                }}
                className="flex-1 py-2 bg-[#D94B5A] hover:bg-[#B91C1C] text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                Inspect History
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Shift Handover Modal */}
      {activeModal === "handover" && (
        <div className="fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#F4C8C6] w-full max-w-md p-6 rounded-2xl shadow-2xl space-y-4">
            <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-200 pb-2">
              Shift Handover Logbook Notes
            </h3>
            <p className="text-xs text-slate-600">
              Record operational handover notes for the incoming Main Gate operator:
            </p>
            <textarea
              rows={4}
              value={handoverNotes}
              onChange={(e) => setHandoverNotes(e.target.value)}
              placeholder="e.g., WB51C1339 pending tare check at Electric Weighbridge."
              className="w-full bg-slate-50 border border-slate-300 rounded-lg p-3 text-xs outline-none focus:border-[#D94B5A]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="flex-1 py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!handoverNotes.trim()) return;
                  triggerNotification("Shift Handover Logged", handoverNotes.trim(), "ALL", "info");
                  showFeedback("Shift handover note logged to operator alerts.");
                  setHandoverNotes("");
                  setActiveModal(null);
                }}
                className="flex-1 py-2 bg-[#D94B5A] text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                Save Handover
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Security Incident Report Modal */}
      {activeModal === "incident" && (
        <div className="fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-rose-300 w-full max-w-md p-6 rounded-2xl shadow-2xl space-y-4">
            <div className="flex items-center gap-2 border-b border-rose-200 pb-2 text-rose-900">
              <ShieldAlert className="w-5 h-5 text-rose-700" />
              <h3 className="text-sm font-extrabold">Log Gate Security Incident</h3>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Category</label>
                <select
                  value={incidentData.category}
                  onChange={(e) => setIncidentData({ ...incidentData, category: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-semibold"
                >
                  <option value="Unscheduled Entry">Unscheduled Entry</option>
                  <option value="Seal Tampering">Seal Tampering</option>
                  <option value="Driver Discrepancy">Driver Discrepancy</option>
                  <option value="Weight Discrepancy">Weight Discrepancy &gt; 500kg</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Severity</label>
                <select
                  value={incidentData.severity}
                  onChange={(e) => setIncidentData({ ...incidentData, severity: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 font-semibold"
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High (Alert Admin)">High (Alert Admin)</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Details Description</label>
                <textarea
                  rows={3}
                  value={incidentData.details}
                  onChange={(e) => setIncidentData({ ...incidentData, details: e.target.value })}
                  placeholder="Describe incident details..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2.5"
                />
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="flex-1 py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerNotification(
                    "SECURITY INCIDENT ALERT",
                    `${incidentData.category} (${incidentData.severity}): ${incidentData.details || "Reported by Main Gate"}`,
                    "SUPER_ADMIN",
                    "alert"
                  );
                  showFeedback("Security incident reported to Admin.", "warning");
                  setIncidentData({ category: "Unscheduled Entry", severity: "Medium", details: "" });
                  setActiveModal(null);
                }}
                className="flex-1 py-2 bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                Submit Incident
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
