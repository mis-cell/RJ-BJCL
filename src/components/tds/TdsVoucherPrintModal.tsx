import React from "react";
import PrintModal from "../PrintModal";
import { formatIndianCurrency } from "../../lib/utils";
import {
  formatDateDdMmYyyyHyphen,
  numberToIndianWords,
  resolveLoggedInPrintUserName,
} from "../settlement/settlementPrintHelpers";
import {
  TdsDeductRecord,
  formatMonthKeyLabel,
  getFinancialYearBounds,
} from "../../services/tdsService";

interface TdsVoucherPrintModalProps {
  entry: TdsDeductRecord | null;
  isOpen: boolean;
  onClose: () => void;
}

function amountToWordsWithPaise(amount: number): string {
  const safe = Math.max(0, Number(amount) || 0);
  const rupees = Math.floor(safe);
  const paise = Math.round((safe - rupees) * 100);
  const rupeeWords = numberToIndianWords(rupees);
  if (paise > 0) {
    return `RUPEES ${rupeeWords} AND ${numberToIndianWords(paise)} PAISE ONLY`;
  }
  return `RUPEES ${rupeeWords} ONLY`;
}

export const TdsVoucherPrintModal: React.FC<TdsVoucherPrintModalProps> = ({
  entry,
  isOpen,
  onClose,
}) => {
  if (!isOpen || !entry) return null;

  const bounds = getFinancialYearBounds(entry.financial_year);
  const printedBy = resolveLoggedInPrintUserName();
  const printedOn = formatDateDdMmYyyyHyphen(new Date().toISOString().split("T")[0]);
  const isPaid = entry.payment_status === "PAID";
  const dedMonthLabel = entry.deduction_month
    ? formatMonthKeyLabel(entry.deduction_month, "long")
    : "-";

  return (
    <PrintModal
      isOpen={isOpen}
      onClose={onClose}
      title={`Individual MR TDS Payment Confirmation - ${entry.mr_no}`}
      showTip={false}
      enablePdfDownload
      pdfFileName={`TDS_MR_Confirmation_${entry.mr_no}_${entry.financial_year}`}
    >
      <div className="bg-white p-6 sm:p-8 text-slate-900 max-w-[920px] mx-auto font-sans">
        <div className="border-2 border-slate-900 p-5 space-y-4">
          {/* Official Header with Company Logo */}
          <div className="border-b-2 border-slate-900 pb-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <img
                src="/asset_bjl.png"
                alt="Bally Jute Company Limited Logo"
                className="w-12 h-12 object-contain border border-slate-200 p-0.5 shrink-0"
                referrerPolicy="no-referrer"
              />
              <div>
                <h1 className="text-xl font-black tracking-wide uppercase text-slate-950">
                  BALLY JUTE COMPANY LIMITED
                </h1>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-800 mt-0.5">
                  Individual MR TDS Payment Confirmation & Reconciliation Record (Sec. 194Q @ 0.1%)
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Financial Year: <strong>{bounds.fy}</strong> ({bounds.displayLabel}) · Deduction
                  Month: <strong>{dedMonthLabel}</strong>
                </p>
              </div>
            </div>
            <div className="text-left sm:text-right text-xs border border-slate-400 px-3 py-2 bg-slate-50 shrink-0">
              <div>
                <span className="text-slate-500 font-bold uppercase text-[10px]">
                  TDS Record No:{" "}
                </span>
                <span className="font-mono font-black text-slate-950">
                  {entry.tds_voucher_no || "-"}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-bold uppercase text-[10px]">
                  Tracking Status:{" "}
                </span>
                <span
                  className={`font-black uppercase ${
                    isPaid ? "text-emerald-700" : "text-red-700"
                  }`}
                >
                  {isPaid ? "PAYMENT DONE" : "PENDING"}
                </span>
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Printed: {printedOn} ({printedBy})
              </div>
            </div>
          </div>

          {/* Supplier & Document Reference Table */}
          <table className="clean-print-table w-full border-collapse border border-slate-400 text-xs">
            <tbody>
              <tr>
                <td className="border border-slate-400 bg-slate-100 font-bold px-3 py-1.5 w-[22%] uppercase text-[10px]">
                  Supplier Name
                </td>
                <td className="border border-slate-400 px-3 py-1.5 w-[38%] font-black uppercase">
                  {entry.supplier_name}
                </td>
                <td className="border border-slate-400 bg-slate-100 font-bold px-3 py-1.5 w-[18%] uppercase text-[10px]">
                  Supplier PAN
                </td>
                <td className="border border-slate-400 px-3 py-1.5 w-[22%] font-mono font-bold">
                  {entry.supplier_pan || "NOT AVAILABLE"}
                </td>
              </tr>
              <tr>
                <td className="border border-slate-400 bg-slate-100 font-bold px-3 py-1.5 uppercase text-[10px]">
                  Supplier ID / Code
                </td>
                <td className="border border-slate-400 px-3 py-1.5 font-mono">
                  {entry.supplier_id || entry.supplier_code || "-"}
                </td>
                <td className="border border-slate-400 bg-slate-100 font-bold px-3 py-1.5 uppercase text-[10px]">
                  TDS Deduction Date
                </td>
                <td className="border border-slate-400 px-3 py-1.5 font-mono font-bold">
                  {formatDateDdMmYyyyHyphen(entry.tds_deduction_date || entry.arrival_date) || "-"}
                </td>
              </tr>
              {(entry.supplier_address || entry.supplier_city) ? (
                <tr>
                  <td className="border border-slate-400 bg-slate-100 font-bold px-3 py-1.5 uppercase text-[10px]">
                    Address / City
                  </td>
                  <td className="border border-slate-400 px-3 py-1.5" colSpan={3}>
                    {[entry.supplier_address, entry.supplier_city].filter(Boolean).join(", ")}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>

          {/* Accounting Particulars Table */}
          <table className="clean-print-table w-full border-collapse border border-slate-800 text-xs">
            <thead>
              <tr className="bg-slate-200 text-slate-900 uppercase text-[10px]">
                <th className="border border-slate-800 px-2.5 py-2 text-left">M.R. Number</th>
                <th className="border border-slate-800 px-2.5 py-2 text-left">P.O. Number</th>
                <th className="border border-slate-800 px-2.5 py-2 text-left">Settlement Date</th>
                <th className="border border-slate-800 px-2.5 py-2 text-right">Total MR Amount (₹)</th>
                <th className="border border-slate-800 px-2.5 py-2 text-right">TDS Rate</th>
                <th className="border border-slate-800 px-2.5 py-2 text-right">TDS Deducted (₹)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-slate-800 px-2.5 py-2.5 font-mono font-black text-slate-950">
                  {entry.mr_no}
                </td>
                <td className="border border-slate-800 px-2.5 py-2.5 font-mono font-bold">
                  {entry.po_no || "-"}
                </td>
                <td className="border border-slate-800 px-2.5 py-2.5 font-mono">
                  {formatDateDdMmYyyyHyphen(entry.settlement_date) || "-"}
                </td>
                <td className="border border-slate-800 px-2.5 py-2.5 text-right font-mono font-bold tabular-nums">
                  {formatIndianCurrency(entry.mr_amount, true, 2)}
                </td>
                <td className="border border-slate-800 px-2.5 py-2.5 text-right font-mono tabular-nums">
                  {Number(entry.tds_rate || 0.1).toFixed(2)}%
                </td>
                <td className="border border-slate-800 px-2.5 py-2.5 text-right font-mono font-black text-red-700 text-sm tabular-nums">
                  {formatIndianCurrency(entry.tds_amount, true, 2)}
                </td>
              </tr>
              <tr className="bg-slate-50">
                <td colSpan={4} className="border border-slate-800 px-2.5 py-2 text-[11px] font-bold">
                  Supplier Cumulative FY ({bounds.fy}) Settled Turnover:{" "}
                  <span className="font-mono font-black">
                    {formatIndianCurrency(entry.cumulative_fy_amount, true, 2)}
                  </span>{" "}
                  (Exceeds ₹50,00,000.00 Threshold)
                </td>
                <td className="border border-slate-800 px-2.5 py-2 text-right font-black uppercase text-[10px]">
                  Total TDS Amount
                </td>
                <td className="border border-slate-800 px-2.5 py-2 text-right font-mono font-black text-slate-950 tabular-nums">
                  {formatIndianCurrency(entry.tds_amount, true, 2)}
                </td>
              </tr>
            </tbody>
          </table>

          {/* Amount in words */}
          <div className="border border-slate-400 bg-slate-50 px-3 py-2 text-xs">
            <span className="font-bold uppercase text-[10px] text-slate-600 mr-2">
              TDS Amount in Words:
            </span>
            <span className="font-black uppercase text-slate-900">
              {amountToWordsWithPaise(entry.tds_amount)}
            </span>
          </div>

          {/* External Payment Status & Reconciliation Details */}
          <div className="border border-slate-400 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between border-b border-slate-300 pb-1.5">
              <span className="font-black uppercase tracking-wider text-[11px] text-slate-800">
                External TDS Payment Reconciliation Details
              </span>
              <span
                className={`font-black uppercase text-xs ${
                  isPaid ? "text-emerald-700" : "text-amber-700"
                }`}
              >
                {isPaid ? "PAYMENT DONE" : "PAYMENT PENDING"}
              </span>
            </div>

            <table className="clean-print-table w-full border-collapse text-xs">
              <tbody>
                <tr>
                  <td className="py-1 w-[24%] font-bold text-slate-600 uppercase text-[10px]">
                    Confirmation Ref No:
                  </td>
                  <td className="py-1 w-[26%] font-mono font-bold">
                    {entry.payment_voucher_no || "-"}
                  </td>
                  <td className="py-1 w-[22%] font-bold text-slate-600 uppercase text-[10px]">
                    Actual Payment Date:
                  </td>
                  <td className="py-1 w-[28%] font-mono font-bold">
                    {entry.payment_date ? formatDateDdMmYyyyHyphen(entry.payment_date) : "-"}
                  </td>
                </tr>
                <tr>
                  <td className="py-1 font-bold text-slate-600 uppercase text-[10px]">
                    External Payment Ref:
                  </td>
                  <td className="py-1 font-mono font-bold">{entry.payment_reference || "-"}</td>
                  <td className="py-1 font-bold text-slate-600 uppercase text-[10px]">
                    Challan Number:
                  </td>
                  <td className="py-1 font-mono font-bold">{entry.challan_no || "-"}</td>
                </tr>
                <tr>
                  <td className="py-1 font-bold text-slate-600 uppercase text-[10px]">
                    Updated By:
                  </td>
                  <td className="py-1 font-mono">{entry.updated_by || entry.paid_by || "-"}</td>
                  <td className="py-1 font-bold text-slate-600 uppercase text-[10px]">
                    Remittance Mode:
                  </td>
                  <td className="py-1 font-bold uppercase">{entry.payment_mode || "-"}</td>
                </tr>
                {entry.payment_remarks ? (
                  <tr>
                    <td className="py-1 font-bold text-slate-600 uppercase text-[10px]">
                      Remarks:
                    </td>
                    <td className="py-1" colSpan={3}>
                      {entry.payment_remarks}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          {/* Mandatory External Software Reconciliation Disclaimer */}
          <div className="border border-slate-300 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-700 text-center">
            TDS payment completed through external software. This document is an internal payment
            status and reconciliation record only.
          </div>

          {/* Signatures */}
          <div className="pt-8 grid grid-cols-3 gap-8 text-center text-xs font-bold uppercase text-slate-700">
            <div className="border-t border-slate-600 pt-1.5">Prepared By</div>
            <div className="border-t border-slate-600 pt-1.5">Checked By (Accounts)</div>
            <div className="border-t border-slate-600 pt-1.5">Authorised Signatory</div>
          </div>
        </div>
      </div>
    </PrintModal>
  );
};

export default TdsVoucherPrintModal;
