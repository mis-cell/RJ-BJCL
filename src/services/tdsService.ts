import { dbModule, notifyDataChanged } from './dbModule';
import { supabase } from '../lib/supabase';
import { sanitizeDate } from '../lib/utils';
import { getAuthenticatedUser } from '../lib/userResolver';

export const TDS_THRESHOLD_AMOUNT = 5000000; // ₹50,00,000 (50 Lakh)
export const TDS_RATE_PERCENT = 0.1; // 0.1%
export const DEFAULT_TDS_FY = '2026-2027'; // 2026-04-01 to 2027-03-31

export interface FinancialYearBounds {
  fy: string;
  shortLabel: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  displayLabel: string;
}

export interface TdsDeductRecord {
  id?: string;
  tds_voucher_no: string;
  financial_year: string;
  mr_no: string;
  po_no: string;
  settlement_id?: string;
  settlement_date: string;
  bill_no?: string;
  bill_date?: string;
  supplier_name: string;
  supplier_code?: string;
  supplier_pan?: string;
  supplier_address?: string;
  supplier_city?: string;
  supplier_contact?: string;
  mr_amount: number;
  cumulative_fy_amount: number;
  running_fy_amount?: number;
  tds_rate: number;
  tds_amount: number;
  is_eligible: boolean;
  payment_status: 'PENDING' | 'PAID';
  payment_voucher_no?: string;
  payment_date?: string;
  payment_mode?: string;
  payment_reference?: string;
  payment_remarks?: string;
  paid_by?: string;
  paid_at?: string;
  created_at?: string;
  updated_at?: string;
}

export interface SupplierTdsLedger {
  supplierKey: string;
  supplierName: string;
  supplierCode: string;
  supplierPan: string;
  supplierAddress: string;
  supplierCity: string;
  supplierContact: string;
  financialYear: string;
  totalMrCount: number;
  totalMrAmount: number;
  isEligible: boolean;
  crossedThresholdBy: number;
  remainingToThreshold: number;
  tdsRate: number;
  totalTdsAmount: number;
  totalTdsPaid: number;
  totalTdsPending: number;
  paidMrCount: number;
  pendingMrCount: number;
  entries: TdsDeductRecord[];
}

export interface FinancialYearAvailability {
  fy: string;
  mrCount: number;
  supplierCount: number;
  eligibleSuppliersCount: number;
}

export interface TdsSummaryResult {
  financialYear: string;
  bounds: FinancialYearBounds;
  supplierLedgers: SupplierTdsLedger[];
  eligibleSupplierLedgers: SupplierTdsLedger[];
  allEligibleMrs: TdsDeductRecord[];
  eligibleByMrKey: Map<string, TdsDeductRecord>;
  availableFinancialYears: FinancialYearAvailability[];
  totalSettledRecordsInDb: number;
  totals: {
    eligibleSuppliersCount: number;
    allSuppliersCount: number;
    eligibleMrCount: number;
    totalEligibleMrAmount: number;
    totalTdsDeducted: number;
    totalTdsPaid: number;
    totalTdsPending: number;
  };
}

export interface TdsPostSettlementResult {
  eligible: boolean;
  mrNo: string;
  poNo: string;
  supplierName: string;
  supplierPan: string;
  financialYear: string;
  mrAmount: number;
  supplierFyTotal: number;
  tdsRate: number;
  tdsAmount: number;
  tdsVoucherNo: string;
  totalEligibleMrsForSupplier: number;
  thresholdAmount: number;
  record?: TdsDeductRecord | null;
}

export function normalizeMrLookupKey(mrNo: any): string {
  return String(mrNo || '').trim().toUpperCase();
}

