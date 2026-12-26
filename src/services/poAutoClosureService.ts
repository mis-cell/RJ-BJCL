import { supabase } from '../lib/supabase';
import {
  PoAutoClosureResult,
  aggregateFinalizedMrsForPo,
  canonicalMrKeyForClosure,
  evaluatePoAutoClosure,
  extractPoClosureFlags
} from '../lib/poAutoClosure';

function normalizePoKey(val: any): string {
  return String(val || '').trim().toUpperCase();
}

function matchesPo(row: any, poTokens: Set<string>): boolean {
  if (!row || typeof row !== 'object') return false;
  const candidates = [
    row.po_no,
    row.mill_po_no,
    row.contract_no,
    row.contract_po_no,
    row.sauda_no,
    row.ptf_no
  ];
  for (const c of candidates) {
    const k = normalizePoKey(c);
    if (k && poTokens.has(k)) return true;
  }
  return false;
}

async function safeUpdatePoClosureColumns(
  table: string,
  matchCol: string,
  matchVal: string,
  fullPayload: Record<string, any>,
  fallbackPayload: Record<string, any>
): Promise<boolean> {
  if (!supabase || !matchVal) return false;
  const { error } = await supabase.from(table).update(fullPayload).eq(matchCol, matchVal);
  if (!error) return true;
  const msg = String(error.message || '').toLowerCase();
  if (msg.includes('column') || msg.includes('schema cache') || msg.includes('does not exist')) {
    const { error: fbErr } = await supabase.from(table).update(fallbackPayload).eq(matchCol, matchVal);
    return !fbErr;
  }
  return false;
}

