/**
 * Centralized Sauda / Purchase Order Automatic Closure Engine
 *
 * Single source of truth for both Sauda Check Point and Reports.
 *
 * Closure Rules (OR logic — ANY ONE condition closes the PO):
 *   1. All contracted lorries received (receivedLorries >= contractLorries)
 *   2. Balance quantity strictly less than 8 MT (contractQtyMt - netReceivedQtyMt < 8)
 *   3. Total net received quantity equals contract quantity (balance === 0)
 *   4. Total net received quantity exceeds contract quantity (balance < 0)
 *
 * Manual close (is_closed === true / status === 'closed') and explicit admin reopen
 * overrides (is_reopened === true / status === 'open' / non-empty open_remarks)
 * are always preserved.
 *
 * Only valid, finalized Material Receipts (excluding cancelled, deleted, rejected,
 * void, draft, and duplicate MRs) and cumulative NET received quantities are used.
 * Gross weights, estimated lorry weights, and dispatch quantities are never used
 * for closure evaluation.
 */

import { extractFinalArrivalMrNo } from './mrNumberUtils';

export const PO_AUTO_CLOSE_BALANCE_THRESHOLD_MT = 8;

export type PoClosureStatus = 'OPEN' | 'CLOSED' | 'CANCELLED';

export type PoClosureRule =
  | 'OPEN'
  | 'CANCELLED'
  | 'MANUAL_REOPEN_OVERRIDE'
  | 'MANUAL_CLOSE'
  | 'ALL_LORRIES_RECEIVED'
  | 'RECEIVED_EXCEEDS_CONTRACT'
  | 'RECEIVED_EQUALS_CONTRACT'
  | 'BALANCE_BELOW_THRESHOLD';

export interface PoAutoClosureInput {
  contractQtyMt: number;
  contractLorries: number;
  receivedLorries: number;
  netReceivedQtyMt: number;
  isManuallyClosed?: boolean;
  isExplicitlyReopened?: boolean;
  isCancelled?: boolean;
  thresholdMt?: number;
}

export interface PoAutoClosureResult {
  status: PoClosureStatus;
  isClosed: boolean;
  isAutoClosed: boolean;
  closureRule: PoClosureRule;
  reason: string;
  contractQtyMt: number;
  netReceivedQtyMt: number;
  /** Signed balance: contractQtyMt - netReceivedQtyMt (negative when over-received) */
  balanceQtyMt: number;
  /** Non-negative pending quantity for Outstanding Quantity reports (never < 0) */
  pendingQtyMt: number;
  contractLorries: number;
  receivedLorries: number;
  thresholdMt: number;
  evaluatedAt: string;
}

