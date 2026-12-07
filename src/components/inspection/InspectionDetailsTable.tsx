import React from "react";
import { Plus, Printer, Save, Loader2, Sparkles } from "lucide-react";
import {
  InspectionDetailRow,
  InspectionMasterRecord,
  detailFieldsConfig
} from "../../types/inspection.types";
import { InspectionDetailRowItem } from "./InspectionDetailRowItem";
import { InspectionExpandedPanel } from "./InspectionExpandedPanel";

export interface InspectionDetailsTableProps {
  detailRows: InspectionDetailRow[];
  headerForm: Partial<InspectionMasterRecord>;
  isSaving: boolean;
  onDetailChange: (index: number, field: keyof InspectionDetailRow, value: any) => void;
  onToggleExpand: (index: number) => void;
  onDuplicateRow: (index: number) => void;
  onDeleteRow: (index: number) => void;
  onAddRow: () => void;
  onPrintRecord: () => void;
  onSaveForm: () => void;
}

export const InspectionDetailsTable: React.FC<InspectionDetailsTableProps> = ({
  detailRows,
  headerForm,
  isSaving,
  onDetailChange,
  onToggleExpand,
  onDuplicateRow,
  onDeleteRow,
  onAddRow,
  onPrintRecord,
  onSaveForm,
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTableElement>) => {
    if (e.key === "Enter") {
      const target = e.target as HTMLElement;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA")
      ) {
        e.preventDefault();

        const table = e.currentTarget;
        const focusables = Array.from(
          table.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
            "input:not([readonly]):not([disabled]), select:not([disabled]), textarea:not([readonly]):not([disabled])"
          )
        ).filter((el) => {
          return (
            el.tabIndex !== -1 &&
            el.getAttribute("readonly") === null &&
            !el.disabled &&
            (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0)
          );
        });

        const currentIndex = focusables.indexOf(target as any);
        if (currentIndex !== -1) {
          const nextIndex = e.shiftKey ? currentIndex - 1 : currentIndex + 1;
          if (nextIndex >= 0 && nextIndex < focusables.length) {
            focusables[nextIndex].focus();
            if ("select" in focusables[nextIndex] && typeof focusables[nextIndex].select === "function") {
              focusables[nextIndex].select();
            }
          }
        }
      }
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-md overflow-hidden">
      <div className="bg-slate-50 px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-base font-extrabold text-slate-900">Inspection Details</h2>
          {/* <span className="bg-blue-100 text-blue-800 text-xs font-extrabold px-3 py-0.5 rounded-full border border-blue-200">
            {detailRows.length} {detailRows.length === 1 ? "Row" : "Rows"}
          </span> */}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onAddRow}
            className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg flex items-center gap-1 shadow-sm transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Row</span>
          </button>
        </div>
      </div>

      <style>{`
        .table-scroll::-webkit-scrollbar {
          width: 7px;
          height: 11px;
        }
        .inspection-details-table th {
          padding: 8px 5px !important;
          font-size: 12px !important;
          line-height: 1.25 !important;
        }
        .inspection-details-table td {
          padding: 6px 4px !important;
          font-size: 12px !important;
        }
      `}</style>
      <div className="table-scroll overflow-auto max-h-[calc(100vh-180px)] border-t border-slate-200">
        <table className="inspection-details-table table-fixed w-[4505px] text-xs border-separate border-spacing-0" onKeyDown={handleKeyDown}>
          <colgroup>
            {/* Frozen columns: Srl No. through Unit (total = 730px) */}
            <col className="w-[42px]" />
            <col className="w-[86px]" />
            <col className="w-[58px]" />
            <col className="w-[86px]" />
            <col className="w-[64px]" />
            <col className="w-[68px]" />
            <col className="w-[64px]" />
            <col className="w-[68px]" />
            <col className="w-[54px]" />
            <col className="w-[74px]" />
            <col className="w-[66px]" />
            {/* Scrollable columns after Unit (3775px) */}
            <col className="w-[130px]" />
            <col className="w-[130px]" />
            <col className="w-[130px]" />
            <col className="w-[120px]" />
            <col className="w-[120px]" />
            <col className="w-[130px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[140px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[100px]" />
            <col className="w-[90px]" />
            <col className="w-[90px]" />
            <col className="w-[100px]" />
            <col className="w-[90px]" />
            <col className="w-[130px]" />
            <col className="w-[125px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[70px]" />
          </colgroup>
          <thead>
            <tr className="bg-[#1e3a8a] text-white text-[12px] font-bold">
              <th rowSpan={2} className="border-r border-b border-white/20 text-center sticky left-0 bg-[#1e3a8a] z-30">Srl No.</th>
              <th rowSpan={2} className="border-r border-b border-white/20 text-center sticky left-[42px] bg-[#1e3a8a] z-30">Arrival Grade</th>
              <th colSpan={2} className="border-r border-b border-white/20 text-center sticky left-[128px] bg-[#1e3a8a] z-30">Stock Grade</th>
              <th rowSpan={2} className="border-r border-b border-white/20 text-center sticky left-[272px] bg-[#1e3a8a] z-30">Area</th>
              <th rowSpan={2} className="border-r border-b border-white/20 text-center sticky left-[336px] bg-[#1e3a8a] z-30">Agency</th>
              <th rowSpan={2} className="border-r border-b border-white/20 text-center sticky left-[404px] bg-[#1e3a8a] z-30">Marks</th>
              <th rowSpan={2} className="border-r border-b border-white/20 text-center sticky left-[468px] bg-[#1e3a8a] z-30">Crop Year</th>
              <th rowSpan={2} className="border-r border-b border-white/20 text-center sticky left-[536px] bg-[#1e3a8a] z-30">Lot</th>
              <th rowSpan={2} className="border-r border-b border-white/20 text-center sticky left-[590px] bg-[#1e3a8a] z-30">Quantity</th>
              <th rowSpan={2} className="border-r-2 border-r-[#E85A5A] border-b border-white/30 text-center sticky left-[664px] bg-[#1e3a8a] z-30 shadow-[4px_0_8px_-2px_rgba(15,23,42,0.18)]">Unit</th>
              <th rowSpan={2} className="p-2 border-r border-b border-white/20 text-center">Challan Gross Wt. MT.</th>
              <th rowSpan={2} className="p-2 border-r border-b border-white/20 text-center">Receipt Gross Wt. MT.</th>
              <th rowSpan={2} className="p-2 border-r border-b border-white/20 text-center">Gross Weight (Batch)</th>
              <th rowSpan={2} className="p-2 border-r border-b border-white/20 text-center bg-gradient-to-b from-[#065f46] to-[#D94B5A] text-white font-extrabold shadow-inner">
                <div className="flex flex-col items-center justify-center gap-0.5">
                  <span>Add Weight</span>
                  <span className="text-[9px] font-semibold text-emerald-200">M.Ton</span>
                </div>
              </th>
              <th rowSpan={2} className="p-2 border-r border-b border-white/20 text-center bg-gradient-to-b from-[#991b1b] to-[#b91c1c] text-white font-extrabold shadow-inner">
                <div className="flex flex-col items-center justify-center gap-0.5">
                  <span>Less Weight</span>
                  <span className="text-[9px] font-semibold text-rose-200">M.Ton</span>
                </div>
              </th>
              <th rowSpan={2} className="p-2 border-r border-b border-white/20 text-center bg-gradient-to-b from-[#3730a3] to-[#4338ca] text-white font-extrabold shadow-inner">
                <div className="flex flex-col items-center justify-center gap-0.5">
                  <span>Reduced Weight</span>
                  <span className="text-[9px] font-semibold text-indigo-200">M.Ton</span>
                </div>
              </th>
              <th colSpan={3} className="p-2 border-r border-b border-white/20 text-center bg-[#1e40af]">Lorry Moisture Read (%)</th>
              <th colSpan={3} className="p-2 border-r border-b border-white/20 text-center bg-[#1d4ed8]">Insp. Moisture Read (%)</th>
              <th
                colSpan={2}
                className="p-2 border-r border-b border-blue-300 text-center bg-gradient-to-r from-sky-100 via-blue-100 to-indigo-100 text-blue-950 font-black shadow-inner"
              >
                <div className="flex items-center justify-center gap-1">
                  <Sparkles className="w-3 h-3 text-blue-700 fill-blue-500" />
                  <span className="tracking-wide">Moisture %</span>
                </div>
              </th>
              <th colSpan={2} className="p-2 border-r border-b border-white/20 text-center bg-[#1d4ed8]">Dust %</th>
              <th colSpan={2} className="p-2 border-r border-b border-white/20 text-center bg-[#1e40af]">NCV %</th>
              <th colSpan={2} className="p-2 border-r border-b border-white/20 text-center bg-[#1d4ed8]">Grade Down %</th>
              <th rowSpan={2} className="p-2 border-r border-b border-white/20 text-center">Tolerable</th>
              <th rowSpan={2} className="p-2 border-r border-b border-white/20 text-center">Final Receipt Wt. (Claim)</th>
              <th colSpan={4} className="p-2 border-r border-b border-emerald-400 text-center bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 text-white font-black shadow-inner">
                <div className="flex items-center justify-center gap-1">
                  <Sparkles className="w-3 h-3 text-amber-300 fill-amber-300" />
                  <span className="tracking-wide">Mill Settlement %</span>
                </div>
              </th>
              <th colSpan={3} className="p-2 border-r border-b border-white/20 text-center bg-[#1d4ed8]">Ropes</th>
              <th colSpan={3} className="p-2 border-r border-b border-white/20 text-center bg-[#1e40af]">Chotta &amp; Habi Jabi</th>
              <th rowSpan={2} className="p-2 border-r border-b border-white/20 text-center bg-gradient-to-b from-[#1d4ed8] to-[#1e3a8a] text-amber-300">
                <div className="flex flex-col items-center justify-center gap-0.5">
                  <span className="font-black flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                    Premium
                  </span>
                  <span className="text-[9px] font-semibold text-blue-100 opacity-90">(Show Qty in MT)</span>
                </div>
              </th>
              <th rowSpan={2} className="p-2 border-r border-b border-white/20 text-center bg-gradient-to-b from-[#1e40af] to-[#1e3a8a] text-white font-extrabold shadow-inner">
                <div className="flex flex-col items-center justify-center gap-0.5">
                  <span>Amount</span>
                  <span className="text-[9px] font-semibold text-amber-300 font-mono">₹ Total</span>
                </div>
              </th>
              <th rowSpan={2} className="p-2 border-r border-b border-white/20 text-center">Remarks</th>
              <th rowSpan={2} className="p-2 border-r border-b border-white/20 text-center">JCI Remarks</th>
              <th rowSpan={2} className="p-2 border-b border-white/20 text-center">Actions</th>
            </tr>
            <tr className="bg-[#243b68] text-white text-[11px]">
              <th className="border-r border-b border-white/20 text-center sticky left-[128px] bg-[#243b68] z-30">Code</th>
              <th className="border-r border-b border-white/20 text-center sticky left-[186px] bg-[#243b68] z-30">Name</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Min</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Max</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Avg</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Min</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Max</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Avg</th>
              <th className="p-1.5 border-r border-b border-blue-500 text-center bg-blue-900 text-blue-100 font-black" title="Auto-pulled highest value between Lorry Avg and Insp Avg">Act.</th>
              <th className="p-1.5 border-r border-b border-blue-500 text-center bg-blue-900 text-blue-100 font-black" title="Auto-pulled highest value between Lorry Avg and Insp Avg">Claim</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Act.</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Claim</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Act.</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Claim</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Act.</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Claim</th>
              <th className="p-1.5 border-r border-b border-emerald-500 text-center bg-emerald-800 text-emerald-100 font-black" title="Auto-pulled from Moisture % Act.">Moisture</th>
              <th className="p-1.5 border-r border-b border-emerald-500 text-center bg-emerald-800 text-emerald-100 font-black" title="Auto-pulled from Grade Down % Act.">Gr. Down</th>
              <th className="p-1.5 border-r border-b border-emerald-500 text-center bg-emerald-800 text-emerald-100 font-black" title="Auto-pulled from Dust % Act.">Dust</th>
              <th className="p-1.5 border-r border-b border-emerald-500 text-center bg-emerald-800 text-emerald-100 font-black" title="Auto-pulled from NCV % Act.">NCV</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Weight (Kg)</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Tot. Wt. Grd%</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Grade</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Weight (Kg)</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Tot. Wt. Grd%</th>
              <th className="p-1.5 border-r border-b border-white/10 text-center">Grade</th>
            </tr>
          </thead>
          <tbody className="[&_td]:border-b [&_td]:border-slate-200">
            {detailRows.map((row, idx) => (
              <React.Fragment key={idx}>
                <InspectionDetailRowItem
                  row={row}
                  index={idx}
                  headerForm={headerForm}
                  onDetailChange={onDetailChange}
                  onToggleExpand={onToggleExpand}
                  onDuplicateRow={onDuplicateRow}
                  onDeleteRow={onDeleteRow}
                />

                {row.expanded && (
                  <InspectionExpandedPanel
                    row={row}
                    index={idx}
                    configs={detailFieldsConfig}
                    onToggleExpand={onToggleExpand}
                    onDetailChange={onDetailChange}
                  />
                )}
              </React.Fragment>
            ))}

            {/* Final Receipt Total Row */}
            <tr className="border-r border-emerald-600 p-3 text-center font-extrabold text-white">
              <td
                colSpan={9}
                className="text-right font-extrabold text-emerald-900 bg-slate-100 border-r border-slate-200 sticky left-0 z-20"
              >
                Summary Totals:
              </td>
              
              {/* Quantity */}
              <td className="border-x border-emerald-300 bg-emerald-200 text-center font-extrabold text-emerald-950 sticky left-[590px] z-20">
                {detailRows
                  .reduce(
                    (total, item) =>
                      total + (Number(item.quantity) || 0),
                    0
                  )
                  .toFixed(2)}
              </td>

              {/* Unit */}
              <td className="text-center font-extrabold text-emerald-900 bg-slate-100 border-r-2 border-r-[#E85A5A] sticky left-[664px] z-20 shadow-[4px_0_8px_-2px_rgba(15,23,42,0.18)]">
              </td>

              {/* Challan Gross Wt. MT */}
              <td className="border-x border-emerald-300 bg-emerald-200 p-3 text-center font-extrabold text-emerald-950">
                {detailRows
                  .reduce(
                    (total, item) =>
                      total + (Number(item.challan_gross_wt) || 0),
                    0
                  )
                  .toFixed(3)}
              </td>

              {/* Receipt Gross Wt. MT */}
              <td className="border-x border-emerald-300 bg-emerald-200 p-3 text-center font-extrabold text-emerald-950">
                {detailRows
                  .reduce(
                    (total, item) =>
                      total + (Number(item.receipt_gross_wt) || 0),
                    0
                  )
                  .toFixed(3)}
              </td>

              {/* Gross Weight Batch */}
              <td className="border-x border-emerald-300 bg-emerald-200 p-3 text-center font-extrabold text-emerald-950">
                {detailRows
                  .reduce(
                    (total, item) =>
                      total + (Number(item.gross_weight_batch) || 0),
                    0
                  )
                  .toFixed(3)}
              </td>

              {/* Add Weight */}
              <td className="border-x border-emerald-300 bg-emerald-200 p-3 text-center font-extrabold text-emerald-950">
                {detailRows
                  .reduce(
                    (total, item) =>
                      total + (Number(item.add_weight) || 0),
                    0
                  )
                  .toFixed(3)}
              </td>

              {/* Less Weight */}
              <td className="border-x border-emerald-300 bg-emerald-200 p-3 text-center font-extrabold text-emerald-950">
                {detailRows
                  .reduce(
                    (total, item) =>
                      total + (Number(item.less_weight) || 0),
                    0
                  )
                  .toFixed(3)}
              </td>

              {/* Reduced Weight */}
              <td className="border-x border-emerald-300 bg-emerald-200 p-3 text-center font-extrabold text-emerald-950">
                {detailRows
                  .reduce(
                    (total, item) =>
                      total + (Number(item.reduced_weight) || 0),
                    0
                  )
                  .toFixed(3)}
              </td>
              
              {/* Spacer columns */}
              <td
                colSpan={15}
                className="p-3 text-right font-extrabold text-emerald-900 bg-slate-100"
              >
              </td>

              {/* Final Receipt Wt Claim */}
              <td className="border-x border-emerald-300 bg-emerald-200 p-3 text-center font-extrabold text-emerald-950">
                {detailRows
                  .reduce(
                    (total, item) =>
                      total + (Number(item.final_receipt_wt) || 0),
                    0
                  )
                  .toFixed(3)}
              </td>

              {/* Trailing spacer columns for Settlement, Ropes, Chotta, Premium, Amount, Remarks, JCI Remarks, Actions */}
              <td colSpan={15} className="bg-slate-100"></td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* FOOTER BAR */}
      <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex flex-wrap items-center justify-end gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onPrintRecord}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 active:scale-95 text-white font-bold text-xs rounded-lg flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
            title="Print Marks & Quality Received Mill Copy"
          >
            <Printer className="w-4 h-4" />
            <span>Print Slip</span>
          </button>
          <button
            type="button"
            onClick={onSaveForm}
            disabled={isSaving}
            className={`px-5 py-2 font-black text-xs rounded-lg flex items-center gap-1.5 shadow-md transition-all ${
              isSaving
                ? "bg-slate-300 text-slate-500 cursor-not-allowed"
                : "bg-amber-400 hover:bg-amber-300 text-slate-950 active:scale-95 cursor-pointer"
            }`}
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-slate-600" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save Inspection</span>
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
};
