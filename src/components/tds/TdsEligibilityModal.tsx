import React from "react";
import { AlertTriangle, CheckCircle2, FileText, ArrowRight, X } from "lucide-react";
import { formatIndianCurrency } from "../../lib/utils";
import { TdsPostSettlementResult, getFinancialYearBounds } from "../../services/tdsService";

interface TdsEligibilityModalProps {
  info: TdsPostSettlementResult | null;
  onClose: () => void;
  onOpenTdsModule?: () => void;
}

export const TdsEligibilityModal: React.FC<TdsEligibilityModalProps> = ({
  info,
  onClose,
  onOpenTdsModule,
}) => {
  if (!info || !info.eligible) return null;

  const bounds = getFinancialYearBounds(info.financialYear);

  const handleGoToTds = () => {
    onClose();
    if (onOpenTdsModule) {
      onOpenTdsModule();
    } else if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("app-navigate", { detail: { page: "tds_module" } })
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[260] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tds-eligible-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-300 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="bg-red-700 text-white px-4 py-3 flex items-center justify-between border-b border-red-800">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-200 shrink-0" />
            <div>
              <h3
                id="tds-eligible-modal-title"
                className="text-sm font-black uppercase tracking-wider leading-tight"
              >
                TDS Deduction Applicable (0.1%)
              </h3>
              <p className="text-[11px] text-red-100 font-medium">
                FY {bounds.fy} ({bounds.displayLabel}) • Supplier crossed ₹50,00,000 limit
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-red-100 hover:text-white hover:bg-red-800 cursor-pointer"
            aria-label="Close TDS notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div className="bg-red-50 border border-red-200 p-3 text-xs text-red-900 leading-relaxed">
            This M.R. settlement is eligible for <strong>0.1% TDS deduction</strong> because{" "}
            <strong className="uppercase">{info.supplierName}</strong> has exceeded{" "}
            <strong>₹50,00,000.00</strong> in cumulative settled Total MR Amount during{" "}
            <strong>FY {bounds.fy}</strong>. An entry has been recorded in the TDS Ledger.
          </div>

          <div className="border border-slate-200 divide-y divide-slate-200 text-xs">
            <div className="grid grid-cols-2 px-3 py-2 bg-slate-50">
              <span className="font-bold text-slate-500 uppercase text-[10px]">Supplier</span>
              <span className="font-black text-slate-900 text-right uppercase">
                {info.supplierName}
              </span>
            </div>
            {info.supplierPan ? (
              <div className="grid grid-cols-2 px-3 py-2">
                <span className="font-bold text-slate-500 uppercase text-[10px]">PAN No.</span>
                <span className="font-mono font-bold text-slate-800 text-right">
                  {info.supplierPan}
                </span>
              </div>
            ) : null}
            <div className="grid grid-cols-2 px-3 py-2">
              <span className="font-bold text-slate-500 uppercase text-[10px]">M.R. Number</span>
              <span className="font-mono font-black text-red-700 text-right">{info.mrNo}</span>
            </div>
            <div className="grid grid-cols-2 px-3 py-2">
              <span className="font-bold text-slate-500 uppercase text-[10px]">P.O. Number</span>
              <span className="font-mono font-bold text-slate-800 text-right">
                {info.poNo || "-"}
              </span>
            </div>
            <div className="grid grid-cols-2 px-3 py-2">
              <span className="font-bold text-slate-500 uppercase text-[10px]">
                This Total MR Amount
              </span>
              <span className="font-mono font-bold text-slate-900 text-right tabular-nums">
                {formatIndianCurrency(info.mrAmount, true, 2)}
              </span>
            </div>
            <div className="grid grid-cols-2 px-3 py-2 bg-slate-50">
              <span className="font-bold text-slate-500 uppercase text-[10px]">
                FY Cumulative MR Total ({info.totalEligibleMrsForSupplier} MRs)
              </span>
              <span className="font-mono font-black text-slate-900 text-right tabular-nums">
                {formatIndianCurrency(info.supplierFyTotal, true, 2)}
              </span>
            </div>
            <div className="grid grid-cols-2 px-3 py-2.5 bg-red-50">
              <span className="font-black text-red-800 uppercase text-[11px] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" /> TDS Deducted @ 0.1%
              </span>
              <span className="font-mono font-black text-red-700 text-sm text-right tabular-nums">
                {formatIndianCurrency(info.tdsAmount, true, 2)}
              </span>
            </div>
          </div>

          {info.tdsVoucherNo ? (
            <div className="text-[11px] text-slate-500 flex items-center justify-between font-mono">
              <span>TDS Voucher Ref:</span>
              <span className="font-bold text-slate-800">{info.tdsVoucherNo}</span>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleGoToTds}
            className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer"
          >
            Open TDS Module <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" /> OK, Understood
          </button>
        </div>
      </div>
    </div>
  );
};

export default TdsEligibilityModal;
