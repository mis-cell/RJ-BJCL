import React from "react";
import PrintModal from "../PrintModal";
import { formatIndianCurrency } from "../../lib/utils";
import {
  formatDateDdMmYyyyHyphen,
  numberToIndianWords,
  resolveLoggedInPrintUserName,
} from "../settlement/settlementPrintHelpers";
import {
  MonthSupplierSummaryRow,
  SupplierTdsLedger,
  TdsDeductRecord,
  TdsSummaryResult,
  formatMonthKeyLabel,
  getEntryArrivalMonthKey,
  getFinancialYearBounds,
} from "../../services/tdsService";

export type TdsPrintReportMode =
  | "supplier"
  | "supplier_monthly"
  | "monthly_consolidated"
  | "consolidated"
  | "mr_wise"
  | "pending"
  | "paid"
  | "supplier_monthly_confirmation"
  | "monthly_confirmation";

interface TdsSupplierLedgerPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: TdsPrintReportMode;
  ledger?: SupplierTdsLedger | null;
  summary?: TdsSummaryResult | null;
  entries?: TdsDeductRecord[] | null;
  supplierSummaryRows?: MonthSupplierSummaryRow[] | null;
  monthKey?: string;
}

const CONFIRMATION_MODES = new Set<TdsPrintReportMode>([
  "supplier_monthly_confirmation",
  "monthly_confirmation",
]);