export function roundMt3(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

export function toMtSafeForClosure(raw: any): number {
  const n = Number(raw || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n >= 500) return n / 1000; // kg -> MT
  if (n > 50 && n < 500) return n / 10; // quintals -> MT
  return n; // already MT
}

const INVALID_MR_STATUSES = new Set([
  'CANCELLED',
  'CANCELED',
  'VOID',
  'DELETED',
  'REJECTED',
  'DRAFT',
  'RETURNED',
  'INACTIVE'
]);

/**
 * Returns true only for valid, finalized MR records.
 * Excludes cancelled, deleted, rejected, void, draft, and returned MRs.
 */
export function isValidFinalizedMrRecord(record: any): boolean {
  if (!record || typeof record !== 'object') return false;
  if (
    record.is_cancelled === true ||
    record.is_deleted === true ||
    record.deleted === true ||
    record.is_rejected === true ||
    record.is_void === true
  ) {
    return false;
  }
  if (record.deleted_at) return false;
  const st = String(record.status || record.approval_status || '').trim().toUpperCase();
  if (st && INVALID_MR_STATUSES.has(st)) return false;
  return true;
}

/**
 * Canonical deduplication key for an MR / finalized lorry receipt.
 * Normalizes formats like "MR00123", "MR-123", "00123" -> "MR_123".
 * Ignores blank, "-", "N/A", and temporary arrival tokens starting with "AR".
 */
export function canonicalMrKeyForClosure(rawMr: any): string {
  const s = String(rawMr || '').trim().toUpperCase();
  if (!s || s === '-' || s === 'N/A' || s === 'NONE' || s === 'NULL') return '';
  if (/^AR\d*/.test(s)) return '';
  const seq = s.match(/(\d+)$/);
  return seq ? `MR_${parseInt(seq[1], 10)}` : s;
}

/**
 * Returns the first valid canonical MR key across ordered candidate fields.
 * Prevents legacy rows where e.g. final_arrival.mr_no = 'AR01377' while
 * final_arrival.final_arrival_no = 'MR01377' from resolving to '' and getting
 * double-counted under a synthetic fallback key.
 */
export function resolveClosureMrKey(...candidates: any[]): string {
  for (const candidate of candidates) {
    const key = canonicalMrKeyForClosure(candidate);
    if (key) return key;
  }
  return '';
}

/**
 * Extracts strictly the NET received weight (in MT) from a finalized inspection row
 * or its detail rows. Never falls back to gross weight, challan gross weight,
 * estimated lorry weight, or dispatch quantity.
 */
function firstPositiveMt(...candidates: any[]): number {
  for (const raw of candidates) {
    const mt = toMtSafeForClosure(raw);
    if (mt > 0) return mt;
  }
  return 0;
}

export function extractInspectionNetWeightMt(insp: any, detailRows: any[] = []): number {
  if (!insp && (!detailRows || detailRows.length === 0)) return 0;

  let rows: any[] = [];
  const rawGrid = insp?.grid_details || insp?.details;
  if (rawGrid) {
    try {
      const parsed = typeof rawGrid === 'string' ? JSON.parse(rawGrid) : rawGrid;
      if (Array.isArray(parsed) && parsed.length > 0) rows = parsed;
    } catch {
      rows = [];
    }
  }
  if (rows.length === 0 && Array.isArray(detailRows) && detailRows.length > 0) {
    rows = detailRows;
  }

  if (rows.length > 0) {
    const seenSrl = new Set<string>();
    const targetMrKey = canonicalMrKeyForClosure(insp?.mr_no || insp?.arrival_no);
    let netSum = 0;
    rows.forEach((it: any, idx: number) => {
      if (!it || typeof it !== 'object') return;
      if (it.mr_no && targetMrKey) {
        const itMk = canonicalMrKeyForClosure(it.mr_no);
        if (itMk && itMk !== targetMrKey) return;
      }
      const netVal = firstPositiveMt(
        it.final_receipt_wt,
        it.reduced_weight,
        it.netto_pnto,
        it.net_weight
      );
      if (netVal <= 0) return;
      const srlKey =
        it.srl_no !== undefined && it.srl_no !== null && String(it.srl_no).trim() !== ''
          ? `SRL_${String(it.srl_no).trim()}`
          : `ROW_${idx}_${netVal.toFixed(3)}`;
      if (seenSrl.has(srlKey)) return;
      seenSrl.add(srlKey);
      netSum += netVal;
    });
    if (netSum > 0) return roundMt3(netSum);
  }

  return roundMt3(
    firstPositiveMt(
      insp?.final_receipt_wt,
      insp?.total_final_receipt_wt,
      insp?.reduced_weight,
      insp?.weight_reduced,
      insp?.net_weight
    )
  );
}

/**
 * Extracts strictly the NET received weight (in MT) from a finalized final_arrival row.
 * Never falls back to gross weight, estimated lorry weight, or dispatch quantity.
 */
export function extractFinalArrivalNetWeightMt(fa: any): number {
  if (!fa) return 0;
  if (Number(fa.final_weight_mt) > 0) return roundMt3(toMtSafeForClosure(fa.final_weight_mt));
  if (Number(fa.received_weight_mt) > 0) return roundMt3(toMtSafeForClosure(fa.received_weight_mt));
  if (Number(fa.weight_qtl) > 0) return roundMt3(Number(fa.weight_qtl) / 10);
  if (Number(fa.electronic_net_weight) > 0) return roundMt3(toMtSafeForClosure(fa.electronic_net_weight));
  if (Number(fa.supplier_net_weight) > 0) return roundMt3(toMtSafeForClosure(fa.supplier_net_weight));
  if (Number(fa.final_receipt_wt) > 0) return roundMt3(toMtSafeForClosure(fa.final_receipt_wt));
  if (Number(fa.weight_reduced) > 0) return roundMt3(toMtSafeForClosure(fa.weight_reduced));
  if (Number(fa.net_weight) > 0) return roundMt3(toMtSafeForClosure(fa.net_weight));
  return 0;
}

/**
 * Extracts the best available NET received weight (in MT) from a settled MR row.
 */
export function extractSettlementNetWeightMt(s: any): number {
  if (!s) return 0;
  return roundMt3(
    firstPositiveMt(
      s.final_weight,
      s.final_weight_mt,
      s.settled_weight,
      s.net_weight,
      s.weight_mt,
      Number(s.total_weight_qtl) > 0 ? Number(s.total_weight_qtl) / 10 : 0
    )
  );
}

export interface AggregatedPoFinalizedMrs {
  receivedLorries: number;
  netReceivedQtyMt: number;
  mrKeys: string[];
  mrNos: string[];
  perMrNetMt: Record<string, number>;
}

/**
 * Deduplicates valid, finalized MRs for a single PO and calculates cumulative
 * net received quantity (MT) and unique received lorry count.
 *
 * Priority per canonical MR key:
 *   1. Mill Inspection net received weight (final_receipt_wt / reduced_weight)
 *   2. Settlement net weight (only if inspection net weight missing)
 *   3. Final Arrival net weight (only if inspection & settlement net weight missing)
 *
 * Never sums duplicate entries of the same MR and never counts unfinalized
 * temporary arrivals or cancelled/deleted/rejected/void MRs.
 */
export function aggregateFinalizedMrsForPo(params: {
  finals?: any[];
  inspections?: any[];
  inspectionDetailsByMr?: Map<string, any[]>;
  settlements?: any[];
}): AggregatedPoFinalizedMrs {
  const inspByMr = new Map<string, number>();
  const settByMr = new Map<string, number>();
  const faByMr = new Map<string, number>();
  const inspMrKeys = new Set<string>();
  const inspMrDisplayMap = new Map<string, string>();
  const finalArrivalMrKeys = new Set<string>();
  const finalArrivalMrDisplayMap = new Map<string, string>();
  const allMrKeys = new Set<string>();

  (params.inspections || []).forEach((insp: any, idx: number) => {
    if (!isValidFinalizedMrRecord(insp)) return;
    const rawMr = String(insp.mr_no || insp.final_arrival_no || insp.arrival_no || '').trim().replace(/^#+/, '').toUpperCase();
    const mk =
      resolveClosureMrKey(insp.mr_no, insp.final_arrival_no, insp.arrival_no) ||
      (insp.id ? `INSP_${String(insp.id).trim().toUpperCase()}` : `INSP_${idx}`);
    inspMrKeys.add(mk);
    if (rawMr && rawMr.startsWith('MR') && !inspMrDisplayMap.has(mk)) {
      inspMrDisplayMap.set(mk, rawMr);
    }
    allMrKeys.add(mk);
    const detailRows = params.inspectionDetailsByMr?.get(mk) || [];
    const netMt = extractInspectionNetWeightMt(insp, detailRows);
    if (netMt > 0) {
      const prev = inspByMr.get(mk) || 0;
      if (netMt > prev) inspByMr.set(mk, netMt);
    }
  });

  (params.settlements || []).forEach((s: any) => {
    if (!isValidFinalizedMrRecord(s)) return;
    const mk = resolveClosureMrKey(s.mr_no, s.final_arrival_no, s.arrival_no);
    if (!mk) return;
    allMrKeys.add(mk);
    const netMt = extractSettlementNetWeightMt(s);
    if (netMt > 0) {
      const prev = settByMr.get(mk) || 0;
      if (netMt > prev) settByMr.set(mk, netMt);
    }
  });

  (params.finals || []).forEach((fa: any) => {
    if (!isValidFinalizedMrRecord(fa)) return;
    const finalMrNo = extractFinalArrivalMrNo(fa);
    const mk = finalMrNo ? resolveClosureMrKey(finalMrNo) : '';
    if (!mk) return;
    finalArrivalMrKeys.add(mk);
    if (!finalArrivalMrDisplayMap.has(mk)) {
      finalArrivalMrDisplayMap.set(mk, finalMrNo);
    }
    allMrKeys.add(mk);
    const netMt = extractFinalArrivalNetWeightMt(fa);
    if (netMt > 0) {
      const prev = faByMr.get(mk) || 0;
      if (netMt > prev) faByMr.set(mk, netMt);
    }
  });

  const perMrNetMt: Record<string, number> = {};
  let totalNetMt = 0;
  allMrKeys.forEach((mk) => {
    const netMt = inspByMr.get(mk) ?? settByMr.get(mk) ?? faByMr.get(mk) ?? 0;
    perMrNetMt[mk] = roundMt3(netMt);
    totalNetMt += netMt;
  });

  // Authoritative Lorry Status MR count & MR numbers come strictly from Final Arrival "M.R. No." column
  // (falling back to Mill Inspection MR numbers only when no Final Arrival MR exists for the PO).
  const useFinalArrival = finalArrivalMrKeys.size > 0;
  const lorryMrKeys = useFinalArrival ? finalArrivalMrKeys : inspMrKeys;
  const displayMap = useFinalArrival ? finalArrivalMrDisplayMap : inspMrDisplayMap;
  const mrNos = Array.from(displayMap.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );

  return {
    receivedLorries: lorryMrKeys.size,
    netReceivedQtyMt: roundMt3(totalNetMt),
    mrKeys: Array.from(lorryMrKeys),
    mrNos,
    perMrNetMt
  };
}

/**
 * Parses open_remarks JSON safely.
 */
export function parseOpenRemarks(raw: any): Record<string, any> | null {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return Object.keys(raw).length > 0 ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length > 0) {
        return parsed;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export const PO_REOPEN_OVERRIDE_HOURS = 24;
export const PO_REOPEN_OVERRIDE_MS = PO_REOPEN_OVERRIDE_HOURS * 60 * 60 * 1000;

/**
 * Extracts reopen timestamp (epoch ms) from open_remarks (opened_at / timestamp / formatted_time)
 * or fallback po.reopened_at field. Returns null if no valid timestamp is present.
 */
export function extractReopenedAtMs(po: any, parsedOpenRemarks: Record<string, any> | null): number | null {
  const candidates = [
    parsedOpenRemarks?.opened_at,
    parsedOpenRemarks?.timestamp,
    po?.reopened_at
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const ms = new Date(raw).getTime();
    if (Number.isFinite(ms) && ms > 0) return ms;
  }

  // Fallback: parse DD/MM/YYYY, HH:mm am/pm formatted_time (saved in IST)
  const fmt = String(parsedOpenRemarks?.formatted_time || '').trim();
  if (fmt) {
    const m = fmt.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[\s,]+(\d{1,2}):(\d{2})(?:\s*(am|pm))?)?/i);
    if (m) {
      const day = parseInt(m[1], 10);
      const month = parseInt(m[2], 10) - 1;
      const year = parseInt(m[3], 10);
      let hour = m[4] ? parseInt(m[4], 10) : 0;
      const minute = m[5] ? parseInt(m[5], 10) : 0;
      const ampm = m[6]?.toLowerCase();
      if (ampm === 'pm' && hour < 12) hour += 12;
      if (ampm === 'am' && hour === 12) hour = 0;
      const istMs = Date.UTC(year, month, day, hour - 5, minute - 30);
      if (Number.isFinite(istMs) && istMs > 0) return istMs;
    }
  }

  return null;
}

/**
 * Returns true if a manual reopen override is currently active (within 24 hours of reopen).
 * After 24 hours, the override expires and normal auto-closure logic applies again.
 */
export function isReopenOverrideActive(
  po: any,
  parsedOpenRemarks: Record<string, any> | null,
  nowMs: number = Date.now()
): boolean {
  const hasReopenFlag =
    po?.is_reopened === true ||
    po?.reopened === true ||
    Boolean(parsedOpenRemarks);
  if (!hasReopenFlag) return false;

  const reopenedAtMs = extractReopenedAtMs(po, parsedOpenRemarks);
  if (reopenedAtMs === null) {
    // No reopen timestamp recorded — preserve override safely
    return true;
  }
  return (nowMs - reopenedAtMs) < PO_REOPEN_OVERRIDE_MS;
}

/**
 * Reads manual/override closure flags from a PO header row without blindly
 * treating legacy status='completed' or status='settled' as closed when
 * lorries and >= 8 MT remain pending.
 *
 * Manual reopen overrides automatically expire after 24 hours, after which
 * the PO is evaluated using the standard auto-closure logic.
 */
export function extractPoClosureFlags(po: any, nowMs: number = Date.now()): {
  isCancelled: boolean;
  isExplicitlyReopened: boolean;
  isReopenExpired: boolean;
  reopenedAtMs: number | null;
  isManuallyClosed: boolean;
  parsedOpenRemarks: Record<string, any> | null;
} {
  const statusLower = String(po?.status || '').trim().toLowerCase();
  const isCancelled = statusLower === 'cancelled' || po?.is_cancelled === true;
  const parsedOpenRemarks = parseOpenRemarks(po?.open_remarks);

  const hasReopenFlag =
    !isCancelled &&
    statusLower !== 'closed' &&
    (po?.is_reopened === true ||
      po?.reopened === true ||
      Boolean(parsedOpenRemarks));

  const reopenedAtMs = hasReopenFlag ? extractReopenedAtMs(po, parsedOpenRemarks) : null;
  const isReopenExpired = Boolean(
    hasReopenFlag &&
    reopenedAtMs !== null &&
    (nowMs - reopenedAtMs) >= PO_REOPEN_OVERRIDE_MS
  );
  const isExplicitlyReopened = hasReopenFlag && !isReopenExpired;

  const autoReasonStr = String(po?.auto_closure_reason || '').trim();
  const isPersistedBalanceAutoClose = /^Auto-closed:\s*Remaining balance\b/i.test(autoReasonStr);

  const isManuallyClosed =
    !isCancelled &&
    !isExplicitlyReopened &&
    !isPersistedBalanceAutoClose &&
    (po?.is_closed === true || po?.sauda_closed === true || statusLower === 'closed');

  return {
    isCancelled,
    isExplicitlyReopened,
    isReopenExpired,
    reopenedAtMs,
    isManuallyClosed,
    parsedOpenRemarks
  };
}

/**
 * Centralized PO Auto-Closure Evaluation (pure, deterministic, testable).
 */
export function evaluatePoAutoClosure(input: PoAutoClosureInput): PoAutoClosureResult {
  const thresholdMt =
    typeof input.thresholdMt === 'number' && Number.isFinite(input.thresholdMt)
      ? input.thresholdMt
      : PO_AUTO_CLOSE_BALANCE_THRESHOLD_MT;

  const contractQtyMt = Math.max(0, roundMt3(input.contractQtyMt));
  const netReceivedQtyMt = Math.max(0, roundMt3(input.netReceivedQtyMt));
  const contractLorries = Math.max(0, Math.floor(Number(input.contractLorries) || 0));
  const receivedLorries = Math.max(0, Math.floor(Number(input.receivedLorries) || 0));

  const balanceQtyMt = roundMt3(contractQtyMt - netReceivedQtyMt);
  const pendingQtyMt = Math.max(0, balanceQtyMt);
  const evaluatedAt = new Date().toISOString();

  const base = {
    contractQtyMt,
    netReceivedQtyMt,
    balanceQtyMt,
    pendingQtyMt,
    contractLorries,
    receivedLorries,
    thresholdMt,
    evaluatedAt
  };

  if (input.isCancelled) {
    return {
      ...base,
      status: 'CANCELLED',
      isClosed: true,
      isAutoClosed: false,
      closureRule: 'CANCELLED',
      reason: 'PO / Sauda cancelled'
    };
  }

  if (input.isExplicitlyReopened) {
    return {
      ...base,
      status: 'OPEN',
      isClosed: false,
      isAutoClosed: false,
      closureRule: 'MANUAL_REOPEN_OVERRIDE',
      reason: 'Reopened manually by authorized user'
    };
  }

  if (input.isManuallyClosed) {
    return {
      ...base,
      status: 'CLOSED',
      isClosed: true,
      isAutoClosed: false,
      closureRule: 'MANUAL_CLOSE',
      reason: 'Closed manually by authorized user'
    };
  }

  // Condition 1: All contracted lorries received (irrespective of remaining balance)
  if (contractLorries > 0 && receivedLorries >= contractLorries) {
    return {
      ...base,
      status: 'CLOSED',
      isClosed: true,
      isAutoClosed: true,
      closureRule: 'ALL_LORRIES_RECEIVED',
      reason: `Auto-closed: All contracted lorries received (${receivedLorries}/${contractLorries})`
    };
  }

  // Condition 4: Net received quantity exceeds contract quantity (balance < 0)
  if (contractQtyMt > 0 && balanceQtyMt < 0) {
    return {
      ...base,
      status: 'CLOSED',
      isClosed: true,
      isAutoClosed: true,
      closureRule: 'RECEIVED_EXCEEDS_CONTRACT',
      reason: `Auto-closed: Net received (${netReceivedQtyMt.toFixed(3)} MT) exceeds contract (${contractQtyMt.toFixed(3)} MT)`
    };
  }

  // Condition 3: Net received quantity equals contract quantity (balance === 0)
  if (contractQtyMt > 0 && balanceQtyMt === 0) {
    return {
      ...base,
      status: 'CLOSED',
      isClosed: true,
      isAutoClosed: true,
      closureRule: 'RECEIVED_EQUALS_CONTRACT',
      reason: `Auto-closed: Contract quantity fulfilled (${netReceivedQtyMt.toFixed(3)} / ${contractQtyMt.toFixed(3)} MT)`
    };
  }

  // Condition 2: Pending balance strictly less than 8 MT — ONLY after at least 1 lorry/receipt has arrived
  // (so new POs under 8 MT with 0/1 lorries and 0.000 MT received stay OPEN / Pending instead of auto-closing).
  const hasReceipt = receivedLorries > 0 || netReceivedQtyMt > 0;
  if (hasReceipt && contractQtyMt > 0 && balanceQtyMt < thresholdMt) {
    return {
      ...base,
      status: 'CLOSED',
      isClosed: true,
      isAutoClosed: true,
      closureRule: 'BALANCE_BELOW_THRESHOLD',
      reason: `Auto-closed: Remaining balance ${balanceQtyMt.toFixed(3)} MT is below ${thresholdMt} MT threshold`
    };
  }

  return {
    ...base,
    status: 'OPEN',
    isClosed: false,
    isAutoClosed: false,
    closureRule: 'OPEN',
    reason: hasReceipt
      ? `Open: ${receivedLorries}/${contractLorries} lorries received, ${pendingQtyMt.toFixed(3)} MT pending (≥ ${thresholdMt} MT)`
      : `Open: Pending arrival (${receivedLorries}/${contractLorries} lorries received, ${pendingQtyMt.toFixed(3)} MT pending)`
  };
}
