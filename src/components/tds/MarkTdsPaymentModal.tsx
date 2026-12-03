import React, { useState, useEffect } from "react";
import { CheckCircle2, Printer, X, Loader2 } from "lucide-react";
import { formatIndianCurrency } from "../../lib/utils";
import { TdsDeductRecord, getFinancialYearBounds, markTdsPaymentDone } from "../../services/tdsService";

interface MarkTdsPaymentModalProps {
  entry: TdsDeductRecord | null;
  onClose: () => void;
  onSuccess: (updated: TdsDeductRecord, openPrintAfter: boolean) => void;
}

export const MarkTdsPaymentModal: React.FC<MarkTdsPaymentModalProps> = ({
  entry,
  onClose,
  onSuccess,
}) => {
  const [paymentDate, setPaymentDate] = useState("");
  const [voucherNo, setVoucherNo] = useState("");
  const [paymentMode, setPaymentMode] = useState("NEFT");
  const [paymentRef, setPaymentRef] = useState("");
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!entry) return;
    const bounds = getFinancialYearBounds(entry.financial_year);
    const seqMatch = String(entry.tds_voucher_no || "").match(/(\d+)$/);
    const seq = seqMatch ? seqMatch[1].padStart(4, "0") : "0001";
    setPaymentDate(entry.payment_date || new Date().toISOString().split("T")[0]);
    setVoucherNo(entry.payment_voucher_no || `TDSPV/${bounds.shortLabel}/${seq}`);
    setPaymentMode(entry.payment_mode || "NEFT");
    setPaymentRef(entry.payment_reference || "");
    setRemarks(entry.payment_remarks || "");
    setError("");
  }, [entry]);

  if (!entry) return null;

  const handleSave = async (openPrintAfter: boolean) => {
    if (!paymentDate) {
      setError("Please select a payment date.");
      return;
    }
    if (!voucherNo.trim()) {
      setError("Please enter a TDS payment voucher number.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const updated = await markTdsPaymentDone(entry, {
        payment_date: paymentDate,
        payment_voucher_no: voucherNo.trim(),
        payment_mode: paymentMode,
        payment_reference: paymentRef.trim(),
        payment_remarks: remarks.trim(),
      });
      onSuccess(updated, openPrintAfter);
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
    >
      <div className="w-full max-w-lg bg-white border border-slate-300 shadow-2xl overflow-hidden">
        <div className="bg-[#2a3088] text-white px-4 py-2.5 flex items-center justify-between border-b border-indigo-950">
          <div>
            <h3 id="mark-tds-paid-title" className="text-xs font-black uppercase tracking-wider">
              Mark TDS Payment Done
            </h3>
            <p className="text-[10px] text-indigo-100">
              MR No: {entry.mr_no} • PO No: {entry.po_no || "-"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-indigo-800 text-white cursor-pointer"
            aria-label="Close payment dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs">
          {/* Summary Box */}
          <div className="bg-slate-50 border border-slate-200 p-3 grid grid-cols-2 gap-2">
            <div>
              <span className="block text-[10px] font-bold text-slate-500 uppercase">Supplier</span>
              <span className="font-black text-slate-900 uppercase">{entry.supplier_name}</span>
            </div>
            <div className="text-right">
              <span className="block text-[10px] font-bold text-slate-500 uppercase">
                TDS Amount (0.1%)
              </span>
              <span className="font-mono font-black text-red-700 text-sm tabular-nums">
                {formatIndianCurrency(entry.tds_amount, true, 2)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-bold text-slate-500 uppercase">
                Total MR Amount
              </span>
              <span className="font-mono font-bold text-slate-800 tabular-nums">
                {formatIndianCurrency(entry.mr_amount, true, 2)}
              </span>
            </div>
            <div className="text-right">
              <span className="block text-[10px] font-bold text-slate-500 uppercase">PAN No.</span>
              <span className="font-mono font-bold text-slate-800">
                {entry.supplier_pan || "-"}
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
                Payment Date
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
                Payment Voucher No.
              </label>
              <input
                type="text"
                value={voucherNo}
                onChange={(e) => setVoucherNo(e.target.value)}
                placeholder="TDSPV/26-27/0001"
                className="w-full h-8 px-2 border border-slate-300 text-xs font-mono font-bold focus:outline-none focus:border-indigo-600"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                Payment Mode
              </label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                className="w-full h-8 px-2 border border-slate-300 text-xs font-bold bg-white focus:outline-none focus:border-indigo-600"
              >
                <option value="NEFT">NEFT</option>
                <option value="RTGS">RTGS</option>
                <option value="CHALLAN 281">CHALLAN 281 (ITNS)</option>
                <option value="CHEQUE">CHEQUE</option>
                <option value="IMPS">IMPS</option>
                <option value="INTERNAL ADJUSTMENT">INTERNAL ADJUSTMENT</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                Challan / UTR / Cheque Ref No.
              </label>
              <input
                type="text"
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder="BSR / Challan / UTR No."
                className="w-full h-8 px-2 border border-slate-300 text-xs font-mono focus:outline-none focus:border-indigo-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
              Accounting Remarks
            </label>
            <textarea
              rows={2}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional narration / challan note..."
              className="w-full p-2 border border-slate-300 text-xs focus:outline-none focus:border-indigo-600"
            />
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
            onClick={() => handleSave(false)}
            disabled={saving}
            className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            Mark Payment Done
          </button>
          <button
            type="button"
            onClick={() => handleSave(true)}
            disabled={saving}
            className="px-3.5 py-1.5 bg-[#2a3088] hover:bg-indigo-900 text-white text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Printer className="w-3.5 h-3.5" /> Save & Print Voucher
          </button>
        </div>
      </div>
    </div>
  );
};

export default MarkTdsPaymentModal;