async function recordPoAutoClosureAudit(params: {
  poNo: string;
  saudaNo?: string;
  previousStatus: string;
  result: PoAutoClosureResult;
  triggerSource: string;
}): Promise<void> {
  if (!supabase) return;
  const { poNo, saudaNo, previousStatus, result, triggerSource } = params;
  const auditRow = {
    po_no: poNo,
    sauda_no: saudaNo || null,
    previous_status: previousStatus || null,
    new_status: result.status.toLowerCase(),
    closure_rule: result.closureRule,
    reason: result.reason,
    contract_qty_mt: result.contractQtyMt,
    net_received_mt: result.netReceivedQtyMt,
    balance_mt: result.balanceQtyMt,
    contract_lorries: result.contractLorries,
    received_lorries: result.receivedLorries,
    trigger_source: triggerSource,
    closed_at: result.evaluatedAt
  };

  try {
    const { error } = await supabase.from('po_auto_closure_audit').insert(auditRow);
    if (!error) return;
  } catch {
    // fallback to app_audit_logs below
  }

  try {
    await supabase.from('app_audit_logs').insert({
      id: `PO_CLOSURE_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      module: 'Sauda Check Point',
      entity_name: 'Purchase Order Auto-Closure',
      record_id: poNo,
      action: result.isClosed ? 'AUTO_CLOSE' : 'RECALCULATE_OPEN',
      field_name: 'status',
      field_label: 'PO Closure Status',
      old_value: previousStatus || 'unknown',
      new_value: result.status,
      user_name: 'SYSTEM',
      user_role: 'AUTO_CLOSURE',
      remarks: `${result.reason} | Trigger: ${triggerSource} | Net Received: ${result.netReceivedQtyMt.toFixed(3)} / ${result.contractQtyMt.toFixed(3)} MT | Balance: ${result.balanceQtyMt.toFixed(3)} MT | Lorries: ${result.receivedLorries}/${result.contractLorries}`
    });
  } catch {
    // non-blocking audit write
  }
}

/**
 * Recalculates PO closure status from live finalized MR data in Supabase,
 * synchronizes sauda_check_point / purchase_master status, and records
 * an audit trail entry whenever closure status transitions.
 *
 * Always preserves manually closed POs, cancelled POs, and explicit admin
 * reopen overrides. Safe to call after any MR create/finalize/edit/cancel/delete.
 */
export async function recalculateAndSyncPoClosureStatus(
  rawPoNo: string | null | undefined,
  triggerSource: string = 'MR_EVENT'
): Promise<PoAutoClosureResult | null> {
  const poNo = String(rawPoNo || '').trim();
  if (!poNo || !supabase) return null;

  try {
    // 1. Load PO header from sauda_check_point (preferred) or purchase_master
    const [{ data: scpRow }, { data: pmRow }] = await Promise.all([
      supabase.from('sauda_check_point').select('*').eq('po_no', poNo).maybeSingle(),
      supabase.from('purchase_master').select('*').eq('po_no', poNo).maybeSingle()
    ]);

    const po = scpRow || pmRow;
    if (!po) return null;

    const poTokens = new Set<string>(
      [po.po_no, po.contract_po_no, po.sauda_no, po.ptf_no].map(normalizePoKey).filter(Boolean)
    );
    const { isCancelled, isExplicitlyReopened, isManuallyClosed } = extractPoClosureFlags(po);
    const contractQtyMt = Number(po.total_contract_mt || po.contract_weight_mt || po.total_wt_in_ton || 0) || 0;
    const contractLorries = Math.max(
      1,
      parseInt(String(po.total_lorries || po.total_no_of_lorries || po.no_of_lorries || po.lorries || 1), 10) || 1
    );

    // 2. Fetch finalized MRs for this PO (parallel, filtered strictly)
    const poTokenList = Array.from(poTokens);
    const orExprPo = poTokenList
      .flatMap((t) => [`po_no.eq.${t}`, `contract_po_no.eq.${t}`, `sauda_no.eq.${t}`])
      .join(',');
    const orExprInsp = poTokenList
      .flatMap((t) => [`po_no.eq.${t}`, `mill_po_no.eq.${t}`])
      .join(',');

    const [
      finalsRes,
      matInspRes,
      millInspRes,
      settRes
    ] = await Promise.all([
      supabase.from('final_arrival').select('*').or(orExprPo).then((r) => r.data || [], () => []),
      supabase.from('material_inspection').select('*').or(orExprInsp).then((r) => r.data || [], () => []),
      supabase.from('mill_inspection_master').select('*').or(orExprInsp).then((r) => r.data || [], () => []),
      supabase.from('mr_settlement_master').select('*').or(orExprPo).then((r) => r.data || [], () => [])
    ]);

    const finals = (finalsRes || []).filter((r: any) => matchesPo(r, poTokens));
    const inspections = [...(matInspRes || []), ...(millInspRes || [])].filter((r: any) => matchesPo(r, poTokens));
    const settlements = (settRes || []).filter((r: any) => matchesPo(r, poTokens));

    // Fetch detail rows only for matched inspections if needed for net weight
    const mrNosForDetails = Array.from(
      new Set(inspections.map((i: any) => String(i.mr_no || i.arrival_no || '').trim()).filter(Boolean))
    );
    const inspectionDetailsByMr = new Map<string, any[]>();
    if (mrNosForDetails.length > 0) {
      const [matDet, millDet] = await Promise.all([
        supabase.from('material_inspection_details').select('*').in('mr_no', mrNosForDetails).then((r) => r.data || [], () => []),
        supabase.from('mill_inspection_detail').select('*').in('mr_no', mrNosForDetails).then((r) => r.data || [], () => [])
      ]);
      [...(matDet || []), ...(millDet || [])].forEach((d: any) => {
        const mk = canonicalMrKeyForClosure(d.mr_no || d.arrival_no);
        if (!mk) return;
        const arr = inspectionDetailsByMr.get(mk) || [];
        arr.push(d);
        inspectionDetailsByMr.set(mk, arr);
      });
    }

    const agg = aggregateFinalizedMrsForPo({
      finals,
      inspections,
      inspectionDetailsByMr,
      settlements
    });

    const result = evaluatePoAutoClosure({
      contractQtyMt,
      contractLorries,
      receivedLorries: agg.receivedLorries,
      netReceivedQtyMt: agg.netReceivedQtyMt,
      isManuallyClosed,
      isExplicitlyReopened,
      isCancelled
    });

    // 3. Do NOT overwrite manually closed, cancelled, or explicitly reopened POs
    if (isCancelled || isExplicitlyReopened || isManuallyClosed) {
      return result;
    }

    const prevStatus = String(po.status || '').trim().toLowerCase();
    const shouldBeClosed = result.isClosed;
    const prevWasClosed = po.is_closed === true || prevStatus === 'closed';
    const prevReason = String(po.auto_closure_reason || '').trim();

    if (shouldBeClosed && (!prevWasClosed || prevReason !== result.reason)) {
      const fullClosePayload = {
        is_closed: true,
        pending: false,
        status: 'closed',
        auto_closed_at: result.evaluatedAt,
        auto_closure_reason: result.reason,
        auto_closed_received_mt: result.netReceivedQtyMt,
        auto_closed_balance_mt: result.balanceQtyMt,
        auto_closed_lorries: `${result.receivedLorries}/${result.contractLorries}`
      };
      const fallbackClosePayload = {
        is_closed: true,
        pending: false,
        status: 'closed'
      };
      await Promise.all([
        scpRow ? safeUpdatePoClosureColumns('sauda_check_point', 'po_no', po.po_no, fullClosePayload, fallbackClosePayload) : Promise.resolve(false),
        pmRow ? safeUpdatePoClosureColumns('purchase_master', 'po_no', po.po_no, fullClosePayload, fallbackClosePayload) : Promise.resolve(false)
      ]);

      await recordPoAutoClosureAudit({
        poNo: po.po_no,
        saudaNo: po.sauda_no || po.contract_po_no,
        previousStatus: prevStatus || 'open',
        result,
        triggerSource
      });

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sauda_status_changed', {
          detail: {
            po_no: po.po_no,
            sauda_no: po.sauda_no || po.contract_po_no,
            status: 'closed',
            auto_closed: true,
            reason: result.reason
          }
        }));
      }
    } else if (!shouldBeClosed && (prevWasClosed || prevStatus === 'settled' || prevStatus === 'completed')) {
      // MR was cancelled/deleted/edited leaving balance >= 8 MT and lorries < contract
      const fullOpenPayload = {
        is_closed: false,
        pending: true,
        status: 'pending',
        auto_closed_at: null,
        auto_closure_reason: null,
        auto_closed_received_mt: result.netReceivedQtyMt,
        auto_closed_balance_mt: result.balanceQtyMt,
        auto_closed_lorries: `${result.receivedLorries}/${result.contractLorries}`
      };
      const fallbackOpenPayload = {
        is_closed: false,
        pending: true,
        status: 'pending'
      };
      await Promise.all([
        scpRow ? safeUpdatePoClosureColumns('sauda_check_point', 'po_no', po.po_no, fullOpenPayload, fallbackOpenPayload) : Promise.resolve(false),
        pmRow ? safeUpdatePoClosureColumns('purchase_master', 'po_no', po.po_no, fullOpenPayload, fallbackOpenPayload) : Promise.resolve(false)
      ]);

      await recordPoAutoClosureAudit({
        poNo: po.po_no,
        saudaNo: po.sauda_no || po.contract_po_no,
        previousStatus: prevStatus || 'closed',
        result,
        triggerSource
      });

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sauda_status_changed', {
          detail: {
            po_no: po.po_no,
            sauda_no: po.sauda_no || po.contract_po_no,
            status: 'pending',
            auto_closed: false,
            reason: result.reason
          }
        }));
      }
    }

    return result;
  } catch (err) {
    console.warn('[poAutoClosureService] Failed to recalculate PO closure status:', err);
    return null;
  }
}
