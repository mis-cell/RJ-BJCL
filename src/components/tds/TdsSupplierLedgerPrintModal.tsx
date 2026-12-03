import React from "react";
import PrintModal from "../PrintModal";
import { formatIndianCurrency } from "../../lib/utils";
import {
  formatDateDdMmYyyyHyphen,
  numberToIndianWords,
  resolveLoggedInPrintUserName,
} from "../settlement/settlementPrintHelpers";
import {
  SupplierTdsLedger,
  TdsSummaryResult,
  getFinancialYearBounds,
} from "../../services/tdsService";

interface TdsSupplierLedgerPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  ledger?: SupplierTdsLedger | null;
  summary?: TdsSummaryResult | null;
  mode: "supplier" | "consolidated";
}

export const TdsSupplierLedgerPrintModal: React.FC<TdsSupplierLedgerPrintModalProps> = ({
  isOpen,
  onClose,
  ledger,
  summary,
  mode,
}) => {
  if (!isOpen) return null;
  if (mode === "supplier" && !ledger) return null;
  if (mode === "consolidated" && !summary) return null;

  const printedBy = resolveLoggedInPrintUserName();
  const printedOn = formatDateDdMmYyyyHyphen(new Date().toISOString().split("T")[0]);
  const fy = mode === "supplier" ? ledger!.financialYear : summary!.financialYear;
  const bounds = getFinancialYearBounds(fy);

  const title =
    mode === "supplier"
      ? `Supplier TDS Ledger - ${ledger!.supplierName} (FY ${fy})`
      : `Consolidated FY ${fy} TDS Register`;

  return (
    <PrintModal isOpen={isOpen} onClose={onClose} title={title} showTip={false}>
      <div className="bg-white p-6 text-slate-900 max-w-[1100px] mx-auto font-sans">
        <div className="border-2 border-slate-900 p-5 space-y-4">
          {/* Header */}
          <div className="border-b-2 border-slate-900 pb-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
            <div>
              <h1 className="text-lg font-black uppercase tracking-wide text-slate-950">
                BALLY JUTE COMPANY LIMITED
              </h1>
              <p className="text-xs font-black uppercase text-slate-800 mt-0.5">
                {mode === "supplier"
                  ? "SUPPLIER TDS DEDUCTION ACCOUNTING LEDGER (SEC. 194Q @ 0.1%)"
                  : "CONSOLIDATED TDS DEDUCTION REGISTER (SEC. 194Q @ 0.1%)"}
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Financial Year: <strong>{bounds.fy}</strong> ({bounds.displayLabel}) • Threshold:{" "}
                <strong>₹50,00,000.00</strong>
              </p>
            </div>
            <div className="text-left sm:text-right text-[11px] font-mono text-slate-700">
              <div>
                Printed On: <strong>{printedOn}</strong>
              </div>
              <div>
                Printed By: <strong>{printedBy}</strong>
              </div>
            </div>
          </div>

          {mode === "supplier" && ledger ? (
            <>
              {/* Supplier Info */}
              <table className="clean-print-table w-full border-collapse border border-slate-400 text-xs">
                <tbody>
                  <tr>
                    <td className="border border-slate-400 bg-slate-100 font-bold px-2.5 py-1.5 w-[18%] uppercase text-[10px]">
                      Supplier Name
                    </td>
                    <td className="border border-slate-400 px-2.5 py-1.5 w-[42%] font-black uppercase">
                      {ledger.supplierName}
                    </td>
                    <td className="border border-slate-400 bg-slate-100 font-bold px-2.5 py-1.5 w-[15%] uppercase text-[10px]">
                      PAN Number
                    </td>
                    <td className="border border-slate-400 px-2.5 py-1.5 w-[25%] font-mono font-bold">
                      {ledger.supplierPan || "NOT AVAILABLE"}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-slate-400 bg-slate-100 font-bold px-2.5 py-1.5 uppercase text-[10px]">
                      Supplier Code / City
                    </td>
                    <td className="border border-slate-400 px-2.5 py-1.5">
                      {[ledger.supplierCode, ledger.supplierCity].filter(Boolean).join(" • ") || "-"}
                    </td>
                    <td className="border border-slate-400 bg-slate-100 font-bold px-2.5 py-1.5 uppercase text-[10px]">
                      FY TDS Status
                    </td>
                    <td className="border border-slate-400 px-2.5 py-1.5 font-black uppercase">
                      {ledger.isEligible
                        ? "ELIGIBLE (CROSSED ₹50 LAKH)"
                        : "BELOW ₹50 LAKH THRESHOLD"}
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* MR Number-Wise Ledger Table */}
              <table className="clean-print-table w-full border-collapse border border-slate-800 text-[11px]">
                <thead>
                  <tr className="bg-slate-200 text-slate-900 uppercase text-[10px]">
                    <th className="border border-slate-800 px-2 py-1.5 text-center">Sl.</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">Sett. Date</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">M.R. Number</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">P.O. Number</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">Party Bill No.</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">Total MR Amt (₹)</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">Running FY Total (₹)</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">TDS 0.1% (₹)</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">Voucher No.</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-center">Status / Pay Ref</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.entries.map((entry, idx) => (
                    <tr key={entry.mr_no}>
                      <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">
                        {idx + 1}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 font-mono whitespace-nowrap">
                        {formatDateDdMmYyyyHyphen(entry.settlement_date) || "-"}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 font-mono font-bold whitespace-nowrap">
                        {entry.mr_no}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 font-mono whitespace-nowrap">
                        {entry.po_no || "-"}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 font-mono">
                        {entry.bill_no || "-"}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 text-right font-mono font-semibold tabular-nums">
                        {formatIndianCurrency(entry.mr_amount, true, 2)}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 text-right font-mono tabular-nums">
                        {formatIndianCurrency(entry.running_fy_amount || 0, true, 2)}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 text-right font-mono font-black text-red-700 tabular-nums">
                        {formatIndianCurrency(entry.tds_amount, true, 2)}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 font-mono whitespace-nowrap">
                        {entry.tds_voucher_no || "-"}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">
                        {entry.is_eligible ? (
                          entry.payment_status === "PAID" ? (
                            <span className="font-bold text-emerald-700">
                              PAID {entry.payment_voucher_no ? `(${entry.payment_voucher_no})` : ""}
                            </span>
                          ) : (
                            <span className="font-bold text-red-700">PENDING</span>
                          )
                        ) : (
                          "N/A"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-black">
                    <td colSpan={5} className="border border-slate-800 px-2 py-2 text-right uppercase">
                      Ledger Totals ({ledger.totalMrCount} MRs)
                    </td>
                    <td className="border border-slate-800 px-2 py-2 text-right font-mono tabular-nums">
                      {formatIndianCurrency(ledger.totalMrAmount, true, 2)}
                    </td>
                    <td className="border border-slate-800 px-2 py-2 text-right font-mono tabular-nums">
                      -
                    </td>
                    <td className="border border-slate-800 px-2 py-2 text-right font-mono text-red-700 tabular-nums">
                      {formatIndianCurrency(ledger.totalTdsAmount, true, 2)}
                    </td>
                    <td colSpan={2} className="border border-slate-800 px-2 py-2 text-center font-mono">
                      Paid: {formatIndianCurrency(ledger.totalTdsPaid, true, 2)} | Due:{" "}
                      {formatIndianCurrency(ledger.totalTdsPending, true, 2)}
                    </td>
                  </tr>
                </tfoot>
              </table>

              <div className="border border-slate-400 bg-slate-50 px-3 py-2 text-xs">
                <span className="font-bold uppercase text-[10px] text-slate-600 mr-2">
                  Total TDS Deducted (Words):
                </span>
                <span className="font-black uppercase">
                  RUPEES {numberToIndianWords(Math.round(ledger.totalTdsAmount))} ONLY
                </span>
              </div>
            </>
          ) : summary ? (
            <>
              <table className="clean-print-table w-full border-collapse border border-slate-800 text-[11px]">
                <thead>
                  <tr className="bg-slate-200 text-slate-900 uppercase text-[10px]">
                    <th className="border border-slate-800 px-2 py-1.5 text-center">Sl.</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">Sett. Date</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">Supplier</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">PAN</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">M.R. No.</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">P.O. No.</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">Total MR Amt (₹)</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">TDS 0.1% (₹)</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">Voucher No.</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-center">Pay Status</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.allEligibleMrs.map((entry, idx) => (
                    <tr key={entry.mr_no}>
                      <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">
                        {idx + 1}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 font-mono whitespace-nowrap">
                        {formatDateDdMmYyyyHyphen(entry.settlement_date) || "-"}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 font-bold uppercase">
                        {entry.supplier_name}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 font-mono">
                        {entry.supplier_pan || "-"}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 font-mono font-bold whitespace-nowrap">
                        {entry.mr_no}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 font-mono whitespace-nowrap">
                        {entry.po_no || "-"}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 text-right font-mono tabular-nums">
                        {formatIndianCurrency(entry.mr_amount, true, 2)}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 text-right font-mono font-black text-red-700 tabular-nums">
                        {formatIndianCurrency(entry.tds_amount, true, 2)}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 font-mono whitespace-nowrap">
                        {entry.tds_voucher_no || "-"}
                      </td>
                      <td className="border border-slate-400 px-2 py-1.5 text-center font-bold">
                        {entry.payment_status}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-black">
                    <td colSpan={6} className="border border-slate-800 px-2 py-2 text-right uppercase">
                      Consolidated Totals ({summary.totals.eligibleMrCount} MRs across{" "}
                      {summary.totals.eligibleSuppliersCount} Suppliers)
                    </td>
                    <td className="border border-slate-800 px-2 py-2 text-right font-mono tabular-nums">
                      {formatIndianCurrency(summary.totals.totalEligibleMrAmount, true, 2)}
                    </td>
                    <td className="border border-slate-800 px-2 py-2 text-right font-mono text-red-700 tabular-nums">
                      {formatIndianCurrency(summary.totals.totalTdsDeducted, true, 2)}
                    </td>
                    <td colSpan={2} className="border border-slate-800 px-2 py-2 text-center font-mono">
                      Paid: {formatIndianCurrency(summary.totals.totalTdsPaid, true, 2)} | Due:{" "}
                      {formatIndianCurrency(summary.totals.totalTdsPending, true, 2)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </>
          ) : null}

          <div className="pt-8 grid grid-cols-3 gap-8 text-center text-xs font-bold uppercase text-slate-700">
            <div className="border-t border-slate-600 pt-1.5">Prepared By</div>
            <div className="border-t border-slate-600 pt-1.5">Checked By</div>
            <div className="border-t border-slate-600 pt-1.5">Authorised Signatory</div>
          </div>
        </div>
      </div>
    </PrintModal>
  );
};

export default TdsSupplierLedgerPrintModal;