export function normalizeSupplierKey(name: any): string {
  return String(name || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

export function getFinancialYearBounds(fy: string = DEFAULT_TDS_FY): FinancialYearBounds {
  const match = String(fy || '').trim().match(/^(\d{4})[-/](\d{2,4})$/);
  let startYear = 2026;
  let endYear = 2027;
  if (match) {
    startYear = parseInt(match[1], 10);
    const rawEnd = match[2];
    endYear = rawEnd.length === 2 ? parseInt(`${String(startYear).slice(0, 2)}${rawEnd}`, 10) : parseInt(rawEnd, 10);
  }
  const canonicalFy = `${startYear}-${endYear}`;
  const shortLabel = `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
  return {
    fy: canonicalFy,
    shortLabel,
    startDate: `${startYear}-04-01`,
    endDate: `${endYear}-03-31`,
    displayLabel: `01 Apr ${startYear} to 31 Mar ${endYear}`,
  };
}

export function extractIsoDateOnly(val: any): string {
  if (!val) return '';
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    const yr = val.getFullYear();
    if (yr < 2000 || yr > 2100) return '';
    const mm = String(val.getMonth() + 1).padStart(2, '0');
    const dd = String(val.getDate()).padStart(2, '0');
    return `${yr}-${mm}-${dd}`;
  }
  const str = String(val).trim();
  if (!str || /^000\d/.test(str) || /^00\d{2}/.test(str)) return '';

  // Support DD-MM-YYYY or DD/MM/YYYY with optional time suffix
  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[\sT].*)?$/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10);
    const y = parseInt(dmyMatch[3], 10);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Support YYYY-MM-DD or YYYY/MM/DD with optional time suffix
  const ymdMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[\sT].*)?$/);
  if (ymdMatch) {
    const y = parseInt(ymdMatch[1], 10);
    const m = parseInt(ymdMatch[2], 10);
    const d = parseInt(ymdMatch[3], 10);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  const sanitized = sanitizeDate(str);
  if (sanitized && /^\d{4}-\d{2}-\d{2}$/.test(sanitized)) {
    const yr = parseInt(sanitized.slice(0, 4), 10);
    if (yr >= 2000 && yr <= 2100) return sanitized;
  }

  return '';
}

export function extractFinancialYearFromPoNo(poNo: any): string {
  const str = String(poNo || '').trim();
  if (!str) return '';
  const fullMatch = str.match(/(?:^|[^0-9])(20\d{2})[-/](20\d{2})(?:[^0-9]|$)/);
  if (fullMatch) {
    const s = parseInt(fullMatch[1], 10);
    const e = parseInt(fullMatch[2], 10);
    if (e === s + 1) return `${s}-${e}`;
  }
  const shortMatch = str.match(/(?:^|[^0-9])(20\d{2})[-/](\d{2})(?:[^0-9]|$)/);
  if (shortMatch) {
    const s = parseInt(shortMatch[1], 10);
    const e = parseInt(`${String(s).slice(0, 2)}${shortMatch[2]}`, 10);
    if (e === s + 1) return `${s}-${e}`;
  }
  return '';
}

export function extractSettlementIsoDate(row: any): string {
  if (!row) return '';
  return (
    extractIsoDateOnly(row.sett_date) ||
    extractIsoDateOnly(row.settlement_date) ||
    extractIsoDateOnly(row.arrival_date) ||
    extractIsoDateOnly(row.payable_bill_date) ||
    extractIsoDateOnly(row.po_date) ||
    extractIsoDateOnly(row.audit_date) ||
    extractIsoDateOnly(row.date) ||
    extractIsoDateOnly(row.created_at) ||
    ''
  );
}

export function resolveSettlementFinancialYear(row: any): string {
  const iso = extractSettlementIsoDate(row);
  if (iso) return getFinancialYearForDate(iso);
  const fromPo = extractFinancialYearFromPoNo(row?.po_no);
  if (fromPo) return fromPo;
  return '';
}

export function getFinancialYearForDate(dateVal: any): string {
  const iso = extractIsoDateOnly(dateVal);
  if (!iso) return DEFAULT_TDS_FY;
  const year = parseInt(iso.slice(0, 4), 10);
  const month = parseInt(iso.slice(5, 7), 10);
  if (month >= 4) {
    return `${year}-${year + 1}`;
  }
  return `${year - 1}-${year}`;
}

export function isDateInFinancialYear(dateVal: any, fy: string = DEFAULT_TDS_FY): boolean {
  const iso = extractIsoDateOnly(dateVal);
  if (!iso) return false;
  const bounds = getFinancialYearBounds(fy);
  return iso >= bounds.startDate && iso <= bounds.endDate;
}

/**
 * Computes authoritative "Total MR Amount" matching SettlementPrintModal.tsx:
 * Total MR Amount = Material Value + Misc Additions (including CST) - Misc Deductions (Inspection + APMC diff + Delivery/Ex-Short/Qty Claims + Misc Less)
 * (i.e. gross MR settlement bill value prior to MR Advance / On-Account Advance subtractions).
 */
export function calculateTotalMrAmountFromSettlement(row: any, detailMaterialValueFallback: number = 0): number {
  if (!row || typeof row !== 'object') return 0;

  const rawMasterMatVal = Number(
    row.val_material_value || row.summary_material_value || row.value_amt || 0
  );
  const materialValue = rawMasterMatVal > 0 ? rawMasterMatVal : Number(detailMaterialValueFallback || 0);

  let inspectionDedSum = 0;
  let parsedDeductions: any[] = [];
  if (Array.isArray(row.deductions)) {
    parsedDeductions = row.deductions;
  } else if (typeof row.deductions === 'string' && row.deductions.trim()) {
    try {
      const p = JSON.parse(row.deductions);
      if (Array.isArray(p)) parsedDeductions = p;
    } catch {}
  }

  if (parsedDeductions.length > 0) {
    inspectionDedSum = parsedDeductions.reduce(
      (sum, item) => sum + (Number(item?.deduction_amount ?? item?.amount ?? 0) || 0),
      0
    );
  } else {
    inspectionDedSum = Number(row.summary_deduction_amount) || 0;
  }

  const hasSavedActualApmc =
    row.actual_apmc_fees !== undefined &&
    row.actual_apmc_fees !== null &&
    String(row.actual_apmc_fees) !== '';
  const actualApmc = hasSavedActualApmc ? Math.round(Number(row.actual_apmc_fees) || 0) : 0;
  const challanApmc = Math.round(Number(row.arival_apmc_fees) || 0);
  const rawFinalApmc = Number(row.final_apmc_fees) || 0;
  const settlementApmcDiff =
    rawFinalApmc !== 0
      ? Math.abs(Math.round(rawFinalApmc))
      : hasSavedActualApmc && actualApmc > challanApmc
      ? actualApmc - challanApmc
      : 0;

  const summaryMiscAdd = Number(row.summary_misc_add) || 0;
  const valAddAmt = Number(row.val_add_amt) || 0;
  const cstPct = Number(row.final_cst_pct_amt) || 0;
  const cstAmt = Number(((materialValue * cstPct) / 100).toFixed(2));
  const miscAdd = Number((summaryMiscAdd + valAddAmt + cstAmt).toFixed(2));

  const summaryMiscLess = Number(row.summary_misc_less) || 0;
  const valLessAmt = Number(row.val_less_amt) || 0;
  const deliveryClaimAmt = Number(row.summary_delivery_claim) || 0;
  const exShortAmt = Number(row.val_ex_short) || 0;
  const qtyClaimAmt = Number(row.val_qty_claim) || 0;

  const miscLessTotal = Number(
    (
      inspectionDedSum +
      settlementApmcDiff +
      summaryMiscLess +
      valLessAmt +
      deliveryClaimAmt +
      exShortAmt +
      qtyClaimAmt
    ).toFixed(2)
  );

  const computedTotalMr = Number((materialValue + miscAdd - miscLessTotal).toFixed(2));

  if (materialValue > 0 || computedTotalMr > 0) {
    return Math.max(0, computedTotalMr);
  }

  // Fallback when legacy/minimal rows store payable_amt directly
  const payable = Number(row.payable_amt || row.net_amt || 0);
  const onAcAdv = Number(row.final_on_ac_adv || row.less_advance_amount || 0);
  const lessAdv = Number(row.final_less_adv || row.on_account_Effect || 0);
  return Math.max(0, Number((payable + onAcAdv + lessAdv).toFixed(2)));
}

export function computeTdsAmount(mrAmount: number, ratePercent: number = TDS_RATE_PERCENT): number {
  const safeAmt = Math.max(0, Number(mrAmount) || 0);
  const safeRate = Number(ratePercent) || TDS_RATE_PERCENT;
  return Number(((safeAmt * safeRate) / 100).toFixed(2));
}

function buildSupplyMasterLookup(supplyMasterRows: any[] = []): Map<string, any> {
  const map = new Map<string, any>();
  for (const s of supplyMasterRows || []) {
    const key = normalizeSupplierKey(s?.supp_name || s?.supplier_name || s?.name);
    if (key && !map.has(key)) {
      map.set(key, s);
    }
  }
  return map;
}

function formatTdsVoucherNo(shortFy: string, seq: number): string {
  return `TDS/${shortFy}/${String(seq).padStart(4, '0')}`;
}

function parseVoucherSequence(voucherNo: string | undefined | null): number {
  if (!voucherNo) return 0;
  const match = String(voucherNo).match(/(\d+)$/);
  return match ? parseInt(match[1], 10) || 0 : 0;
}

/**
 * Pure accounting engine:
 * Groups settled MRs by Supplier within the given Financial Year (default 2026-04-01 to 2027-03-31).
 * When a Supplier's Total MR Amount in the FY crosses ₹50,00,000 (50 Lakh),
 * 0.1% TDS applies to EACH AND EVERY MR of that Supplier in that Financial Year.
 */
export function computeSupplierTdsSummary(params: {
  settlementRows: any[];
  existingTdsRows?: any[];
  supplyMasterRows?: any[];
  financialYear?: string;
  detailMatValByMr?: Map<string, number>;
}): TdsSummaryResult {
  const fy = params.financialYear || DEFAULT_TDS_FY;
  const bounds = getFinancialYearBounds(fy);
  const supplyLookup = buildSupplyMasterLookup(params.supplyMasterRows);
  const detailMatValByMr = params.detailMatValByMr;

  const existingByMr = new Map<string, any>();
  let maxVoucherSeq = 0;
  for (const row of params.existingTdsRows || []) {
    const k = normalizeMrLookupKey(row?.mr_no);
    if (k) existingByMr.set(k, row);
    const seq = parseVoucherSequence(row?.tds_voucher_no);
    if (seq > maxVoucherSeq) maxVoucherSeq = seq;
  }

  // First deduplicate ALL active settled MRs across all FYs to build accurate FY availability metadata
  const allActiveMrs = new Map<string, any>();
  for (const row of params.settlementRows || []) {
    const mrKey = normalizeMrLookupKey(row?.mr_no);
    if (!mrKey) continue;
    const status = String(row?.status || '').trim().toLowerCase();
    if (status === 'cancelled' || status === 'reverted' || status === 'deleted') continue;
    const prev = allActiveMrs.get(mrKey);
    if (!prev || String(row?.created_at || '') > String(prev?.created_at || '')) {
      allActiveMrs.set(mrKey, row);
    }
  }

  // Compute FY availability summary across all settled MRs
  const fyStatsMap = new Map<string, { mrCount: number; supplierTotals: Map<string, number> }>();
  const dedupedMrs = new Map<string, any>();

  for (const [mrKey, row] of allActiveMrs.entries()) {
    const isoDate = extractSettlementIsoDate(row);
    const rowFy = isoDate ? getFinancialYearForDate(isoDate) : extractFinancialYearFromPoNo(row?.po_no);
    const rawSupp = String(row?.supplier || row?.supplier_name || row?.chn_supplier || row?.party_name || '').trim();
    const suppKey = normalizeSupplierKey(rawSupp);
    const mrAmount = calculateTotalMrAmountFromSettlement(row, detailMatValByMr?.get(mrKey) || 0);

    if (rowFy) {
      const fyBucket = fyStatsMap.get(rowFy) || { mrCount: 0, supplierTotals: new Map<string, number>() };
      fyBucket.mrCount += 1;
      if (suppKey) {
        fyBucket.supplierTotals.set(suppKey, Number(((fyBucket.supplierTotals.get(suppKey) || 0) + mrAmount).toFixed(2)));
      }
      fyStatsMap.set(rowFy, fyBucket);
    }

    const inTargetFy = isoDate
      ? isDateInFinancialYear(isoDate, bounds.fy)
      : rowFy === bounds.fy;
    if (inTargetFy) {
      dedupedMrs.set(mrKey, row);
    }
  }

  const availableFinancialYears: FinancialYearAvailability[] = Array.from(fyStatsMap.entries())
    .map(([fyKey, stat]) => {
      let eligibleSuppliersCount = 0;
      for (const tot of stat.supplierTotals.values()) {
        if (tot > TDS_THRESHOLD_AMOUNT) eligibleSuppliersCount += 1;
      }
      return {
        fy: fyKey,
        mrCount: stat.mrCount,
        supplierCount: stat.supplierTotals.size,
        eligibleSuppliersCount,
      };
    })
    .sort((a, b) => b.fy.localeCompare(a.fy));

  // Group settled MRs in target FY by Supplier
  const groupedBySupplier = new Map<string, { displayName: string; rows: Array<{ row: any; mrAmount: number; isoDate: string }> }>();

  for (const [mrKey, row] of dedupedMrs.entries()) {
    const rawSupp = String(row?.supplier || row?.supplier_name || row?.chn_supplier || row?.party_name || '').trim();
    const suppKey = normalizeSupplierKey(rawSupp);
    if (!suppKey) continue;
    const mrAmount = calculateTotalMrAmountFromSettlement(row, detailMatValByMr?.get(mrKey) || 0);
    const isoDate = extractSettlementIsoDate(row);

    const group = groupedBySupplier.get(suppKey) || { displayName: rawSupp.toUpperCase(), rows: [] };
    if (rawSupp.length > group.displayName.length) {
      group.displayName = rawSupp.toUpperCase();
    }
    group.rows.push({ row, mrAmount, isoDate });
    groupedBySupplier.set(suppKey, group);
  }

  const supplierLedgers: SupplierTdsLedger[] = [];
  const allEligibleMrs: TdsDeductRecord[] = [];
  const eligibleByMrKey = new Map<string, TdsDeductRecord>();

  // Sort supplier groups alphabetically for deterministic ledger voucher allocation
  const sortedSupplierKeys = Array.from(groupedBySupplier.keys()).sort();

  for (const suppKey of sortedSupplierKeys) {
    const group = groupedBySupplier.get(suppKey)!;
    // Sort entries chronologically within the supplier ledger
    group.rows.sort((a, b) => {
      if (a.isoDate !== b.isoDate) return a.isoDate.localeCompare(b.isoDate);
      return normalizeMrLookupKey(a.row?.mr_no).localeCompare(normalizeMrLookupKey(b.row?.mr_no));
    });

    const supplierTotalMrAmount = Number(
      group.rows.reduce((sum, item) => sum + item.mrAmount, 0).toFixed(2)
    );
    const isEligible = supplierTotalMrAmount > TDS_THRESHOLD_AMOUNT;
    const suppMaster = supplyLookup.get(suppKey);

    const supplierPan = String(
      suppMaster?.pan_no ||
        suppMaster?.pan ||
        group.rows.find((r) => r.row?.pan_no)?.row?.pan_no ||
        ''
    )
      .trim()
      .toUpperCase();
    const supplierCode = String(suppMaster?.supp_code || '').trim();
    const supplierAddress = [suppMaster?.supp_add1, suppMaster?.supp_add2, suppMaster?.supp_add3]
      .filter(Boolean)
      .join(', ');
    const supplierCity = String(suppMaster?.supp_city || '').trim();
    const supplierContact = String(suppMaster?.supp_ph_no || suppMaster?.supp_cell_no || suppMaster?.supp_contact || '').trim();

    let runningTotal = 0;
    let totalTdsAmount = 0;
    let totalTdsPaid = 0;
    let totalTdsPending = 0;
    let paidMrCount = 0;
    let pendingMrCount = 0;

    const entries: TdsDeductRecord[] = [];

    for (const item of group.rows) {
      const { row, mrAmount, isoDate } = item;
      runningTotal = Number((runningTotal + mrAmount).toFixed(2));
      const mrKey = normalizeMrLookupKey(row.mr_no);
      const existing = existingByMr.get(mrKey);
      const tdsAmount = isEligible ? computeTdsAmount(mrAmount, TDS_RATE_PERCENT) : 0;

      let voucherNo = String(existing?.tds_voucher_no || '').trim();
      if (isEligible && !voucherNo) {
        maxVoucherSeq += 1;
        voucherNo = formatTdsVoucherNo(bounds.shortLabel, maxVoucherSeq);
      }

      const rawPayStatus = String(existing?.payment_status || 'PENDING').trim().toUpperCase();
      const paymentStatus: 'PENDING' | 'PAID' = rawPayStatus === 'PAID' ? 'PAID' : 'PENDING';

      const entry: TdsDeductRecord = {
        id: existing?.id,
        tds_voucher_no: voucherNo,
        financial_year: bounds.fy,
        mr_no: String(row.mr_no || '').trim(),
        po_no: String(row.po_no || '').trim(),
        settlement_id: row.settlement_id ? String(row.settlement_id) : undefined,
        settlement_date: isoDate,
        bill_no: String(row.payable_bill_no || '').trim(),
        bill_date: extractIsoDateOnly(row.payable_bill_date) || undefined,
        supplier_name: group.displayName,
        supplier_code: supplierCode || existing?.supplier_code || undefined,
        supplier_pan: supplierPan || existing?.supplier_pan || undefined,
        supplier_address: supplierAddress || undefined,
        supplier_city: supplierCity || undefined,
        supplier_contact: supplierContact || undefined,
        mr_amount: mrAmount,
        cumulative_fy_amount: supplierTotalMrAmount,
        running_fy_amount: runningTotal,
        tds_rate: TDS_RATE_PERCENT,
        tds_amount: tdsAmount,
        is_eligible: isEligible,
        payment_status: paymentStatus,
        payment_voucher_no: existing?.payment_voucher_no || undefined,
        payment_date: extractIsoDateOnly(existing?.payment_date) || undefined,
        payment_mode: existing?.payment_mode || undefined,
        payment_reference: existing?.payment_reference || undefined,
        payment_remarks: existing?.payment_remarks || undefined,
        paid_by: existing?.paid_by || undefined,
        paid_at: existing?.paid_at || undefined,
        created_at: existing?.created_at,
        updated_at: existing?.updated_at,
      };

      entries.push(entry);

      if (isEligible) {
        totalTdsAmount = Number((totalTdsAmount + tdsAmount).toFixed(2));
        if (paymentStatus === 'PAID') {
          totalTdsPaid = Number((totalTdsPaid + tdsAmount).toFixed(2));
          paidMrCount += 1;
        } else {
          totalTdsPending = Number((totalTdsPending + tdsAmount).toFixed(2));
          pendingMrCount += 1;
        }
        allEligibleMrs.push(entry);
        eligibleByMrKey.set(mrKey, entry);
      }
    }

    supplierLedgers.push({
      supplierKey: suppKey,
      supplierName: group.displayName,
      supplierCode,
      supplierPan,
      supplierAddress,
      supplierCity,
      supplierContact,
      financialYear: bounds.fy,
      totalMrCount: entries.length,
      totalMrAmount: supplierTotalMrAmount,
      isEligible,
      crossedThresholdBy: isEligible ? Number((supplierTotalMrAmount - TDS_THRESHOLD_AMOUNT).toFixed(2)) : 0,
      remainingToThreshold: isEligible ? 0 : Number(Math.max(0, TDS_THRESHOLD_AMOUNT - supplierTotalMrAmount).toFixed(2)),
      tdsRate: TDS_RATE_PERCENT,
      totalTdsAmount,
      totalTdsPaid,
      totalTdsPending,
      paidMrCount,
      pendingMrCount,
      entries,
    });
  }

  // Sort supplier ledgers: eligible first, highest FY turnover descending
  supplierLedgers.sort((a, b) => {
    if (a.isEligible !== b.isEligible) return a.isEligible ? -1 : 1;
    return b.totalMrAmount - a.totalMrAmount;
  });

  // Sort eligible MRs newest settlement date first for register listing
  allEligibleMrs.sort((a, b) => {
    if (a.settlement_date !== b.settlement_date) return b.settlement_date.localeCompare(a.settlement_date);
    return b.mr_no.localeCompare(a.mr_no);
  });

  const eligibleSupplierLedgers = supplierLedgers.filter((l) => l.isEligible);

  return {
    financialYear: bounds.fy,
    bounds,
    supplierLedgers,
    eligibleSupplierLedgers,
    allEligibleMrs,
    eligibleByMrKey,
    availableFinancialYears,
    totalSettledRecordsInDb: allActiveMrs.size,
    totals: {
      eligibleSuppliersCount: eligibleSupplierLedgers.length,
      allSuppliersCount: supplierLedgers.length,
      eligibleMrCount: allEligibleMrs.length,
      totalEligibleMrAmount: Number(
        eligibleSupplierLedgers.reduce((s, l) => s + l.totalMrAmount, 0).toFixed(2)
      ),
      totalTdsDeducted: Number(
        eligibleSupplierLedgers.reduce((s, l) => s + l.totalTdsAmount, 0).toFixed(2)
      ),
      totalTdsPaid: Number(
        eligibleSupplierLedgers.reduce((s, l) => s + l.totalTdsPaid, 0).toFixed(2)
      ),
      totalTdsPending: Number(
        eligibleSupplierLedgers.reduce((s, l) => s + l.totalTdsPending, 0).toFixed(2)
      ),
    },
  };
}

function toDbTdsPayload(entry: TdsDeductRecord) {
  return {
    tds_voucher_no: entry.tds_voucher_no || null,
    financial_year: entry.financial_year,
    mr_no: entry.mr_no,
    po_no: entry.po_no || null,
    settlement_id: entry.settlement_id || null,
    settlement_date: extractIsoDateOnly(entry.settlement_date) || null,
    bill_no: entry.bill_no || null,
    bill_date: extractIsoDateOnly(entry.bill_date) || null,
    supplier_name: entry.supplier_name,
    supplier_code: entry.supplier_code || null,
    supplier_pan: entry.supplier_pan || null,
    mr_amount: Number(entry.mr_amount || 0),
    cumulative_fy_amount: Number(entry.cumulative_fy_amount || 0),
    tds_rate: Number(entry.tds_rate || TDS_RATE_PERCENT),
    tds_amount: Number(entry.tds_amount || 0),
    is_eligible: Boolean(entry.is_eligible),
    payment_status: entry.payment_status || 'PENDING',
    payment_voucher_no: entry.payment_voucher_no || null,
    payment_date: extractIsoDateOnly(entry.payment_date) || null,
    payment_mode: entry.payment_mode || null,
    payment_reference: entry.payment_reference || null,
    payment_remarks: entry.payment_remarks || null,
    paid_by: entry.paid_by || null,
    paid_at: entry.paid_at || null,
    updated_at: new Date().toISOString(),
  };
}

let lastInternalTdsSyncAt = 0;

export function isRecentInternalTdsSync(windowMs: number = 2500): boolean {
  return Date.now() - lastInternalTdsSyncAt < windowMs;
}

async function fetchFreshTdsSourceTables(): Promise<{
  settlementRows: any[];
  existingTdsRows: any[];
  supplyMasterRows: any[];
  detailMatValByMr: Map<string, number>;
}> {
  dbModule.invalidateCache('mr_settlement_master');
  dbModule.invalidateCache('tds_deduct');

  const [dbSettled, directSettled, dbTds, directTds, supplyMasterRows] = await Promise.all([
    dbModule.fetchAll('mr_settlement_master').catch(() => []),
    supabase
      ? supabase
          .from('mr_settlement_master')
          .select('*')
          .order('created_at', { ascending: false })
          .then((r) => (Array.isArray(r?.data) ? r.data : []), () => [])
      : Promise.resolve([]),
    dbModule.fetchAll('tds_deduct').catch(() => []),
    supabase
      ? supabase
          .from('tds_deduct')
          .select('*')
          .then((r) => (Array.isArray(r?.data) ? r.data : []), () => [])
      : Promise.resolve([]),
    dbModule.fetchAll('supply_master').catch(() => []),
  ]);

  // Merge both fetchAll (paginated) and direct select so no settled rows are ever missed
  const mergedSettledMap = new Map<string, any>();
  for (const row of [...(Array.isArray(dbSettled) ? dbSettled : []), ...(Array.isArray(directSettled) ? directSettled : [])]) {
    const key = normalizeMrLookupKey(row?.mr_no || row?.settlement_id);
    if (key) mergedSettledMap.set(key, row);
  }
  const settlementRows = Array.from(mergedSettledMap.values());

  const mergedTdsMap = new Map<string, any>();
  for (const row of [...(Array.isArray(dbTds) ? dbTds : []), ...(Array.isArray(directTds) ? directTds : [])]) {
    const key = normalizeMrLookupKey(row?.mr_no || row?.id);
    if (key) mergedTdsMap.set(key, row);
  }
  const existingTdsRows = Array.from(mergedTdsMap.values());

  // Only query mr_settlement_detail if any settled master row lacks a positive master material/payable value
  const detailMatValByMr = new Map<string, number>();
  const needsDetailFallback = settlementRows.some((r) => {
    const mv = Number(r?.val_material_value || r?.summary_material_value || r?.value_amt || 0);
    const pv = Number(r?.payable_amt || r?.net_amt || 0);
    return mv <= 0 && pv <= 0;
  });

  if (needsDetailFallback) {
    const detailRows = await dbModule.fetchAll('mr_settlement_detail').catch(() => []);
    for (const d of Array.isArray(detailRows) ? detailRows : []) {
      const mrKey = normalizeMrLookupKey(d?.mr_no);
      if (!mrKey) continue;
      let amt = Number(d?.amount || 0);
      if (amt <= 0) {
        const wtMt = Number(d?.arr_qty_wt || 0);
        const qtl = Number(d?.quantity_qtl || 0) || (wtMt > 0 ? wtMt * 10 : 0);
        const rate = Number(d?.sett_rate || d?.rate_value || 0);
        if (qtl > 0 && rate > 0) amt = Number((qtl * rate).toFixed(2));
      }
      if (amt > 0) {
        detailMatValByMr.set(mrKey, Number(((detailMatValByMr.get(mrKey) || 0) + amt).toFixed(2)));
      }
    }
  }

  return {
    settlementRows,
    existingTdsRows,
    supplyMasterRows: Array.isArray(supplyMasterRows) ? supplyMasterRows : [],
    detailMatValByMr,
  };
}

export async function fetchTdsDataset(financialYear: string = DEFAULT_TDS_FY): Promise<TdsSummaryResult> {
  const { settlementRows, existingTdsRows, supplyMasterRows, detailMatValByMr } =
    await fetchFreshTdsSourceTables();

  return computeSupplierTdsSummary({
    settlementRows,
    existingTdsRows,
    supplyMasterRows,
    financialYear,
    detailMatValByMr,
  });
}

/**
 * Persists all eligible MRs in tds_deduct for the given Financial Year
 * and cleans up any unpaid rows that fell below ₹50,00,000 (e.g. after settlement edits/reverts).
 */
export async function syncTdsForAllSettledMrs(params?: {
  financialYear?: string;
  extraSettlementRow?: any;
  targetSupplierKey?: string;
}): Promise<TdsSummaryResult> {
  const fy = params?.financialYear || DEFAULT_TDS_FY;
  const {
    settlementRows: rawSettlements,
    existingTdsRows: existingRows,
    supplyMasterRows,
    detailMatValByMr,
  } = await fetchFreshTdsSourceTables();

  const settlementRows = [...rawSettlements];
  if (params?.extraSettlementRow && params.extraSettlementRow.mr_no) {
    const targetKey = normalizeMrLookupKey(params.extraSettlementRow.mr_no);
    const idx = settlementRows.findIndex((r) => normalizeMrLookupKey(r?.mr_no) === targetKey);
    if (idx >= 0) {
      settlementRows[idx] = { ...settlementRows[idx], ...params.extraSettlementRow };
    } else {
      settlementRows.unshift(params.extraSettlementRow);
    }
  }

  const summary = computeSupplierTdsSummary({
    settlementRows,
    existingTdsRows: existingRows,
    supplyMasterRows,
    financialYear: fy,
    detailMatValByMr,
  });

  const existingByMr = new Map<string, any>();
  for (const row of existingRows) {
    const k = normalizeMrLookupKey(row?.mr_no);
    if (k && String(row?.financial_year || DEFAULT_TDS_FY) === summary.financialYear) {
      existingByMr.set(k, row);
    }
  }

  // Collect eligible MRs whose persisted state needs creation or update
  const payloadsToUpsert: any[] = [];
  for (const entry of summary.allEligibleMrs) {
    if (params?.targetSupplierKey && normalizeSupplierKey(entry.supplier_name) !== params.targetSupplierKey) {
      if (existingByMr.has(normalizeMrLookupKey(entry.mr_no))) continue;
    }

    const mrKey = normalizeMrLookupKey(entry.mr_no);
    const prev = existingByMr.get(mrKey);
    const needsSave =
      !prev ||
      Math.abs(Number(prev.mr_amount || 0) - entry.mr_amount) > 0.01 ||
      Math.abs(Number(prev.tds_amount || 0) - entry.tds_amount) > 0.01 ||
      Math.abs(Number(prev.cumulative_fy_amount || 0) - entry.cumulative_fy_amount) > 0.01 ||
      String(prev.po_no || '') !== String(entry.po_no || '') ||
      String(prev.supplier_pan || '') !== String(entry.supplier_pan || '') ||
      !prev.tds_voucher_no ||
      prev.is_eligible !== true;

    if (needsSave) {
      payloadsToUpsert.push(toDbTdsPayload(entry));
    }
  }

  let writtenCount = 0;

  if (payloadsToUpsert.length > 0) {
    lastInternalTdsSyncAt = Date.now();
    const chunkSize = 40;
    for (let i = 0; i < payloadsToUpsert.length; i += chunkSize) {
      const chunk = payloadsToUpsert.slice(i, i + chunkSize);
      if (supabase) {
        const res = await supabase
          .from('tds_deduct')
          .upsert(chunk, { onConflict: 'mr_no' })
          .select()
          .catch((err) => ({ data: null, error: err }));
        if (!res?.error) {
          writtenCount += chunk.length;
        } else {
          console.warn('tds_deduct batch upsert warning:', res.error);
        }
      } else {
        for (const rowPayload of chunk) {
          await dbModule.upsert('tds_deduct', rowPayload, 'mr_no').then(() => {
            writtenCount += 1;
          }).catch((err) => {
            console.warn('tds_deduct upsert warning:', err);
          });
        }
      }
    }
  }

  // Clean up unpaid stale rows in tds_deduct for this FY that are no longer eligible
  for (const prev of existingByMr.values()) {
    const mrKey = normalizeMrLookupKey(prev?.mr_no);
    if (!summary.eligibleByMrKey.has(mrKey)) {
      const status = String(prev?.payment_status || 'PENDING').trim().toUpperCase();
      if (status !== 'PAID') {
        lastInternalTdsSyncAt = Date.now();
        await dbModule.delete('tds_deduct', 'mr_no', prev.mr_no).catch(() => {});
        writtenCount += 1;
      }
    }
  }

  if (writtenCount > 0) {
    lastInternalTdsSyncAt = Date.now();
    dbModule.invalidateCache('tds_deduct');
  }

  return summary;
}

/**
 * Triggered immediately after a Settlement finishes saving.
 * Evaluates whether the Supplier's Total MR Amount in that FY exceeds ₹50,00,000
 * and syncs all MRs for that supplier into tds_deduct.
 */
export async function evaluateAndSyncTdsAfterSettlement(params: {
  mrNo: string;
  poNo?: string;
  settlementRow?: any;
  financialYear?: string;
}): Promise<TdsPostSettlementResult> {
  const cleanMr = String(params.mrNo || '').trim();
  const isoDate = extractSettlementIsoDate(params.settlementRow);
  const fy = params.financialYear || (isoDate ? getFinancialYearForDate(isoDate) : DEFAULT_TDS_FY);
  const supplierKey = normalizeSupplierKey(params.settlementRow?.supplier);

  const summary = await syncTdsForAllSettledMrs({
    financialYear: fy,
    extraSettlementRow: params.settlementRow,
    targetSupplierKey: supplierKey || undefined,
  });

  const mrKey = normalizeMrLookupKey(cleanMr);
  const matchedEntry = summary.eligibleByMrKey.get(mrKey) || null;
  const matchedLedger = matchedEntry
    ? summary.eligibleSupplierLedgers.find((l) => l.supplierKey === normalizeSupplierKey(matchedEntry.supplier_name))
    : summary.supplierLedgers.find((l) => l.supplierKey === supplierKey);

  if (matchedEntry && matchedEntry.is_eligible && matchedEntry.tds_amount > 0) {
    return {
      eligible: true,
      mrNo: matchedEntry.mr_no,
      poNo: matchedEntry.po_no || String(params.poNo || ''),
      supplierName: matchedEntry.supplier_name,
      supplierPan: matchedEntry.supplier_pan || '',
      financialYear: matchedEntry.financial_year,
      mrAmount: matchedEntry.mr_amount,
      supplierFyTotal: matchedEntry.cumulative_fy_amount,
      tdsRate: matchedEntry.tds_rate,
      tdsAmount: matchedEntry.tds_amount,
      tdsVoucherNo: matchedEntry.tds_voucher_no,
      totalEligibleMrsForSupplier: matchedLedger?.totalMrCount || 1,
      thresholdAmount: TDS_THRESHOLD_AMOUNT,
      record: matchedEntry,
    };
  }

  return {
    eligible: false,
    mrNo: cleanMr,
    poNo: String(params.poNo || params.settlementRow?.po_no || ''),
    supplierName: matchedLedger?.supplierName || String(params.settlementRow?.supplier || ''),
    supplierPan: matchedLedger?.supplierPan || '',
    financialYear: fy,
    mrAmount: calculateTotalMrAmountFromSettlement(params.settlementRow),
    supplierFyTotal: matchedLedger?.totalMrAmount || 0,
    tdsRate: TDS_RATE_PERCENT,
    tdsAmount: 0,
    tdsVoucherNo: '',
    totalEligibleMrsForSupplier: matchedLedger?.totalMrCount || 0,
    thresholdAmount: TDS_THRESHOLD_AMOUNT,
    record: null,
  };
}

export async function markTdsPaymentDone(
  entry: TdsDeductRecord,
  paymentInput: {
    payment_date: string;
    payment_voucher_no?: string;
    payment_mode: string;
    payment_reference?: string;
    payment_remarks?: string;
  }
): Promise<TdsDeductRecord> {
  const auth = getAuthenticatedUser();
  const paidBy = (auth?.username || 'ADMIN').toUpperCase();
  const bounds = getFinancialYearBounds(entry.financial_year || DEFAULT_TDS_FY);

  let payVoucher = String(paymentInput.payment_voucher_no || '').trim();
  if (!payVoucher) {
    const seq = parseVoucherSequence(entry.tds_voucher_no) || 1;
    payVoucher = `TDSPV/${bounds.shortLabel}/${String(seq).padStart(4, '0')}`;
  }

  const updated: TdsDeductRecord = {
    ...entry,
    payment_status: 'PAID',
    payment_voucher_no: payVoucher,
    payment_date: extractIsoDateOnly(paymentInput.payment_date) || new Date().toISOString().split('T')[0],
    payment_mode: String(paymentInput.payment_mode || 'NEFT').trim(),
    payment_reference: String(paymentInput.payment_reference || '').trim(),
    payment_remarks: String(paymentInput.payment_remarks || '').trim(),
    paid_by: paidBy,
    paid_at: new Date().toISOString(),
  };

  await dbModule.upsert('tds_deduct', toDbTdsPayload(updated), 'mr_no');
  notifyDataChanged('tds_deduct');
  return updated;
}

export async function revertTdsPaymentStatus(entry: TdsDeductRecord): Promise<void> {
  const updated: TdsDeductRecord = {
    ...entry,
    payment_status: 'PENDING',
    payment_voucher_no: '',
    payment_date: '',
    payment_mode: '',
    payment_reference: '',
    payment_remarks: '',
    paid_by: '',
    paid_at: '',
  };
  await dbModule.upsert('tds_deduct', toDbTdsPayload(updated), 'mr_no');
  notifyDataChanged('tds_deduct');
}

export async function handleTdsAfterSettlementRemoved(mrNo: string): Promise<void> {
  const cleanMr = String(mrNo || '').trim();
  if (!cleanMr) return;
  try {
    if (supabase) {
      await supabase.from('tds_deduct').delete().eq('mr_no', cleanMr);
    }
    await dbModule.delete('tds_deduct', 'mr_no', cleanMr).catch(() => {});
    await syncTdsForAllSettledMrs({ financialYear: DEFAULT_TDS_FY }).catch(() => {});
    notifyDataChanged('tds_deduct');
  } catch (err) {
    console.warn('TDS cleanup after settlement removal warning:', err);
  }
}
