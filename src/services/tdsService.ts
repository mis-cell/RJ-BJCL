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

export interface TdsStatusAuditEntry {
  action: 'MARK_PAID' | 'REVERT_PENDING' | 'CORRECT_DETAILS';
  from_status: 'PENDING' | 'PAID';
  to_status: 'PENDING' | 'PAID';
  reason: string;
  updated_by: string;
  updated_at: string;
  payment_voucher_no?: string;
  payment_date?: string;
  payment_mode?: string;
  payment_reference?: string;
  challan_no?: string;
}

export interface TdsDeductRecord {
  id?: string;
  tds_voucher_no: string;
  financial_year: string;
  mr_no: string;
  po_no: string;
  settlement_id?: string;
  arrival_date?: string;
  settlement_date: string;
  tds_deduction_date: string;
  deduction_month: string; // YYYY-MM (strictly derived from Settlement Arrival Date)
  bill_no?: string;
  bill_date?: string;
  supplier_id?: string;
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
  challan_no?: string;
  payment_remarks?: string;
  paid_by?: string;
  paid_at?: string;
  updated_by?: string;
  status_history?: TdsStatusAuditEntry[];
  created_at?: string;
  updated_at?: string;
}

export interface SupplierTdsLedger {
  supplierKey: string;
  supplierId: string;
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

export type TdsSummaryPaymentStatus = 'PAID' | 'PENDING' | 'PARTIAL' | 'NONE';

export interface TdsMonthSummary {
  monthKey: string; // YYYY-MM
  year: number;
  monthNumber: number;
  label: string; // e.g., Apr 2026
  fullLabel: string; // e.g., April 2026
  totalMrCount: number;
  totalMrAmount: number;
  totalTdsDeducted: number;
  totalTdsPaid: number;
  totalTdsPending: number;
  supplierCount: number;
  paidMrCount: number;
  pendingMrCount: number;
  paymentStatus: TdsSummaryPaymentStatus;
  entries: TdsDeductRecord[];
}

export interface MonthSupplierSummaryRow {
  supplierKey: string;
  supplierId: string;
  supplierName: string;
  supplierCode: string;
  supplierPan: string;
  mrCount: number;
  totalMrAmount: number;
  cumulativeFyAmount: number;
  totalTdsDeducted: number;
  totalTdsPaid: number;
  totalTdsPending: number;
  paidMrCount: number;
  pendingMrCount: number;
  paymentStatus: 'PAID' | 'PENDING' | 'PARTIAL';
  entries: TdsDeductRecord[];
  fullFyLedger: SupplierTdsLedger;
}

export interface TdsFilterCriteria {
  monthKey?: string; // '' | 'ALL' | 'YYYY-MM'
  supplierName?: string;
  pan?: string;
  mrNo?: string;
  poNo?: string;
  paymentStatus?: 'ALL' | 'PENDING' | 'PARTIAL' | 'PAID';
  deductionDateFrom?: string;
  deductionDateTo?: string;
  actualPaymentDateFrom?: string;
  actualPaymentDateTo?: string;
  searchQuery?: string;
}

export interface FinancialYearAvailability {
  fy: string;
  mrCount: number;
  supplierCount: number;
  eligibleSuppliersCount: number;
}

export interface InvalidArrivalDateRecord {
  mrNo: string;
  poNo: string;
  supplierName: string;
  rawArrivalDate: string;
  settlementDate: string;
  financialYear: string;
}

export interface TdsSummaryResult {
  financialYear: string;
  bounds: FinancialYearBounds;
  supplierLedgers: SupplierTdsLedger[];
  eligibleSupplierLedgers: SupplierTdsLedger[];
  excludedSupplierLedgers: SupplierTdsLedger[];
  allEligibleMrs: TdsDeductRecord[];
  allExcludedMrs: Array<TdsDeductRecord & { remaining_to_threshold: number }>;
  eligibleByMrKey: Map<string, TdsDeductRecord>;
  availableFinancialYears: FinancialYearAvailability[];
  invalidArrivalDateRecords: InvalidArrivalDateRecord[];
  totalSettledRecordsInDb: number;
  totals: {
    eligibleSuppliersCount: number;
    excludedSuppliersCount: number;
    allSuppliersCount: number;
    eligibleMrCount: number;
    excludedMrCount: number;
    totalEligibleMrAmount: number;
    totalExcludedMrAmount: number;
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

export function extractSettlementArrivalIsoDate(row: any): string {
  if (!row) return '';
  return extractIsoDateOnly(row.arrival_date);
}

export function extractSettlementIsoDate(row: any): string {
  return extractSettlementArrivalIsoDate(row);
}

export function resolveSettlementFinancialYear(row: any): string {
  const iso = extractSettlementArrivalIsoDate(row);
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

const MONTH_NAMES_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const MONTH_NAMES_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function getDeductionMonthKey(dateVal: any): string {
  const iso = extractIsoDateOnly(dateVal);
  if (iso && iso.length >= 7) {
    return iso.slice(0, 7);
  }
  const str = String(dateVal || '').trim();
  const ym = str.match(/^(\d{4})-(\d{2})$/);
  if (ym) return `${ym[1]}-${ym[2]}`;
  return '';
}

export function getEntryArrivalIsoDate(
  entry: Pick<TdsDeductRecord, 'arrival_date' | 'tds_deduction_date'> | null | undefined
): string {
  return extractIsoDateOnly(entry?.arrival_date || entry?.tds_deduction_date);
}

export function getEntryArrivalMonthKey(
  entry: Pick<TdsDeductRecord, 'deduction_month' | 'arrival_date' | 'tds_deduction_date'> | null | undefined
): string {
  return getDeductionMonthKey(
    entry?.arrival_date || entry?.tds_deduction_date || entry?.deduction_month
  );
}

export function formatMonthKeyLabel(monthKey: string, style: 'short' | 'long' = 'short'): string {
  const match = String(monthKey || '').trim().match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey || 'All Months';
  const year = parseInt(match[1], 10);
  const monthIdx = parseInt(match[2], 10) - 1;
  if (monthIdx < 0 || monthIdx > 11) return monthKey;
  const name = style === 'long' ? MONTH_NAMES_LONG[monthIdx] : MONTH_NAMES_SHORT[monthIdx];
  return `${name} ${year}`;
}

export function getFinancialYearMonths(fy: string = DEFAULT_TDS_FY): Array<{
  monthKey: string;
  year: number;
  monthNumber: number;
  label: string;
  fullLabel: string;
}> {
  const bounds = getFinancialYearBounds(fy);
  const startYear = parseInt(bounds.startDate.slice(0, 4), 10);
  const months: Array<{
    monthKey: string;
    year: number;
    monthNumber: number;
    label: string;
    fullLabel: string;
  }> = [];

  for (let i = 0; i < 12; i++) {
    const monthNumber = ((3 + i) % 12) + 1; // 4..12, 1..3
    const year = monthNumber >= 4 ? startYear : startYear + 1;
    const monthKey = `${year}-${String(monthNumber).padStart(2, '0')}`;
    months.push({
      monthKey,
      year,
      monthNumber,
      label: formatMonthKeyLabel(monthKey, 'short'),
      fullLabel: formatMonthKeyLabel(monthKey, 'long'),
    });
  }
  return months;
}

export function getCurrentDefaultMonthForFy(fy: string = DEFAULT_TDS_FY, now: Date = new Date()): string {
  const currentIso = extractIsoDateOnly(now);
  if (!currentIso) return 'ALL';
  if (isDateInFinancialYear(currentIso, fy)) {
    return currentIso.slice(0, 7);
  }
  return 'ALL';
}

function parseStatusHistory(raw: any): TdsStatusAuditEntry[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeAlphaNumericKey(val: any): string {
  return String(val || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

interface SupplyMasterLookup {
  byExactName: Map<string, any>;
  byAlphaName: Map<string, any>;
  byCode: Map<string, any>;
}

function buildSupplyMasterLookup(supplyMasterRows: any[] = []): SupplyMasterLookup {
  const byExactName = new Map<string, any>();
  const byAlphaName = new Map<string, any>();
  const byCode = new Map<string, any>();
  for (const s of supplyMasterRows || []) {
    const rawName = s?.supp_name || s?.supplier_name || s?.name;
    const exact = normalizeSupplierKey(rawName);
    if (exact && !byExactName.has(exact)) {
      byExactName.set(exact, s);
    }
    const alpha = normalizeAlphaNumericKey(rawName);
    if (alpha && !byAlphaName.has(alpha)) {
      byAlphaName.set(alpha, s);
    }
    const code = String(s?.supp_code || s?.supplier_code || '').trim().toUpperCase();
    if (code && !byCode.has(code)) {
      byCode.set(code, s);
    }
  }
  return { byExactName, byAlphaName, byCode };
}

function resolveSupplyMasterRow(
  lookup: SupplyMasterLookup,
  suppKey: string,
  rowCandidates: any[]
): any | undefined {
  if (lookup.byExactName.has(suppKey)) return lookup.byExactName.get(suppKey);
  const alpha = normalizeAlphaNumericKey(suppKey);
  if (alpha && lookup.byAlphaName.has(alpha)) return lookup.byAlphaName.get(alpha);
  for (const r of rowCandidates) {
    const code = String(r?.supp_code || r?.supplier_code || '').trim().toUpperCase();
    if (code && lookup.byCode.has(code)) return lookup.byCode.get(code);
  }
  return undefined;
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

  // Compute FY availability summary across all settled MRs strictly using Settlement Arrival Date
  const fyStatsMap = new Map<string, { mrCount: number; supplierTotals: Map<string, number> }>();
  const dedupedMrs = new Map<string, any>();
  const invalidArrivalDateRecords: InvalidArrivalDateRecord[] = [];

  for (const [mrKey, row] of allActiveMrs.entries()) {
    const arrivalDate = extractSettlementArrivalIsoDate(row);
    const settDate = extractIsoDateOnly(row?.sett_date || row?.settlement_date);
    const rowFy = arrivalDate ? getFinancialYearForDate(arrivalDate) : extractFinancialYearFromPoNo(row?.po_no);
    const rawSupp = String(row?.supplier || row?.supplier_name || row?.chn_supplier || row?.party_name || '').trim();
    const suppKey = normalizeSupplierKey(rawSupp);
    const mrAmount = calculateTotalMrAmountFromSettlement(row, detailMatValByMr?.get(mrKey) || 0);

    if (!arrivalDate) {
      const rawArr = row?.arrival_date;
      invalidArrivalDateRecords.push({
        mrNo: String(row?.mr_no || '').trim(),
        poNo: String(row?.po_no || '').trim(),
        supplierName: rawSupp ? rawSupp.toUpperCase() : 'UNKNOWN SUPPLIER',
        rawArrivalDate:
          rawArr !== undefined && rawArr !== null && String(rawArr).trim() !== ''
            ? String(rawArr).trim()
            : 'MISSING',
        settlementDate: settDate,
        financialYear: rowFy,
      });
    }

    if (rowFy) {
      const fyBucket = fyStatsMap.get(rowFy) || { mrCount: 0, supplierTotals: new Map<string, number>() };
      fyBucket.mrCount += 1;
      if (suppKey) {
        fyBucket.supplierTotals.set(suppKey, Number(((fyBucket.supplierTotals.get(suppKey) || 0) + mrAmount).toFixed(2)));
      }
      fyStatsMap.set(rowFy, fyBucket);
    }

    const inTargetFy = arrivalDate
      ? isDateInFinancialYear(arrivalDate, bounds.fy)
      : rowFy === bounds.fy;
    if (inTargetFy) {
      dedupedMrs.set(mrKey, row);
    }
  }

  invalidArrivalDateRecords.sort((a, b) => a.mrNo.localeCompare(b.mrNo));
  if (invalidArrivalDateRecords.length > 0) {
    console.warn(
      '[TDS] Settled MR record(s) missing or having invalid Settlement Arrival Date (not assigned to any month):',
      invalidArrivalDateRecords.map((r) => `${r.mrNo} (${r.supplierName})`).join(', ')
    );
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
  const groupedBySupplier = new Map<
    string,
    { displayName: string; rows: Array<{ row: any; mrAmount: number; arrivalDate: string; settDate: string }> }
  >();

  for (const [mrKey, row] of dedupedMrs.entries()) {
    const rawSupp = String(row?.supplier || row?.supplier_name || row?.chn_supplier || row?.party_name || '').trim();
    const suppKey = normalizeSupplierKey(rawSupp);
    if (!suppKey) continue;
    const mrAmount = calculateTotalMrAmountFromSettlement(row, detailMatValByMr?.get(mrKey) || 0);
    const arrivalDate = extractSettlementArrivalIsoDate(row);
    const settDate = extractIsoDateOnly(row?.sett_date || row?.settlement_date);

    const group = groupedBySupplier.get(suppKey) || { displayName: rawSupp.toUpperCase(), rows: [] };
    if (rawSupp.length > group.displayName.length) {
      group.displayName = rawSupp.toUpperCase();
    }
    group.rows.push({ row, mrAmount, arrivalDate, settDate });
    groupedBySupplier.set(suppKey, group);
  }

  const supplierLedgers: SupplierTdsLedger[] = [];
  const allEligibleMrs: TdsDeductRecord[] = [];
  const eligibleByMrKey = new Map<string, TdsDeductRecord>();

  // Sort supplier groups alphabetically for deterministic ledger voucher allocation
  const sortedSupplierKeys = Array.from(groupedBySupplier.keys()).sort();

  for (const suppKey of sortedSupplierKeys) {
    const group = groupedBySupplier.get(suppKey)!;
    // Sort entries chronologically by Settlement Arrival Date within the supplier ledger
    group.rows.sort((a, b) => {
      if (a.arrivalDate !== b.arrivalDate) return a.arrivalDate.localeCompare(b.arrivalDate);
      return normalizeMrLookupKey(a.row?.mr_no).localeCompare(normalizeMrLookupKey(b.row?.mr_no));
    });

    const supplierTotalMrAmount = Number(
      group.rows.reduce((sum, item) => sum + item.mrAmount, 0).toFixed(2)
    );
    const isEligible = supplierTotalMrAmount > TDS_THRESHOLD_AMOUNT;
    const suppMaster = resolveSupplyMasterRow(
      supplyLookup,
      suppKey,
      group.rows.map((r) => r.row)
    );

    const supplierId = String(
      suppMaster?.id ||
        suppMaster?.supp_id ||
        suppMaster?.supp_code ||
        group.rows.find((r) => r.row?.supplier_id)?.row?.supplier_id ||
        ''
    ).trim();

    const supplierPan = String(
      suppMaster?.pan_no ||
        suppMaster?.pan ||
        group.rows.find((r) => r.row?.pan_no)?.row?.pan_no ||
        ''
    )
      .trim()
      .toUpperCase();
    const supplierCode = String(
      suppMaster?.supp_code || group.rows.find((r) => r.row?.supp_code)?.row?.supp_code || ''
    ).trim();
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
      const { row, mrAmount, arrivalDate, settDate } = item;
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
      const tdsDeductionDate = arrivalDate;
      const deductionMonth = getDeductionMonthKey(arrivalDate);

      const entry: TdsDeductRecord = {
        id: existing?.id,
        tds_voucher_no: voucherNo,
        financial_year: bounds.fy,
        mr_no: String(row.mr_no || '').trim(),
        po_no: String(row.po_no || '').trim(),
        settlement_id: row.settlement_id ? String(row.settlement_id) : undefined,
        arrival_date: arrivalDate || undefined,
        settlement_date: settDate,
        tds_deduction_date: tdsDeductionDate,
        deduction_month: deductionMonth,
        bill_no: String(row.payable_bill_no || '').trim(),
        bill_date: extractIsoDateOnly(row.payable_bill_date) || undefined,
        supplier_id: supplierId || existing?.supplier_id || undefined,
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
        challan_no: existing?.challan_no || undefined,
        payment_remarks: existing?.payment_remarks || undefined,
        paid_by: existing?.paid_by || undefined,
        paid_at: existing?.paid_at || undefined,
        updated_by: existing?.updated_by || existing?.paid_by || undefined,
        status_history: parseStatusHistory(existing?.status_history),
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
      supplierId,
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

  // Sort eligible MRs newest Settlement Arrival Date first for register listing
  allEligibleMrs.sort((a, b) => {
    const da = getEntryArrivalIsoDate(a);
    const db = getEntryArrivalIsoDate(b);
    if (da !== db) return db.localeCompare(da);
    return b.mr_no.localeCompare(a.mr_no);
  });

  const eligibleSupplierLedgers = supplierLedgers.filter((l) => l.isEligible);
  const excludedSupplierLedgers = supplierLedgers.filter((l) => !l.isEligible);

  const allExcludedMrs: Array<TdsDeductRecord & { remaining_to_threshold: number }> = [];
  for (const ledger of excludedSupplierLedgers) {
    for (const entry of ledger.entries) {
      allExcludedMrs.push({
        ...entry,
        remaining_to_threshold: ledger.remainingToThreshold,
      });
    }
  }
  allExcludedMrs.sort((a, b) => {
    const da = getEntryArrivalIsoDate(a);
    const db = getEntryArrivalIsoDate(b);
    if (da !== db) return db.localeCompare(da);
    return b.mr_no.localeCompare(a.mr_no);
  });

  return {
    financialYear: bounds.fy,
    bounds,
    supplierLedgers,
    eligibleSupplierLedgers,
    excludedSupplierLedgers,
    allEligibleMrs,
    allExcludedMrs,
    eligibleByMrKey,
    availableFinancialYears,
    invalidArrivalDateRecords,
    totalSettledRecordsInDb: allActiveMrs.size,
    totals: {
      eligibleSuppliersCount: eligibleSupplierLedgers.length,
      excludedSuppliersCount: excludedSupplierLedgers.length,
      allSuppliersCount: supplierLedgers.length,
      eligibleMrCount: allEligibleMrs.length,
      excludedMrCount: allExcludedMrs.length,
      totalEligibleMrAmount: Number(
        eligibleSupplierLedgers.reduce((s, l) => s + l.totalMrAmount, 0).toFixed(2)
      ),
      totalExcludedMrAmount: Number(
        excludedSupplierLedgers.reduce((s, l) => s + l.totalMrAmount, 0).toFixed(2)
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
  const arrivalIso = extractIsoDateOnly(entry.tds_deduction_date || entry.arrival_date);
  return {
    tds_voucher_no: entry.tds_voucher_no || null,
    financial_year: entry.financial_year,
    mr_no: entry.mr_no,
    po_no: entry.po_no || null,
    settlement_id: entry.settlement_id || null,
    settlement_date: extractIsoDateOnly(entry.settlement_date) || null,
    tds_deduction_date: arrivalIso || null,
    deduction_month: getDeductionMonthKey(entry.deduction_month || arrivalIso) || null,
    bill_no: entry.bill_no || null,
    bill_date: extractIsoDateOnly(entry.bill_date) || null,
    supplier_id: entry.supplier_id || null,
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
    challan_no: entry.challan_no || null,
    payment_remarks: entry.payment_remarks || null,
    paid_by: entry.paid_by || null,
    paid_at: entry.paid_at || null,
    updated_by: entry.updated_by || entry.paid_by || null,
    status_history: Array.isArray(entry.status_history) ? entry.status_history : [],
    updated_at: entry.updated_at || new Date().toISOString(),
  };
}

let lastInternalTdsSyncAt = 0;

export function isRecentInternalTdsSync(windowMs: number = 2500): boolean {
  return Date.now() - lastInternalTdsSyncAt < windowMs;
}

async function fetchFreshTdsSourceTables(forceRefresh: boolean = false): Promise<{
  settlementRows: any[];
  existingTdsRows: any[];
  supplyMasterRows: any[];
  detailMatValByMr: Map<string, number>;
}> {
  if (forceRefresh) {
    dbModule.invalidateCache('mr_settlement_master');
    dbModule.invalidateCache('tds_deduct');
    dbModule.invalidateCache('supply_master');
  }

  // Single fast query per table (avoids duplicate parallel full-table scans that slow down initial load)
  const [settledRes, tdsRes, supplyMasterRows] = await Promise.all([
    supabase
      ? supabase
          .from('mr_settlement_master')
          .select('*')
          .then((r) => (Array.isArray(r?.data) ? r.data : null), () => null)
      : Promise.resolve(null),
    supabase
      ? supabase
          .from('tds_deduct')
          .select('*')
          .then((r) => (Array.isArray(r?.data) ? r.data : null), () => null)
      : Promise.resolve(null),
    dbModule.fetchAll('supply_master').catch(() => []),
  ]);

  let settlementRows =
    settledRes !== null
      ? settledRes
      : await dbModule.fetchAll('mr_settlement_master').catch(() => []);

  // Fallback to legacy/mirror settlement log table only if mr_settlement_master is empty
  if (Array.isArray(settlementRows) && settlementRows.length === 0) {
    const legacyRows = supabase
      ? await supabase
          .from('m_r_settlement')
          .select('*')
          .then((r) => (Array.isArray(r?.data) ? r.data : []), () => [])
      : await dbModule.fetchAll('m_r_settlement').catch(() => []);
    if (Array.isArray(legacyRows) && legacyRows.length > 0) {
      settlementRows = legacyRows;
    }
  }

  const existingTdsRows =
    tdsRes !== null
      ? tdsRes
      : await dbModule.fetchAll('tds_deduct').catch(() => []);

  // Only query mr_settlement_detail if any settled master row lacks a positive master material/payable value
  const detailMatValByMr = new Map<string, number>();
  const needsDetailFallback = (Array.isArray(settlementRows) ? settlementRows : []).some((r: any) => {
    const mv = Number(r?.val_material_value || r?.summary_material_value || r?.value_amt || 0);
    const pv = Number(r?.payable_amt || r?.net_amt || 0);
    return mv <= 0 && pv <= 0;
  });

  if (needsDetailFallback) {
    const detailRows = supabase
      ? await supabase
          .from('mr_settlement_detail')
          .select('mr_no, amount, arr_qty_wt, quantity_qtl, sett_rate, rate_value')
          .then((r) => (Array.isArray(r?.data) ? r.data : []), () => [])
      : await dbModule.fetchAll('mr_settlement_detail').catch(() => []);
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
    settlementRows: Array.isArray(settlementRows) ? settlementRows : [],
    existingTdsRows: Array.isArray(existingTdsRows) ? existingTdsRows : [],
    supplyMasterRows: Array.isArray(supplyMasterRows) ? supplyMasterRows : [],
    detailMatValByMr,
  };
}

export async function fetchTdsDataset(financialYear: string = DEFAULT_TDS_FY): Promise<TdsSummaryResult> {
  const { settlementRows, existingTdsRows, supplyMasterRows, detailMatValByMr } =
    await fetchFreshTdsSourceTables(false);

  return computeSupplierTdsSummary({
    settlementRows,
    existingTdsRows,
    supplyMasterRows,
    financialYear,
    detailMatValByMr,
  });
}

let activeBackgroundSyncPromise: Promise<void> | null = null;

/**
 * Persists all eligible MRs in tds_deduct for the given Financial Year
 * and cleans up any unpaid rows that fell below ₹50,00,000 (e.g. after settlement edits/reverts).
 * Supports `onComputed` + `backgroundPersist` so the TDS page opens immediately without blocking on DB writes.
 */
export async function syncTdsForAllSettledMrs(params?: {
  financialYear?: string;
  extraSettlementRow?: any;
  targetSupplierKey?: string;
  forceRefresh?: boolean;
  onComputed?: (summary: TdsSummaryResult) => void;
  backgroundPersist?: boolean;
}): Promise<TdsSummaryResult> {
  const fy = params?.financialYear || DEFAULT_TDS_FY;
  const {
    settlementRows: rawSettlements,
    existingTdsRows: existingRows,
    supplyMasterRows,
    detailMatValByMr,
  } = await fetchFreshTdsSourceTables(Boolean(params?.forceRefresh));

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

  // Immediately deliver computed ledger summary to UI so screen renders in <300ms
  if (params?.onComputed) {
    params.onComputed(summary);
  }

  const existingByMr = new Map<string, any>();
  const existingByMrAllFy = new Map<string, any>();
  for (const row of existingRows) {
    const k = normalizeMrLookupKey(row?.mr_no);
    if (!k) continue;
    existingByMrAllFy.set(k, row);
    if (String(row?.financial_year || DEFAULT_TDS_FY) === summary.financialYear) {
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
    const prev = existingByMrAllFy.get(mrKey);
    const needsSave =
      !prev ||
      Math.abs(Number(prev.mr_amount || 0) - entry.mr_amount) > 0.01 ||
      Math.abs(Number(prev.tds_amount || 0) - entry.tds_amount) > 0.01 ||
      Math.abs(Number(prev.cumulative_fy_amount || 0) - entry.cumulative_fy_amount) > 0.01 ||
      String(prev.financial_year || '') !== String(entry.financial_year || '') ||
      String(prev.po_no || '') !== String(entry.po_no || '') ||
      String(prev.supplier_pan || '') !== String(entry.supplier_pan || '') ||
      String(prev.supplier_id || '') !== String(entry.supplier_id || '') ||
      String(prev.deduction_month || '') !== String(entry.deduction_month || '') ||
      extractIsoDateOnly(prev.tds_deduction_date) !== String(entry.tds_deduction_date || '') ||
      extractIsoDateOnly(prev.settlement_date) !== String(entry.settlement_date || '') ||
      !prev.tds_voucher_no ||
      prev.is_eligible !== true;

    if (needsSave) {
      payloadsToUpsert.push(toDbTdsPayload(entry));
    }
  }

  // Collect unpaid stale rows in tds_deduct for this FY that are no longer eligible
  const staleMrNosToDelete: string[] = [];
  for (const prev of existingByMr.values()) {
    const mrKey = normalizeMrLookupKey(prev?.mr_no);
    if (!summary.eligibleByMrKey.has(mrKey)) {
      const status = String(prev?.payment_status || 'PENDING').trim().toUpperCase();
      if (status !== 'PAID' && prev?.mr_no) {
        staleMrNosToDelete.push(String(prev.mr_no));
      }
    }
  }

  const runPersist = async () => {
    if (payloadsToUpsert.length === 0 && staleMrNosToDelete.length === 0) {
      return;
    }

    let writtenCount = 0;

    if (payloadsToUpsert.length > 0) {
      lastInternalTdsSyncAt = Date.now();
      const chunkSize = 80;
      for (let i = 0; i < payloadsToUpsert.length; i += chunkSize) {
        const chunk = payloadsToUpsert.slice(i, i + chunkSize);
        lastInternalTdsSyncAt = Date.now();
        if (supabase) {
          const res = await supabase
            .from('tds_deduct')
            .upsert(chunk, { onConflict: 'mr_no' })
            .select('mr_no')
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

    for (const staleMr of staleMrNosToDelete) {
      lastInternalTdsSyncAt = Date.now();
      await dbModule.delete('tds_deduct', 'mr_no', staleMr).catch(() => {});
      writtenCount += 1;
    }

    if (writtenCount > 0) {
      lastInternalTdsSyncAt = Date.now();
      dbModule.invalidateCache('tds_deduct');
    }
  };

  if (params?.backgroundPersist) {
    // Avoid overlapping background write bursts if user clicks quickly
    if (!activeBackgroundSyncPromise) {
      activeBackgroundSyncPromise = runPersist().finally(() => {
        activeBackgroundSyncPromise = null;
      });
    }
    return summary;
  }

  await runPersist();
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
  const isoDate = extractSettlementArrivalIsoDate(params.settlementRow);
  const fy =
    params.financialYear ||
    (isoDate
      ? getFinancialYearForDate(isoDate)
      : extractFinancialYearFromPoNo(params.poNo || params.settlementRow?.po_no) || DEFAULT_TDS_FY);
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

/**
 * Filters eligible MR TDS entries across all combined dashboard filters.
 * Note: month filtering applies strictly to reporting/tracking and never alters FY threshold calculation.
 */
export function filterTdsEntries<T extends TdsDeductRecord = TdsDeductRecord>(
  entries: T[],
  criteria?: TdsFilterCriteria,
  options?: { ignoreMonth?: boolean; ignoreEntryPaymentStatus?: boolean }
): T[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const monthKey = options?.ignoreMonth ? '' : String(criteria?.monthKey || '').trim();
  const suppFilter = String(criteria?.supplierName || '').trim().toLowerCase();
  const panFilter = String(criteria?.pan || '').trim().toLowerCase();
  const mrFilter = String(criteria?.mrNo || '').trim().toLowerCase();
  const poFilter = String(criteria?.poNo || '').trim().toLowerCase();
  const payStatus = options?.ignoreEntryPaymentStatus
    ? 'ALL'
    : String(criteria?.paymentStatus || 'ALL').trim().toUpperCase();
  const dedFrom = extractIsoDateOnly(criteria?.deductionDateFrom);
  const dedTo = extractIsoDateOnly(criteria?.deductionDateTo);
  const payFrom = extractIsoDateOnly(criteria?.actualPaymentDateFrom);
  const payTo = extractIsoDateOnly(criteria?.actualPaymentDateTo);
  const q = String(criteria?.searchQuery || '').trim().toLowerCase();

  return entries.filter((e) => {
    if (monthKey && monthKey !== 'ALL') {
      const eMonth = getEntryArrivalMonthKey(e);
      if (eMonth !== monthKey) return false;
    }
    if (suppFilter && !e.supplier_name.toLowerCase().includes(suppFilter)) return false;
    if (panFilter && !(e.supplier_pan || '').toLowerCase().includes(panFilter)) return false;
    if (mrFilter && !e.mr_no.toLowerCase().includes(mrFilter)) return false;
    if (poFilter && !(e.po_no || '').toLowerCase().includes(poFilter)) return false;

    if (payStatus === 'PAID' && e.payment_status !== 'PAID') return false;
    if (payStatus === 'PENDING' && e.payment_status !== 'PENDING') return false;

    const dedDate = getEntryArrivalIsoDate(e);
    if (dedFrom && (!dedDate || dedDate < dedFrom)) return false;
    if (dedTo && (!dedDate || dedDate > dedTo)) return false;

    const actualPayDate = extractIsoDateOnly(e.payment_date);
    if (payFrom && (!actualPayDate || actualPayDate < payFrom)) return false;
    if (payTo && (!actualPayDate || actualPayDate > payTo)) return false;

    if (q) {
      const matched =
        e.mr_no.toLowerCase().includes(q) ||
        (e.po_no || '').toLowerCase().includes(q) ||
        e.supplier_name.toLowerCase().includes(q) ||
        (e.supplier_pan || '').toLowerCase().includes(q) ||
        (e.supplier_id || '').toLowerCase().includes(q) ||
        (e.bill_no || '').toLowerCase().includes(q) ||
        (e.tds_voucher_no || '').toLowerCase().includes(q) ||
        (e.payment_voucher_no || '').toLowerCase().includes(q) ||
        (e.payment_reference || '').toLowerCase().includes(q) ||
        (e.challan_no || '').toLowerCase().includes(q);
      if (!matched) return false;
    }

    return true;
  });
}

export function computeMonthlyTdsSummary(
  summary: TdsSummaryResult,
  criteria?: Omit<TdsFilterCriteria, 'monthKey' | 'paymentStatus'>
): TdsMonthSummary[] {
  const fyMonths = getFinancialYearMonths(summary.financialYear);
  const baseEntries = filterTdsEntries(summary.allEligibleMrs, criteria, {
    ignoreMonth: true,
    ignoreEntryPaymentStatus: true,
  });

  const bucketMap = new Map<string, TdsDeductRecord[]>();
  for (const entry of baseEntries) {
    const mk = getEntryArrivalMonthKey(entry);
    if (!mk) continue;
    const arr = bucketMap.get(mk) || [];
    arr.push(entry);
    bucketMap.set(mk, arr);
  }

  return fyMonths.map((m) => {
    const entries = bucketMap.get(m.monthKey) || [];
    const supplierKeys = new Set<string>();
    let totalMrAmount = 0;
    let totalTdsDeducted = 0;
    let totalTdsPaid = 0;
    let totalTdsPending = 0;
    let paidMrCount = 0;
    let pendingMrCount = 0;

    for (const e of entries) {
      supplierKeys.add(normalizeSupplierKey(e.supplier_name));
      totalMrAmount = Number((totalMrAmount + Number(e.mr_amount || 0)).toFixed(2));
      const tds = Number(e.tds_amount || 0);
      totalTdsDeducted = Number((totalTdsDeducted + tds).toFixed(2));
      if (e.payment_status === 'PAID') {
        totalTdsPaid = Number((totalTdsPaid + tds).toFixed(2));
        paidMrCount += 1;
      } else {
        totalTdsPending = Number((totalTdsPending + tds).toFixed(2));
        pendingMrCount += 1;
      }
    }

    let paymentStatus: TdsSummaryPaymentStatus = 'NONE';
    if (entries.length > 0 && totalTdsDeducted > 0) {
      if (pendingMrCount === 0) paymentStatus = 'PAID';
      else if (paidMrCount === 0) paymentStatus = 'PENDING';
      else paymentStatus = 'PARTIAL';
    } else if (entries.length > 0) {
      paymentStatus = pendingMrCount === 0 ? 'PAID' : paidMrCount === 0 ? 'PENDING' : 'PARTIAL';
    }

    return {
      monthKey: m.monthKey,
      year: m.year,
      monthNumber: m.monthNumber,
      label: m.label,
      fullLabel: m.fullLabel,
      totalMrCount: entries.length,
      totalMrAmount,
      totalTdsDeducted,
      totalTdsPaid,
      totalTdsPending,
      supplierCount: supplierKeys.size,
      paidMrCount,
      pendingMrCount,
      paymentStatus,
      entries,
    };
  });
}

export function computeMonthSupplierSummaries(
  summary: TdsSummaryResult,
  criteria?: TdsFilterCriteria
): MonthSupplierSummaryRow[] {
  // Ignore entry-level payment status here first so PARTIAL vs PAID vs PENDING supplier status computes accurately across the supplier's month MRs
  const entries = filterTdsEntries(summary.allEligibleMrs, criteria, {
    ignoreEntryPaymentStatus: true,
  });

  const ledgerByKey = new Map<string, SupplierTdsLedger>();
  for (const l of summary.eligibleSupplierLedgers) {
    ledgerByKey.set(l.supplierKey, l);
  }

  const groupMap = new Map<string, TdsDeductRecord[]>();
  for (const e of entries) {
    const sk = normalizeSupplierKey(e.supplier_name);
    if (!sk) continue;
    const list = groupMap.get(sk) || [];
    list.push(e);
    groupMap.set(sk, list);
  }

  const rows: MonthSupplierSummaryRow[] = [];
  for (const [supplierKey, supEntries] of groupMap.entries()) {
    const fullFyLedger = ledgerByKey.get(supplierKey);
    if (!fullFyLedger) continue;

    // Sort chronologically by Settlement Arrival Date inside the month/scope
    const sortedEntries = [...supEntries].sort((a, b) => {
      const da = getEntryArrivalIsoDate(a);
      const db = getEntryArrivalIsoDate(b);
      if (da !== db) return da.localeCompare(db);
      return a.mr_no.localeCompare(b.mr_no);
    });

    let totalMrAmount = 0;
    let totalTdsDeducted = 0;
    let totalTdsPaid = 0;
    let totalTdsPending = 0;
    let paidMrCount = 0;
    let pendingMrCount = 0;

    for (const e of sortedEntries) {
      totalMrAmount = Number((totalMrAmount + Number(e.mr_amount || 0)).toFixed(2));
      const tds = Number(e.tds_amount || 0);
      totalTdsDeducted = Number((totalTdsDeducted + tds).toFixed(2));
      if (e.payment_status === 'PAID') {
        totalTdsPaid = Number((totalTdsPaid + tds).toFixed(2));
        paidMrCount += 1;
      } else {
        totalTdsPending = Number((totalTdsPending + tds).toFixed(2));
        pendingMrCount += 1;
      }
    }

    const paymentStatus: 'PAID' | 'PENDING' | 'PARTIAL' =
      pendingMrCount === 0 ? 'PAID' : paidMrCount === 0 ? 'PENDING' : 'PARTIAL';

    rows.push({
      supplierKey,
      supplierId: fullFyLedger.supplierId,
      supplierName: fullFyLedger.supplierName,
      supplierCode: fullFyLedger.supplierCode,
      supplierPan: fullFyLedger.supplierPan,
      mrCount: sortedEntries.length,
      totalMrAmount,
      cumulativeFyAmount: fullFyLedger.totalMrAmount,
      totalTdsDeducted,
      totalTdsPaid,
      totalTdsPending,
      paidMrCount,
      pendingMrCount,
      paymentStatus,
      entries: sortedEntries,
      fullFyLedger,
    });
  }

  const desiredStatus = String(criteria?.paymentStatus || 'ALL').trim().toUpperCase();
  const filteredRows =
    desiredStatus !== 'ALL'
      ? rows.filter((r) => r.paymentStatus === desiredStatus)
      : rows;

  return filteredRows.sort((a, b) => {
    if (b.totalTdsPending !== a.totalTdsPending) return b.totalTdsPending - a.totalTdsPending;
    return b.totalTdsDeducted - a.totalTdsDeducted;
  });
}

async function persistTdsRecordsBatch(records: TdsDeductRecord[]): Promise<void> {
  if (records.length === 0) return;
  lastInternalTdsSyncAt = Date.now();
  const chunkSize = 80;
  for (let i = 0; i < records.length; i += chunkSize) {
    const chunk = records.slice(i, i + chunkSize).map(toDbTdsPayload);
    lastInternalTdsSyncAt = Date.now();
    if (supabase) {
      const res = await supabase
        .from('tds_deduct')
        .upsert(chunk, { onConflict: 'mr_no' })
        .select('mr_no')
        .catch((err) => ({ data: null, error: err }));
      if (res?.error) {
        // Fallback through dbModule with schema retry in case any column differs
        for (const payload of chunk) {
          await dbModule.upsert('tds_deduct', payload, 'mr_no');
        }
      }
    } else {
      for (const payload of chunk) {
        await dbModule.upsert('tds_deduct', payload, 'mr_no');
      }
    }
  }
  lastInternalTdsSyncAt = Date.now();
  dbModule.invalidateCache('tds_deduct');
  notifyDataChanged('tds_deduct');
}

export async function markMultipleTdsPaymentsDone(
  entries: TdsDeductRecord[],
  paymentInput: {
    payment_date: string;
    payment_voucher_no?: string;
    payment_mode?: string;
    payment_reference?: string;
    challan_no?: string;
    payment_remarks?: string;
  }
): Promise<TdsDeductRecord[]> {
  // Prevent duplicate double-counting: only update entries currently PENDING
  const pendingTargets = (entries || []).filter((e) => e && e.payment_status !== 'PAID');
  if (pendingTargets.length === 0) {
    return [];
  }

  const auth = getAuthenticatedUser();
  const actor = (auth?.username || 'ADMIN').toUpperCase();
  const nowIso = new Date().toISOString();
  const actualPaymentDate =
    extractIsoDateOnly(paymentInput.payment_date) || nowIso.split('T')[0];
  const extRef = String(paymentInput.payment_reference || '').trim();
  const challanNo = String(paymentInput.challan_no || '').trim();
  const payMode = String(paymentInput.payment_mode || 'EXTERNAL SOFTWARE').trim();
  const remarks = String(paymentInput.payment_remarks || '').trim();
  const customVoucher = String(paymentInput.payment_voucher_no || '').trim();

  const updatedRecords: TdsDeductRecord[] = pendingTargets.map((entry) => {
    const bounds = getFinancialYearBounds(entry.financial_year || DEFAULT_TDS_FY);
    const seq = parseVoucherSequence(entry.tds_voucher_no) || 1;
    const payVoucher =
      customVoucher || `TDSPV/${bounds.shortLabel}/${String(seq).padStart(4, '0')}`;

    const prevHistory = parseStatusHistory(entry.status_history);
    const auditItem: TdsStatusAuditEntry = {
      action: 'MARK_PAID',
      from_status: 'PENDING',
      to_status: 'PAID',
      reason: remarks || 'External TDS payment reconciled & marked Payment Done',
      updated_by: actor,
      updated_at: nowIso,
      payment_voucher_no: payVoucher,
      payment_date: actualPaymentDate,
      payment_mode: payMode,
      payment_reference: extRef || undefined,
      challan_no: challanNo || undefined,
    };

    // Preserve deduction_month & tds_deduction_date strictly so cross-month payments remain under original deduction month
    return {
      ...entry,
      payment_status: 'PAID',
      payment_voucher_no: payVoucher,
      payment_date: actualPaymentDate,
      payment_mode: payMode,
      payment_reference: extRef,
      challan_no: challanNo,
      payment_remarks: remarks,
      paid_by: actor,
      paid_at: nowIso,
      updated_by: actor,
      updated_at: nowIso,
      status_history: [...prevHistory, auditItem],
    };
  });

  await persistTdsRecordsBatch(updatedRecords);
  return updatedRecords;
}

export async function markTdsPaymentDone(
  entry: TdsDeductRecord,
  paymentInput: {
    payment_date: string;
    payment_voucher_no?: string;
    payment_mode?: string;
    payment_reference?: string;
    challan_no?: string;
    payment_remarks?: string;
  }
): Promise<TdsDeductRecord> {
  const results = await markMultipleTdsPaymentsDone([entry], paymentInput);
  return results[0] || entry;
}

export async function correctTdsPaymentStatus(
  entry: TdsDeductRecord,
  correctionInput: {
    action: 'REVERT_TO_PENDING' | 'UPDATE_DETAILS';
    reason: string;
    payment_date?: string;
    payment_mode?: string;
    payment_reference?: string;
    challan_no?: string;
    payment_remarks?: string;
  }
): Promise<TdsDeductRecord> {
  const cleanReason = String(correctionInput.reason || '').trim();
  if (!cleanReason) {
    throw new Error('Mandatory correction reason is required for TDS audit compliance.');
  }

  const auth = getAuthenticatedUser();
  const actor = (auth?.username || 'ADMIN').toUpperCase();
  const nowIso = new Date().toISOString();
  const prevHistory = parseStatusHistory(entry.status_history);
  const fromStatus = entry.payment_status;

  let updated: TdsDeductRecord;
  if (correctionInput.action === 'REVERT_TO_PENDING') {
    const auditItem: TdsStatusAuditEntry = {
      action: 'REVERT_PENDING',
      from_status: fromStatus,
      to_status: 'PENDING',
      reason: cleanReason,
      updated_by: actor,
      updated_at: nowIso,
      payment_voucher_no: entry.payment_voucher_no,
      payment_date: entry.payment_date,
      payment_reference: entry.payment_reference,
      challan_no: entry.challan_no,
    };
    updated = {
      ...entry,
      payment_status: 'PENDING',
      payment_voucher_no: '',
      payment_date: '',
      payment_mode: '',
      payment_reference: '',
      challan_no: '',
      payment_remarks: `[Reverted by ${actor}: ${cleanReason}]`,
      paid_by: '',
      paid_at: '',
      updated_by: actor,
      updated_at: nowIso,
      status_history: [...prevHistory, auditItem],
    };
  } else {
    const nextDate =
      extractIsoDateOnly(correctionInput.payment_date) || entry.payment_date || nowIso.split('T')[0];
    const nextMode = String(correctionInput.payment_mode || entry.payment_mode || 'EXTERNAL SOFTWARE').trim();
    const nextRef = String(correctionInput.payment_reference ?? entry.payment_reference ?? '').trim();
    const nextChallan = String(correctionInput.challan_no ?? entry.challan_no ?? '').trim();
    const nextRemarks = String(correctionInput.payment_remarks ?? entry.payment_remarks ?? '').trim();

    const auditItem: TdsStatusAuditEntry = {
      action: 'CORRECT_DETAILS',
      from_status: fromStatus,
      to_status: fromStatus,
      reason: cleanReason,
      updated_by: actor,
      updated_at: nowIso,
      payment_voucher_no: entry.payment_voucher_no,
      payment_date: nextDate,
      payment_mode: nextMode,
      payment_reference: nextRef || undefined,
      challan_no: nextChallan || undefined,
    };

    updated = {
      ...entry,
      payment_date: nextDate,
      payment_mode: nextMode,
      payment_reference: nextRef,
      challan_no: nextChallan,
      payment_remarks: nextRemarks,
      updated_by: actor,
      updated_at: nowIso,
      status_history: [...prevHistory, auditItem],
    };
  }

  await persistTdsRecordsBatch([updated]);
  return updated;
}

export async function revertTdsPaymentStatus(
  entry: TdsDeductRecord,
  reason: string = 'Authorized status correction to Pending'
): Promise<void> {
  await correctTdsPaymentStatus(entry, {
    action: 'REVERT_TO_PENDING',
    reason,
  });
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
