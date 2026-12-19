import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileText, ShieldCheck, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';

export interface PremiumItemSummary {
  grade: string;
  agency?: string;
  marka?: string;
  premium: number;
  rate?: number;
  rowRemarks?: string;
}

export interface PremiumRemarksAckPayload {
  poNo: string;
  mrNo?: string;
  remarks: string;
  premiumItems: PremiumItemSummary[];
  maxPremium: number;
}

/**
 * Canonical P.O. normalizer for lookup & acknowledgment tracking.
 */
export function normalizePoKeyForAck(poNo: unknown): string {
  return String(poNo || '')
    .trim()
    .replace(/^#+/, '')
    .toUpperCase()
    .replace(/\s+/g, '');
}

/**
 * Resolves whether a P.O. has any item with PREMIUM > 0 (or header premium > 0)
 * and fetches the Sauda Check Point `Remarks` text for user acknowledgment.
 */
export async function resolvePoPremiumRemarks(params: {
  poNo: string;
  mrNo?: string;
  poData?: any;
  poItems?: any[];
  saudaCheckPoints?: any[];
  purchaseOrders?: any[];
}): Promise<PremiumRemarksAckPayload | null> {
  const cleanPoNo = String(params.poNo || '').trim();
  if (!cleanPoNo) return null;

  const targetKey = normalizePoKeyForAck(cleanPoNo);
  const findInList = (list?: any[]) =>
    (list || []).find((p) => normalizePoKeyForAck(p?.po_no) === targetKey) || null;

  let scpRecord = findInList(params.saudaCheckPoints);
  const pmRecord = findInList(params.purchaseOrders);

  // Collect candidate item rows from poItems, poData.items/grid_details, or cached lists
  const candidateItems: any[] = [];
  const pushItems = (src: any) => {
    if (!src) return;
    if (Array.isArray(src)) {
      candidateItems.push(...src);
    } else if (typeof src === 'string') {
      try {
        const parsed = JSON.parse(src);
        if (Array.isArray(parsed)) candidateItems.push(...parsed);
      } catch {}
    }
  };

  pushItems(params.poItems);
  pushItems(params.poData?.items);
  pushItems(params.poData?.grid_details);
  pushItems(scpRecord?.items);
  pushItems(scpRecord?.grid_details);
  pushItems(pmRecord?.items);
  pushItems(pmRecord?.grid_details);

  // If items or remarks aren't present in memory, query Sauda Check Point & details directly
  if (supabase && (!scpRecord || candidateItems.length === 0)) {
    try {
      const [{ data: scpDb }, { data: scpDetDb }, { data: pmDetDb }] = await Promise.all([
        supabase
          .from('sauda_check_point')
          .select('po_no, remarks, premium')
          .ilike('po_no', cleanPoNo)
          .limit(1)
          .maybeSingle(),
        supabase
          .from('sauda_check_point_details')
          .select('po_no, grade_name, grade_code, agency_name, marka_name, rate_qntl, premium, remarks')
          .ilike('po_no', cleanPoNo),
        supabase
          .from('purchase_detail_master')
          .select('po_no, grade_name, grade_code, agency_name, marka_name, rate_qntl, premium')
          .ilike('po_no', cleanPoNo),
      ]);

      if (scpDb && !scpRecord) {
        scpRecord = scpDb;
      }
      if (Array.isArray(scpDetDb) && scpDetDb.length > 0) {
        candidateItems.push(...scpDetDb);
      }
      if (Array.isArray(pmDetDb) && pmDetDb.length > 0) {
        candidateItems.push(...pmDetDb);
      }
    } catch (err) {
      console.warn('Unable to query sauda_check_point premium/remarks:', err);
    }
  }

  // Deduplicate/collect items with PREMIUM > 0
  const premiumItemsMap = new Map<string, PremiumItemSummary>();
  let maxPremium = 0;

  for (const row of candidateItems) {
    if (!row || typeof row !== 'object') continue;
    const premVal = Number(row.premium ?? row.premium_amount ?? row.prem ?? 0);
    if (!Number.isFinite(premVal) || premVal <= 0) continue;

    maxPremium = Math.max(maxPremium, premVal);
    const grade = String(
      row.grade_name || row.grade || row.stock_grade_name || row.receipt_grade_name || row.grade_code || 'Grade'
    ).trim();
    const agency = String(row.agency_name || row.agency || '').trim();
    const marka = String(row.marka_name || row.marka || '').trim();
    const rate = Number(row.rate_qntl ?? row.rate ?? row.rate_qt ?? 0) || undefined;
    const rowRemarks = String(row.remarks || row.row_remarks || '').trim();

    const dedupeKey = `${grade.toUpperCase()}|${agency.toUpperCase()}|${premVal}`;
    if (!premiumItemsMap.has(dedupeKey)) {
      premiumItemsMap.set(dedupeKey, {
        grade,
        agency: agency || undefined,
        marka: marka || undefined,
        premium: premVal,
        rate,
        rowRemarks: rowRemarks || undefined,
      });
    }
  }

  const headerPremium = Math.max(
    Number(params.poData?.premium || 0),
    Number(scpRecord?.premium || 0),
    Number(pmRecord?.premium || 0)
  );
  if (Number.isFinite(headerPremium) && headerPremium > 0) {
    maxPremium = Math.max(maxPremium, headerPremium);
  }

  if (maxPremium <= 0 && premiumItemsMap.size === 0) {
    return null;
  }

  // Resolve Sauda Check Point Remarks (preferring sauda_check_point.remarks)
  const resolvedRemarksCandidates = [
    scpRecord?.remarks,
    params.poData?.remarks,
    pmRecord?.remarks,
  ]
    .map((r) => String(r || '').trim())
    .filter(Boolean);

  const rowRemarksUnique = Array.from(
    new Set(
      Array.from(premiumItemsMap.values())
        .map((it) => it.rowRemarks || '')
        .filter(Boolean)
    )
  );

  let remarksText = resolvedRemarksCandidates[0] || rowRemarksUnique.join(' | ');

  // Last-resort lookup if remarksText is still blank (e.g. poData came from purchase_master without remarks)
  if (!remarksText && supabase) {
    try {
      const { data: scpRemarksRow } = await supabase
        .from('sauda_check_point')
        .select('remarks')
        .ilike('po_no', cleanPoNo)
        .limit(1)
        .maybeSingle();
      if (scpRemarksRow?.remarks && String(scpRemarksRow.remarks).trim()) {
        remarksText = String(scpRemarksRow.remarks).trim();
      }
    } catch {}
  }

  if (!remarksText) {
    remarksText = 'No Remarks text was entered in Sauda Check Point for this Premium P.O.';
  }

  return {
    poNo: cleanPoNo,
    mrNo: params.mrNo ? String(params.mrNo).trim() : undefined,
    remarks: remarksText,
    premiumItems: Array.from(premiumItemsMap.values()),
    maxPremium,
  };
}

interface PremiumRemarksAckModalProps {
  info: PremiumRemarksAckPayload | null;
  sectionLabel: 'Payment Operation' | 'Settlement';
  requireAckButtonLabel?: string;
  onAcknowledge: () => void;
  onCancel: () => void;
}

export const PremiumRemarksAckModal: React.FC<PremiumRemarksAckModalProps> = ({
  info,
  sectionLabel,
  requireAckButtonLabel = 'Acknowledge & Proceed',
  onAcknowledge,
  onCancel,
}) => {
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (info) {
      setChecked(false);
    }
  }, [info?.poNo, info?.mrNo, info?.remarks]);

  if (!info) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="premium-remarks-modal-title"
    >
      <div className="bg-white rounded-xl border border-amber-300 shadow-2xl max-w-lg w-full overflow-hidden font-sans">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#8B1E2B] via-[#D94B5A] to-[#8B1E2B] text-white px-5 py-3.5 flex items-center justify-between border-b border-rose-200/30">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-amber-400/20 border border-amber-300/50 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <h3 id="premium-remarks-modal-title" className="text-sm font-black uppercase tracking-wide text-white leading-tight">
                Sauda Premium Remarks Acknowledgment
              </h3>
              <p className="text-[11px] font-semibold text-rose-100">
                {sectionLabel} • Mandatory Verification for P.O. with Premium &gt; 0
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="p-1.5 rounded-lg text-rose-100 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-600" />
              <span className="font-semibold text-slate-500 uppercase text-[10px]">P.O. No:</span>
              <span className="font-mono font-black text-slate-900">{info.poNo}</span>
            </div>
            {info.mrNo && (
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-500 uppercase text-[10px]">M.R. No:</span>
                <span className="font-mono font-black text-rose-800">{info.mrNo}</span>
              </div>
            )}
          </div>

          {/* Sauda Check Point Remarks Box */}
          <div className="bg-amber-50 border-2 border-amber-400 rounded-lg p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-900">
                Sauda Check Point Remarks
              </span>
              <span className="text-[11px] font-mono font-black text-amber-950 bg-amber-200/80 px-2 py-0.5 rounded">
                Max Premium: ₹{info.maxPremium.toLocaleString('en-IN')}
              </span>
            </div>
            <p className="text-sm font-bold text-slate-900 leading-relaxed whitespace-pre-wrap">
              {info.remarks}
            </p>
          </div>

          {/* Premium Items Table */}
          {info.premiumItems.length > 0 && (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="bg-slate-100 px-3 py-1.5 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-600">
                P.O. Matrix Items with Premium &gt; 0
              </div>
              <div className="max-h-40 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                      <th className="py-1.5 px-3">Grade</th>
                      <th className="py-1.5 px-3">Agency</th>
                      <th className="py-1.5 px-3 text-right">Rate / Qtl</th>
                      <th className="py-1.5 px-3 text-right">Premium</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-semibold text-slate-800">
                    {info.premiumItems.map((item, idx) => (
                      <tr key={`${item.grade}-${idx}`}>
                        <td className="py-1.5 px-3 font-bold text-slate-900">{item.grade}</td>
                        <td className="py-1.5 px-3 text-slate-600">{item.agency || '-'}</td>
                        <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                          {item.rate ? `₹${item.rate.toLocaleString('en-IN')}` : '-'}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono font-black text-amber-800 tabular-nums">
                          ₹{item.premium.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Mandatory Acknowledgment Checkbox */}
          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100/70 cursor-pointer transition-colors">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-700 focus:ring-rose-600 cursor-pointer shrink-0"
            />
            <span className="text-xs font-bold text-slate-800 leading-snug">
              I have read and acknowledge the Sauda Check Point Premium Remarks above before processing this P.O. in {sectionLabel}.
            </span>
          </label>
        </div>

        {/* Footer */}
        <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!checked}
            onClick={onAcknowledge}
            className="px-4 py-2 text-xs font-black text-white bg-[#8B1E2B] hover:bg-[#701622] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed rounded-lg shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {checked ? <CheckCircle2 className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
            <span>{requireAckButtonLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