export const TdsSupplierLedgerPrintModal: React.FC<TdsSupplierLedgerPrintModalProps> = ({
  isOpen,
  onClose,
  mode,
  ledger,
  summary,
  entries,
  supplierSummaryRows,
  monthKey = "ALL",
}) => {
  if (!isOpen) return null;

  const isSupplierMode =
    mode === "supplier" ||
    mode === "supplier_monthly" ||
    mode === "supplier_monthly_confirmation";
  if (isSupplierMode && !ledger) return null;
  if (!isSupplierMode && !summary && (!entries || entries.length === 0)) return null;

  const printedBy = resolveLoggedInPrintUserName();
  const printedOn = formatDateDdMmYyyyHyphen(new Date().toISOString().split("T")[0]);
  const fy = isSupplierMode
    ? ledger!.financialYear
    : summary?.financialYear || entries?.[0]?.financial_year || "2026-2027";
  const bounds = getFinancialYearBounds(fy);
  const hasMonthScope = Boolean(monthKey && monthKey !== "ALL");
  const monthLabel = hasMonthScope ? formatMonthKeyLabel(monthKey, "long") : `All Months (FY ${fy})`;

  // Resolve active rows cleanly per report mode
  const activeEntries: TdsDeductRecord[] = (() => {
    if (entries && entries.length > 0) {
      if (mode === "pending") return entries.filter((e) => e.payment_status !== "PAID");
      if (mode === "paid") return entries.filter((e) => e.payment_status === "PAID");
      return entries;
    }
    if (isSupplierMode && ledger) {
      if (hasMonthScope) {
        return ledger.entries.filter((e) => getEntryArrivalMonthKey(e) === monthKey);
      }
      return ledger.entries;
    }
    if (summary) {
      const base = hasMonthScope
        ? summary.allEligibleMrs.filter((e) => getEntryArrivalMonthKey(e) === monthKey)
        : summary.allEligibleMrs;
      if (mode === "pending") return base.filter((e) => e.payment_status !== "PAID");
      if (mode === "paid") return base.filter((e) => e.payment_status === "PAID");
      return base;
    }
    return [];
  })();

  const totalMrAmt = Number(
    activeEntries.reduce((s, e) => s + Number(e.mr_amount || 0), 0).toFixed(2)
  );
  const totalTdsAmt = Number(
    activeEntries.reduce((s, e) => s + (e.is_eligible ? Number(e.tds_amount || 0) : 0), 0).toFixed(2)
  );
  const totalPaidAmt = Number(
    activeEntries
      .reduce(
        (s, e) =>
          s + (e.is_eligible && e.payment_status === "PAID" ? Number(e.tds_amount || 0) : 0),
        0
      )
      .toFixed(2)
  );
  const totalPendingAmt = Number((totalTdsAmt - totalPaidAmt).toFixed(2));
  const uniqueSupplierCount = new Set(activeEntries.map((e) => e.supplier_name)).size;

  const headingByMode: Record<TdsPrintReportMode, { title: string; subtitle: string }> = {
    supplier: {
      title: `Individual Supplier TDS Ledger — ${ledger?.supplierName || ""}`,
      subtitle: `INDIVIDUAL SUPPLIER FULL FINANCIAL YEAR TDS LEDGER (SEC. 194Q @ 0.1%)`,
    },
    supplier_monthly: {
      title: `Month-wise Supplier TDS Ledger — ${ledger?.supplierName || ""} (${monthLabel})`,
      subtitle: `MONTH-WISE SUPPLIER TDS DEDUCTION LEDGER (SEC. 194Q @ 0.1%)`,
    },
    monthly_consolidated: {
      title: `Monthly Consolidated TDS Report — ${monthLabel}`,
      subtitle: `MONTHLY CONSOLIDATED SUPPLIER & MR TDS REPORT (SEC. 194Q @ 0.1%)`,
    },
    consolidated: {
      title: `Financial Year ${bounds.fy} TDS Register`,
      subtitle: `FINANCIAL YEAR CONSOLIDATED TDS DEDUCTION REPORT (SEC. 194Q @ 0.1%)`,
    },
    mr_wise: {
      title: `MR-Wise TDS Deduction Report — ${monthLabel}`,
      subtitle: `MR-WISE TDS DEDUCTION & TRACKING REGISTER (SEC. 194Q @ 0.1%)`,
    },
    pending: {
      title: `Pending TDS Payment Report — ${monthLabel}`,
      subtitle: `PENDING TDS RECONCILIATION REPORT (PAYMENT PENDING)`,
    },
    paid: {
      title: `Payment Done TDS Report — ${monthLabel}`,
      subtitle: `TDS PAYMENT DONE RECONCILIATION REPORT (EXTERNAL REMITTANCE COMPLETED)`,
    },
    supplier_monthly_confirmation: {
      title: `Supplier-wise Monthly TDS Payment Confirmation — ${ledger?.supplierName || ""} (${monthLabel})`,
      subtitle: `SUPPLIER-WISE MONTHLY TDS PAYMENT CONFIRMATION & RECONCILIATION RECORD`,
    },
    monthly_confirmation: {
      title: `Consolidated Monthly TDS Payment Confirmation — ${monthLabel}`,
      subtitle: `CONSOLIDATED MONTHLY TDS PAYMENT CONFIRMATION & RECONCILIATION RECORD`,
    },
  };

  const docMeta = headingByMode[mode];
  const isConfirmationDoc = CONFIRMATION_MODES.has(mode);
  const showSupplierSummarySection =
    (mode === "monthly_consolidated" || mode === "monthly_confirmation") &&
    supplierSummaryRows &&
    supplierSummaryRows.length > 0;

  return (
    <PrintModal
      isOpen={isOpen}
      onClose={onClose}
      title={docMeta.title}
      showTip={false}
      enablePdfDownload
      pdfFileName={`TDS_${mode}_${hasMonthScope ? monthKey : fy}`}
    >
      <div className="bg-white p-6 text-slate-900 max-w-[1140px] mx-auto font-sans">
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
                <h1 className="text-lg font-black uppercase tracking-wide text-slate-950">
                  BALLY JUTE COMPANY LIMITED
                </h1>
                <p className="text-xs font-black uppercase text-slate-800 mt-0.5">
                  {docMeta.subtitle}
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Financial Year: <strong>{bounds.fy}</strong> ({bounds.displayLabel}) · Period:{" "}
                  <strong>{monthLabel}</strong> · Threshold: <strong>₹50,00,000.00</strong>
                </p>
              </div>
            </div>
            <div className="text-left sm:text-right text-[11px] font-mono text-slate-700 shrink-0">
              <div>
                Printed On: <strong>{printedOn}</strong>
              </div>
              <div>
                Printed By: <strong>{printedBy}</strong>
              </div>
              <div>
                Records: <strong>{activeEntries.length} MRs</strong>
              </div>
            </div>
          </div>

          {/* Supplier Metadata Header (for Supplier Ledger / Supplier Confirmation Modes) */}
          {isSupplierMode && ledger ? (
            <table className="clean-print-table w-full border-collapse border border-slate-400 text-xs">
              <tbody>
                <tr>
                  <td className="border border-slate-400 bg-slate-100 font-bold px-2.5 py-1.5 w-[18%] uppercase text-[10px]">
                    Supplier Name
                  </td>
                  <td className="border border-slate-400 px-2.5 py-1.5 w-[40%] font-black uppercase">
                    {ledger.supplierName}
                  </td>
                  <td className="border border-slate-400 bg-slate-100 font-bold px-2.5 py-1.5 w-[16%] uppercase text-[10px]">
                    PAN Number
                  </td>
                  <td className="border border-slate-400 px-2.5 py-1.5 w-[26%] font-mono font-bold">
                    {ledger.supplierPan || "NOT AVAILABLE"}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-400 bg-slate-100 font-bold px-2.5 py-1.5 uppercase text-[10px]">
                    Supplier ID / Code
                  </td>
                  <td className="border border-slate-400 px-2.5 py-1.5 font-mono">
                    {[ledger.supplierId, ledger.supplierCode, ledger.supplierCity]
                      .filter(Boolean)
                      .join(" · ") || "-"}
                  </td>
                  <td className="border border-slate-400 bg-slate-100 font-bold px-2.5 py-1.5 uppercase text-[10px]">
                    Cumulative FY Turnover
                  </td>
                  <td className="border border-slate-400 px-2.5 py-1.5 font-mono font-black">
                    {formatIndianCurrency(ledger.totalMrAmount, true, 2)}{" "}
                    <span className="text-[10px] font-bold">
                      ({ledger.isEligible ? "TDS @ 0.1%" : "< ₹50L Excluded"})
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          ) : null}

          {/* Consolidated Monthly Supplier Summary Table */}
          {showSupplierSummarySection && supplierSummaryRows ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-black uppercase text-slate-800">
                Supplier-Wise Monthly Summary ({monthLabel})
              </div>
              <table className="clean-print-table w-full border-collapse border border-slate-800 text-[10px]">
                <thead>
                  <tr className="bg-slate-200 text-slate-900 uppercase">
                    <th className="border border-slate-800 px-2 py-1.5 text-center">Sl.</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">Supplier Name</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-left">PAN</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-center">MRs</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">Period MR Amt (₹)</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">FY Cumulative (₹)</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">TDS Deducted (₹)</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">Done (₹)</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">Pending (₹)</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-center">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {supplierSummaryRows.map((sup, i) => (
                    <tr key={sup.supplierKey}>
                      <td className="border border-slate-400 px-2 py-1 text-center font-mono">
                        {i + 1}
                      </td>
                      <td className="border border-slate-400 px-2 py-1 font-bold uppercase">
                        {sup.supplierName}
                      </td>
                      <td className="border border-slate-400 px-2 py-1 font-mono">
                        {sup.supplierPan || "-"}
                      </td>
                      <td className="border border-slate-400 px-2 py-1 text-center font-mono">
                        {sup.mrCount}
                      </td>
                      <td className="border border-slate-400 px-2 py-1 text-right font-mono tabular-nums">
                        {formatIndianCurrency(sup.totalMrAmount, true, 2)}
                      </td>
                      <td className="border border-slate-400 px-2 py-1 text-right font-mono tabular-nums">
                        {formatIndianCurrency(sup.cumulativeFyAmount, true, 2)}
                      </td>
                      <td className="border border-slate-400 px-2 py-1 text-right font-mono font-bold text-red-700 tabular-nums">
                        {formatIndianCurrency(sup.totalTdsDeducted, true, 2)}
                      </td>
                      <td className="border border-slate-400 px-2 py-1 text-right font-mono text-emerald-700 tabular-nums">
                        {formatIndianCurrency(sup.totalTdsPaid, true, 2)}
                      </td>
                      <td className="border border-slate-400 px-2 py-1 text-right font-mono text-amber-700 tabular-nums">
                        {formatIndianCurrency(sup.totalTdsPending, true, 2)}
                      </td>
                      <td className="border border-slate-400 px-2 py-1 text-center font-bold uppercase">
                        {sup.paymentStatus === "PAID"
                          ? "Payment Done"
                          : sup.paymentStatus === "PARTIAL"
                          ? "Partial"
                          : "Pending"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {/* Detailed MR-Wise Table */}
          <div className="space-y-1.5">
            {showSupplierSummarySection && (
              <div className="text-[11px] font-black uppercase text-slate-800 pt-1">
                MR-Wise Breakdown ({activeEntries.length} MRs)
              </div>
            )}
            <table className="clean-print-table w-full border-collapse border border-slate-800 text-[10px]">
              <thead>
                <tr className="bg-slate-200 text-slate-900 uppercase">
                  <th className="border border-slate-800 px-1.5 py-1.5 text-center">Sl.</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-left">Ded. Date</th>
                  {!isSupplierMode && (
                    <>
                      <th className="border border-slate-800 px-1.5 py-1.5 text-left">Supplier</th>
                      <th className="border border-slate-800 px-1.5 py-1.5 text-left">PAN</th>
                    </>
                  )}
                  <th className="border border-slate-800 px-1.5 py-1.5 text-left">MR No.</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-left">PO No.</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-right">MR Amt (₹)</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-right">TDS 0.1% (₹)</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-center">Status</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-left">Actual Pay Date</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-left">External Ref / Challan</th>
                </tr>
              </thead>
              <tbody>
                {activeEntries.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isSupplierMode ? 9 : 11}
                      className="border border-slate-400 p-4 text-center text-slate-500 font-semibold"
                    >
                      No TDS records match this report criteria.
                    </td>
                  </tr>
                ) : (
                  activeEntries.map((entry, idx) => (
                    <tr key={entry.mr_no}>
                      <td className="border border-slate-400 px-1.5 py-1 text-center font-mono">
                        {idx + 1}
                      </td>
                      <td className="border border-slate-400 px-1.5 py-1 font-mono whitespace-nowrap">
                        {formatDateDdMmYyyyHyphen(entry.tds_deduction_date || entry.arrival_date) || "-"}
                      </td>
                      {!isSupplierMode && (
                        <>
                          <td className="border border-slate-400 px-1.5 py-1 font-bold uppercase">
                            {entry.supplier_name}
                          </td>
                          <td className="border border-slate-400 px-1.5 py-1 font-mono">
                            {entry.supplier_pan || "-"}
                          </td>
                        </>
                      )}
                      <td className="border border-slate-400 px-1.5 py-1 font-mono font-bold whitespace-nowrap">
                        {entry.mr_no}
                      </td>
                      <td className="border border-slate-400 px-1.5 py-1 font-mono whitespace-nowrap">
                        {entry.po_no || "-"}
                      </td>
                      <td className="border border-slate-400 px-1.5 py-1 text-right font-mono tabular-nums">
                        {formatIndianCurrency(entry.mr_amount, true, 2)}
                      </td>
                      <td className="border border-slate-400 px-1.5 py-1 text-right font-mono font-black text-red-700 tabular-nums">
                        {formatIndianCurrency(entry.tds_amount, true, 2)}
                      </td>
                      <td className="border border-slate-400 px-1.5 py-1 text-center font-bold uppercase whitespace-nowrap">
                        {entry.is_eligible
                          ? entry.payment_status === "PAID"
                            ? "DONE"
                            : "PENDING"
                          : "EXCLUDED"}
                      </td>
                      <td className="border border-slate-400 px-1.5 py-1 font-mono whitespace-nowrap">
                        {entry.payment_date ? formatDateDdMmYyyyHyphen(entry.payment_date) : "-"}
                      </td>
                      <td className="border border-slate-400 px-1.5 py-1 font-mono">
                        {[entry.payment_reference, entry.challan_no, entry.payment_voucher_no]
                          .filter(Boolean)
                          .join(" / ") || "-"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-black">
                  <td
                    colSpan={isSupplierMode ? 4 : 6}
                    className="border border-slate-800 px-2 py-2 text-right uppercase"
                  >
                    Grand Totals ({activeEntries.length} MRs · {uniqueSupplierCount} Supplier
                    {uniqueSupplierCount === 1 ? "" : "s"})
                  </td>
                  <td className="border border-slate-800 px-2 py-2 text-right font-mono tabular-nums">
                    {formatIndianCurrency(totalMrAmt, true, 2)}
                  </td>
                  <td className="border border-slate-800 px-2 py-2 text-right font-mono text-red-700 tabular-nums">
                    {formatIndianCurrency(totalTdsAmt, true, 2)}
                  </td>
                  <td colSpan={3} className="border border-slate-800 px-2 py-2 text-left font-mono">
                    Done: {formatIndianCurrency(totalPaidAmt, true, 2)} | Pending:{" "}
                    {formatIndianCurrency(totalPendingAmt, true, 2)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="border border-slate-400 bg-slate-50 px-3 py-2 text-xs">
            <span className="font-bold uppercase text-[10px] text-slate-600 mr-2">
              Total TDS Amount (Words):
            </span>
            <span className="font-black uppercase">
              RUPEES {numberToIndianWords(Math.round(totalTdsAmt))} ONLY
            </span>
          </div>

          {isConfirmationDoc && (
            <div className="border border-slate-300 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-700 text-center">
              TDS payment completed through external software. This document is an internal payment
              status and reconciliation record only.
            </div>
          )}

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

export default TdsSupplierLedgerPrintModal;
