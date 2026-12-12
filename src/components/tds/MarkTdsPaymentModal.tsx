import React, { useState, useEffect, useMemo } from "react";
import { CheckCircle2, Printer, X, Loader2, Info } from "lucide-react";
import { formatIndianCurrency } from "../../lib/utils";
import {
  TdsDeductRecord,
  formatMonthKeyLabel,
  getFinancialYearBounds,
  markMultipleTdsPaymentsDone,
} from "../../services/tdsService";

interface MarkTdsPaymentModalProps {
  entries?: TdsDeductRecord[] | null;
  entry?: TdsDeductRecord | null;
  selectedMonthLabel?: string;
  onClose: () => void;
  onSuccess: (updated: TdsDeductRecord[], openPrintAfter: boolean) => void;
}

export const MarkTdsPaymentModal: React.FC<MarkTdsPaymentModalProps> = ({
  entries,
  entry,
  selectedMonthLabel,
  onClose,
  onSuccess,
}) => {
  const targetEntries = useMemo(() => {
    const raw = entries && entries.length > 0 ? entries : entry ? [entry] : [];
    // Prevent duplicate double-counting: filter to currently PENDING eligible entries
    return raw.filter((e) => e && e.payment_status !== "PAID");
  }, [entries, entry]);

  const allPassedCount = (entries && entries.length > 0 ? entries.length : entry ? 1 : 0);
  const skippedPaidCount = Math.max(0, allPassedCount - targetEntries.length);

  const [paymentDate, setPaymentDate] = useState("");
  const [voucherNo, setVoucherNo] = useState("");
  const [paymentMode, setPaymentMode] = useState("EXTERNAL SOFTWARE");
  const [paymentRef, setPaymentRef] = useState("");
  const [challanNo, setChallanNo] = useState("");
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const isOpen = allPassedCount > 0;
  const isBatch = targetEntries.length > 1;
  const firstEntry = targetEntries[0] || (entries?.[0] || entry || null);

  useEffect(() => {
    if (!isOpen || !firstEntry) return;
    const bounds = getFinancialYearBounds(firstEntry.financial_year);
    const seqMatch = String(firstEntry.tds_voucher_no || "").match(/(\d+)$/);
    const seq = seqMatch ? seqMatch[1].padStart(4, "0") : "0001";
    setPaymentDate(new Date().toISOString().split("T")[0]);
    setVoucherNo(isBatch ? "" : `TDSPV/${bounds.shortLabel}/${seq}`);
    setPaymentMode("EXTERNAL SOFTWARE");
    setPaymentRef("");
    setChallanNo("");
    setRemarks("");
    setError("");
  }, [isOpen, isBatch, firstEntry?.mr_no, targetEntries.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen || !firstEntry) return null;

  const uniqueSuppliers = Array.from(new Set(targetEntries.map((e) => e.supplier_name)));
  const uniqueMonths = Array.from(
    new Set(
      targetEntries.map((e) =>
        e.deduction_month ? formatMonthKeyLabel(e.deduction_month, "short") : "-"
      )
    )
  );
  const uniquePos = Array.from(
    new Set(targetEntries.map((e) => e.po_no).filter(Boolean))
  );
  const totalTdsAmount = Number(
    targetEntries.reduce((sum, e) => sum + Number(e.tds_amount || 0), 0).toFixed(2)
  );
  const totalMrAmount = Number(
    targetEntries.reduce((sum, e) => sum + Number(e.mr_amount || 0), 0).toFixed(2)
  );

  const deductionMonthDisplay =
    selectedMonthLabel ||
    (uniqueMonths.length === 1 ? uniqueMonths[0] : uniqueMonths.join(", "));

  const handleSave = async (openPrintAfter: boolean) => {
    if (targetEntries.length === 0) {
      setError("All selected MRs are already marked Payment Done.");
      return;
    }
    if (!paymentDate) {
      setError("Please select the Actual Payment Date.");
      return;
    }
    if (!isBatch && !voucherNo.trim()) {
      setError("Please enter a confirmation voucher number.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const updatedList = await markMultipleTdsPaymentsDone(targetEntries, {
        payment_date: paymentDate,
        payment_voucher_no: voucherNo.trim() || undefined,
        payment_mode: paymentMode,
        payment_reference: paymentRef.trim(),
        challan_no: challanNo.trim(),
        payment_remarks: remarks.trim(),
      });
      onSuccess(updatedList, openPrintAfter);
    } catch (err: any) {
      setError(err?.message || "Failed to update TDS payment status.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[240] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mark-tds-paid-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-slate-300 shadow-2xl overflow-hidden text-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#2a3088] text-white px-4 py-2.5 flex items-center justify-between border-b border-indigo-950">
          <div>
            <h3 id="mark-tds-paid-title" className="text-xs font-black uppercase tracking-wider">
              Update TDS Payment Status (External Payment Reconciliation)
            </h3>
            <p className="text-[10px] text-indigo-100">
              FY {firstEntry.financial_year} · Deduction Month: {deductionMonthDisplay} ·{" "}
              {targetEntries.length} Pending MR{targetEntries.length === 1 ? "" : "s"} Selected
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-indigo-800 text-white cursor-pointer"
            aria-label="Close payment confirmation modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs max-h-[80vh] overflow-y-auto">
          <div className="bg-blue-50 border border-blue-200 px-3 py-2 text-[11px] text-blue-900 flex items-start gap-2">
            <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
            <span>
              TDS payment is executed through external software. Confirming below updates internal
              accounting payment status, challan/reference audit details, and printable confirmation
              records only.
            </span>
          </div>

          {skippedPaidCount > 0 && (
            <div className="bg-amber-50 border border-amber-300 px-3 py-2 text-[11px] font-semibold text-amber-900">
              {skippedPaidCount} already-paid MR{skippedPaidCount === 1 ? "" : "s"} in your
              selection were automatically excluded to prevent duplicate updates.
            </div>
          )}

          {targetEntries.length === 0 ? (
            <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-3 text-xs font-semibold">
              No pending TDS records found in the current selection. Already-paid MRs cannot be
              marked paid twice.
            </div>
          ) : (
            <>
              {/* Summary Grid */}
              <div className="bg-slate-50 border border-slate-200 p-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <span className="block text-[10px] font-bold text-slate-500 uppercase">
                    Financial Year
                  </span>
                  <span className="font-mono font-black text-slate-900">
                    {firstEntry.financial_year}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-bold text-slate-500 uppercase">
                    Deduction Month
                  </span>
                  <span className="font-bold text-slate-900">{deductionMonthDisplay}</span>
                </div>
                <div>
                  <span className="block text-[10px] font-bold text-slate-500 uppercase">
                    Total MR Value
                  </span>
                  <span className="font-mono font-bold text-slate-800 tabular-nums">
                    {formatIndianCurrency(totalMrAmount, true, 2)}
                  </span>
                </div>
                <div className="text-left sm:text-right">
                  <span className="block text-[10px] font-bold text-red-700 uppercase">
                    Total Selected TDS
                  </span>
                  <span className="font-mono font-black text-red-700 text-sm tabular-nums">
                    {formatIndianCurrency(totalTdsAmount, true, 2)}
                  </span>
                </div>
              </div>

              {/* Suppliers, MRs & POs Breakdown */}
              <div className="border border-slate-200 bg-white p-2.5 space-y-1.5 text-[11px]">
                <div>
                  <span className="font-bold text-slate-500 uppercase mr-1.5">
                    Supplier{uniqueSuppliers.length > 1 ? `s (${uniqueSuppliers.length})` : ""}:
                  </span>
                  <span className="font-black text-slate-900 uppercase">
                    {uniqueSuppliers.join(", ")}
                  </span>
                </div>
                <div>
                  <span className="font-bold text-slate-500 uppercase mr-1.5">
                    Selected MR Numbers ({targetEntries.length}):
                  </span>
                  <span className="font-mono font-bold text-rose-700">
                    {targetEntries
                      .slice(0, 12)
                      .map((e) => e.mr_no)
                      .join(", ")}
                    {targetEntries.length > 12 ? ` +${targetEntries.length - 12} more` : ""}
                  </span>
                </div>
                <div>
                  <span className="font-bold text-slate-500 uppercase mr-1.5">
                    Corresponding PO Numbers:
                  </span>
                  <span className="font-mono text-slate-800">
                    {uniquePos.length > 0
                      ? `${uniquePos.slice(0, 10).join(", ")}${
                          uniquePos.length > 10 ? ` +${uniquePos.length - 10} more` : ""
                        }`
                      : "-"}
                  </span>
                </div>
              </div>

              {error ? (
                <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 text-xs font-semibold">
                  {error}
                </div>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                    Actual Payment Date *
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
                    External Payment Reference No.
                  </label>
                  <input
                    type="text"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="UTR / Bank / Software Ref No."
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
                    placeholder="Challan 281 / BSR-Serial No."
                    className="w-full h-8 px-2 border border-slate-300 text-xs font-mono focus:outline-none focus:border-indigo-600"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                    Confirmation Ref / Voucher No.
                  </label>
                  <input
                    type="text"
                    value={voucherNo}
                    onChange={(e) => setVoucherNo(e.target.value)}
                    placeholder={isBatch ? "Auto per-MR (optional batch ref)" : "TDSPV/26-27/0001"}
                    className="w-full h-8 px-2 border border-slate-300 text-xs font-mono font-bold focus:outline-none focus:border-indigo-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                    External Remittance Mode
                  </label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value)}
                    className="w-full h-8 px-2 border border-slate-300 text-xs font-bold bg-white focus:outline-none focus:border-indigo-600"
                  >
                    <option value="EXTERNAL SOFTWARE">EXTERNAL SOFTWARE (GENERAL)</option>
                    <option value="CHALLAN 281">CHALLAN 281 (ITNS / NSDL)</option>
                    <option value="NEFT">NEFT (EXTERNAL BANK)</option>
                    <option value="RTGS">RTGS (EXTERNAL BANK)</option>
                    <option value="CHEQUE">CHEQUE</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Remarks
                </label>
                <textarea
                  rows={2}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Optional reconciliation note (external software batch, BSR code, etc.)..."
                  className="w-full p-2 border border-slate-300 text-xs focus:outline-none focus:border-indigo-600"
                />
              </div>
            </>
          )}
        </div>

        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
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
            onClick={() => handleSave(false)}
            disabled={saving || targetEntries.length === 0}
            className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            Confirm & Update Status
          </button>
          <button
            type="button"
            onClick={() => handleSave(true)}
            disabled={saving || targetEntries.length === 0}
            className="px-3.5 py-1.5 bg-[#2a3088] hover:bg-indigo-900 text-white text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Printer className="w-3.5 h-3.5" /> Confirm & Print Confirmation
          </button>
        </div>
      </div>
    </div>
  );
};

export default MarkTdsPaymentModal;
