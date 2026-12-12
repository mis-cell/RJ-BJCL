import React, { useState, useEffect } from "react";
import { ShieldAlert, X, Loader2, History, RotateCcw, Save } from "lucide-react";
import { formatIndianCurrency } from "../../lib/utils";
import { formatDateDdMmYyyyHyphen } from "../settlement/settlementPrintHelpers";
import {
  TdsDeductRecord,
  correctTdsPaymentStatus,
  formatMonthKeyLabel,
} from "../../services/tdsService";

interface CorrectTdsStatusModalProps {
  entry: TdsDeductRecord | null;
  onClose: () => void;
  onSuccess: (updated: TdsDeductRecord) => void;
}

export const CorrectTdsStatusModal: React.FC<CorrectTdsStatusModalProps> = ({
  entry,
  onClose,
  onSuccess,
}) => {
  const [actionMode, setActionMode] = useState<"UPDATE_DETAILS" | "REVERT_TO_PENDING">(
    "UPDATE_DETAILS"
  );
  const [reason, setReason] = useState("");
  const [paymentDate, setPaymentDate] = useState("");
  const [paymentMode, setPaymentMode] = useState("EXTERNAL SOFTWARE");
  const [paymentRef, setPaymentRef] = useState("");
  const [challanNo, setChallanNo] = useState("");
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!entry) return;
    setActionMode("UPDATE_DETAILS");
    setReason("");
    setPaymentDate(entry.payment_date || new Date().toISOString().split("T")[0]);
    setPaymentMode(entry.payment_mode || "EXTERNAL SOFTWARE");
    setPaymentRef(entry.payment_reference || "");
    setChallanNo(entry.challan_no || "");
    setRemarks(entry.payment_remarks || "");
    setError("");
  }, [entry]);

  useEffect(() => {
    if (!entry) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [entry, onClose]);

  if (!entry) return null;

  const history = Array.isArray(entry.status_history) ? [...entry.status_history].reverse() : [];

  const handleSubmit = async () => {
    if (!reason.trim()) {
      setError("Correction Reason is mandatory for the accounting audit trail.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const updated = await correctTdsPaymentStatus(entry, {
        action: actionMode,
        reason: reason.trim(),
        payment_date: paymentDate,
        payment_mode: paymentMode,
        payment_reference: paymentRef.trim(),
        challan_no: challanNo.trim(),
        payment_remarks: remarks.trim(),
      });
      onSuccess(updated);
    } catch (err: any) {
      setError(err?.message || "Failed to save TDS status correction.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[245] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="correct-tds-status-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white border border-slate-300 shadow-2xl overflow-hidden text-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between border-b border-slate-700">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <h3 id="correct-tds-status-title" className="text-xs font-black uppercase tracking-wider">
                Authorized TDS Payment Status Correction
              </h3>
              <p className="text-[10px] text-slate-300 font-mono">
                MR: {entry.mr_no} · PO: {entry.po_no || "-"} · Deduction Month:{" "}
                {entry.deduction_month
                  ? formatMonthKeyLabel(entry.deduction_month, "short")
                  : "-"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-slate-800 text-white cursor-pointer"
            aria-label="Close correction dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs max-h-[80vh] overflow-y-auto">
          <div className="bg-slate-50 border border-slate-200 p-3 grid grid-cols-3 gap-2">
            <div>
              <span className="block text-[10px] font-bold text-slate-500 uppercase">Supplier</span>
              <span className="font-black text-slate-900 uppercase">{entry.supplier_name}</span>
            </div>
            <div>
              <span className="block text-[10px] font-bold text-slate-500 uppercase">
                TDS Amount (Preserved)
              </span>
              <span className="font-mono font-black text-red-700 tabular-nums">
                {formatIndianCurrency(entry.tds_amount, true, 2)}
              </span>
            </div>
            <div className="text-right">
              <span className="block text-[10px] font-bold text-slate-500 uppercase">
                Current Status
              </span>
              <span
                className={`font-black uppercase ${
                  entry.payment_status === "PAID" ? "text-emerald-700" : "text-amber-700"
                }`}
              >
                {entry.payment_status === "PAID" ? "Payment Done" : "Pending"}
              </span>
            </div>
          </div>

          {/* Action Selection */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setActionMode("UPDATE_DETAILS")}
              className={`p-2 border text-left cursor-pointer ${
                actionMode === "UPDATE_DETAILS"
                  ? "bg-indigo-50 border-indigo-600 text-indigo-950 font-bold"
                  : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <div className="text-[11px] font-black uppercase">Edit Reference / Challan</div>
              <div className="text-[10px] text-slate-500">
                Correct date, UTR, challan no., or remarks
              </div>
            </button>
            <button
              type="button"
              onClick={() => setActionMode("REVERT_TO_PENDING")}
              className={`p-2 border text-left cursor-pointer ${
                actionMode === "REVERT_TO_PENDING"
                  ? "bg-amber-50 border-amber-600 text-amber-950 font-bold"
                  : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <div className="text-[11px] font-black uppercase">Revert to Pending</div>
              <div className="text-[10px] text-slate-500">
                Reset mistaken Payment Done status safely
              </div>
            </button>
          </div>

          {actionMode === "UPDATE_DETAILS" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border border-slate-200 p-3 bg-white">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Actual Payment Date
                </label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-300 text-xs font-mono focus:outline-none focus:border-indigo-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  External Reference No.
                </label>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-300 text-xs font-mono focus:outline-none focus:border-indigo-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Challan Number
                </label>
                <input
                  type="text"
                  value={challanNo}
                  onChange={(e) => setChallanNo(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-300 text-xs font-mono focus:outline-none focus:border-indigo-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Remittance Mode
                </label>
                <input
                  type="text"
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-300 text-xs font-bold focus:outline-none focus:border-indigo-600"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Remarks
                </label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-300 text-xs focus:outline-none focus:border-indigo-600"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-[10px] font-bold text-red-700 uppercase mb-1">
              Mandatory Correction Reason (Saved in Audit Trail) *
            </label>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why status/details are being corrected (e.g., Wrong challan ref entered, duplicate external entry)..."
              className="w-full p-2 border border-slate-300 text-xs focus:outline-none focus:border-red-600"
            />
          </div>

          {error ? (
            <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 text-xs font-semibold">
              {error}
            </div>
          ) : null}

          {/* Audit Trail History */}
          <div className="border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-[10px] font-black uppercase text-slate-700 flex items-center gap-1 mb-1.5">
              <History className="w-3.5 h-3.5 text-slate-600" />
              Payment Status Audit History ({history.length})
            </div>
            {history.length === 0 ? (
              <p className="text-[11px] text-slate-500">No status modifications recorded yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {history.map((h, i) => (
                  <div
                    key={`${h.updated_at}-${i}`}
                    className="bg-white border border-slate-200 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                      <span className="font-black text-slate-800 uppercase">
                        {h.action} ({h.from_status} → {h.to_status})
                      </span>
                      <span className="text-slate-500">
                        {h.updated_by} ·{" "}
                        {h.updated_at ? formatDateDdMmYyyyHyphen(h.updated_at.slice(0, 10)) : ""}
                      </span>
                    </div>
                    <div className="text-slate-700 mt-0.5">{h.reason}</div>
                    {(h.payment_reference || h.challan_no) && (
                      <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                        Ref: {h.payment_reference || "-"} · Challan: {h.challan_no || "-"}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold uppercase cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            className={`px-3.5 py-1.5 text-white text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
              actionMode === "REVERT_TO_PENDING"
                ? "bg-amber-700 hover:bg-amber-800"
                : "bg-[#2a3088] hover:bg-indigo-900"
            }`}
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : actionMode === "REVERT_TO_PENDING" ? (
              <RotateCcw className="w-3.5 h-3.5" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            {actionMode === "REVERT_TO_PENDING" ? "Confirm Revert to Pending" : "Save Correction"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CorrectTdsStatusModal;
