// Sanitization, strict date normalization, Indian formatting, and financial unit conversion for System Reports
import { FinancialUnit, QuickDatePreset } from '../../types/systemReport.types';

export const INVALID_AGENCY_SET = new Set([
  '-', 'DRUMS', 'LOOSE', 'BALES', 'DRUM', 'LOOSE JUTE', 'UNASSIGNED', 'N/A', 'NONE', 'DIRECT', 'BALES/LOOSE', 'LOOSE/DRUMS', 'NO AGENCY', ''
]);

export function isInvalidAgency(agencyStr?: string | null): boolean {
  if (!agencyStr) return true;
  const clean = String(agencyStr).trim().toUpperCase();
  if (!clean || clean === '-') return true;
  if (INVALID_AGENCY_SET.has(clean)) return true;
  if (clean.includes('DRUM') || clean.includes('LOOSE') || clean.includes('BALE')) return true;
  return false;
}

export const INVALID_AREA_SET = new Set([
  '-', '—', '--', 'UNASSIGNED', 'UNASSIGNED AREA', 'N/A', 'NONE', 'NO AREA', 'NULL', 'UNDEFINED', ''
]);

export function isInvalidArea(areaStr?: string | null): boolean {
  if (!areaStr) return true;
  const clean = String(areaStr).trim().toUpperCase();
  if (!clean || clean === '-' || clean === '—' || clean === '--') return true;
  if (INVALID_AREA_SET.has(clean)) return true;
  return false;
}

const isValidYmd = (y: number, m: number, d: number): boolean => {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

/**
 * Parse a raw date string strictly into YYYY-MM-DD (using IST calendar date for ISO timestamps).
 * NEVER replaces missing or invalid dates with today's date — returns '' instead.
 */
export function parseOptionalISODate(dateStr?: string | null): string {
  if (!dateStr) return '';
  const clean = String(dateStr).trim();
  if (!clean || clean === '-' || clean === '—' || /^n\/?a$/i.test(clean) || /^null$/i.test(clean) || /^undefined$/i.test(clean)) {
    return '';
  }

  // Exact YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [y, m, d] = clean.split('-').map(Number);
    return isValidYmd(y, m, d) ? clean : '';
  }

  // YYYY/MM/DD or YYYY-M-D
  const ymdMatch = clean.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (ymdMatch) {
    const y = parseInt(ymdMatch[1], 10);
    const m = parseInt(ymdMatch[2], 10);
    const d = parseInt(ymdMatch[3], 10);
    return isValidYmd(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : '';
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = clean.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10);
    const y = parseInt(dmyMatch[3], 10);
    return isValidYmd(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : '';
  }

  // ISO timestamp with time or timezone -> extract IST date
  if (clean.includes('T') || clean.includes(' ')) {
    const dt = new Date(clean);
    if (!Number.isNaN(dt.getTime())) {
      const istStr = dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      if (/^\d{4}-\d{2}-\d{2}$/.test(istStr)) return istStr;
    }
    const prefix = clean.split(/[T\s]/)[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(prefix)) {
      const [y, m, d] = prefix.split('-').map(Number);
      if (isValidYmd(y, m, d)) return prefix;
    }
  }

  const parsed = new Date(clean);
  if (!Number.isNaN(parsed.getTime())) {
    const istStr = parsed.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    if (/^\d{4}-\d{2}-\d{2}$/.test(istStr)) return istStr;
  }

  return '';
}

/**
 * Normalizes date string to YYYY-MM-DD.
 * Returns '' if missing or unparseable (never fabricates today's date).
 */
export function normalizeToISODate(dateStr?: string | null): string {
  return parseOptionalISODate(dateStr);
}

export function getTodayISODate(): string {
  try {
    const ist = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    if (/^\d{4}-\d{2}-\d{2}$/.test(ist)) return ist;
  } catch {
    // Fallback below
  }
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function parseJsonItems(itemsField: any): any[] {
  if (!itemsField) return [];
  if (Array.isArray(itemsField)) return itemsField;
  if (typeof itemsField === 'string') {
    try {
      const parsed = JSON.parse(itemsField);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Exact Financial Year calculation (1 April to 31 March).
 * Returns '' when dateStr is missing or invalid.
 */
export function getFinancialYear(dateStr?: string | null): string {
  const iso = parseOptionalISODate(dateStr);
  if (!iso) return '';
  const [yStr, mStr] = iso.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  if (!year || !month) return '';
  return month >= 4 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
}

export function getFinancialYearBounds(fy: string): { from: string; to: string } | null {
  const m = String(fy || '').trim().match(/^(\d{4})-(\d{4})$/);
  if (!m) return null;
  const startYear = parseInt(m[1], 10);
  const endYear = parseInt(m[2], 10);
  if (endYear !== startYear + 1) return null;
  return {
    from: `${startYear}-04-01`,
    to: `${endYear}-03-31`
  };
}

export function getYearMonth(dateStr?: string | null): string {
  const iso = parseOptionalISODate(dateStr);
  return iso ? iso.substring(0, 7) : '';
}

export function resolveQuickDateRange(preset: QuickDatePreset): { dateFrom?: string; dateTo?: string; financialYear?: string } {
  if (!preset || preset === 'ALL' || preset === 'CUSTOM') return {};
  const today = getTodayISODate();
  const [y, m, d] = today.split('-').map(Number);
  const todayUtc = new Date(Date.UTC(y, m - 1, d));

  const fmtUtc = (dt: Date): string =>
    `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;

  const addDays = (dt: Date, days: number): Date => {
    const copy = new Date(dt.getTime());
    copy.setUTCDate(copy.getUTCDate() + days);
    return copy;
  };

  if (preset === 'TODAY') {
    return { dateFrom: today, dateTo: today };
  }
  if (preset === 'YESTERDAY') {
    const yest = fmtUtc(addDays(todayUtc, -1));
    return { dateFrom: yest, dateTo: yest };
  }
  if (preset === 'THIS_WEEK') {
    // Monday-based week
    const dow = todayUtc.getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    const mon = addDays(todayUtc, diffToMon);
    return { dateFrom: fmtUtc(mon), dateTo: today };
  }
  if (preset === 'PREV_WEEK') {
    const dow = todayUtc.getUTCDay();
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    const thisMon = addDays(todayUtc, diffToMon);
    const prevMon = addDays(thisMon, -7);
    const prevSun = addDays(thisMon, -1);
    return { dateFrom: fmtUtc(prevMon), dateTo: fmtUtc(prevSun) };
  }
  if (preset === 'THIS_MONTH') {
    return { dateFrom: `${y}-${pad2(m)}-01`, dateTo: today };
  }
  if (preset === 'PREV_MONTH') {
    const prevMonthEnd = new Date(Date.UTC(y, m - 1, 0));
    const pmY = prevMonthEnd.getUTCFullYear();
    const pmM = prevMonthEnd.getUTCMonth() + 1;
    return { dateFrom: `${pmY}-${pad2(pmM)}-01`, dateTo: fmtUtc(prevMonthEnd) };
  }
  if (preset === 'THIS_QUARTER') {
    // Indian FY Quarters: Q1 Apr-Jun, Q2 Jul-Sep, Q3 Oct-Dec, Q4 Jan-Mar
    let qStartYear = y;
    let qStartMonth = 4;
    if (m >= 4 && m <= 6) qStartMonth = 4;
    else if (m >= 7 && m <= 9) qStartMonth = 7;
    else if (m >= 10 && m <= 12) qStartMonth = 10;
    else qStartMonth = 1;
    return { dateFrom: `${qStartYear}-${pad2(qStartMonth)}-01`, dateTo: today };
  }
  if (preset === 'THIS_FY') {
    const startY = m >= 4 ? y : y - 1;
    const fy = `${startY}-${startY + 1}`;
    return { dateFrom: `${startY}-04-01`, dateTo: `${startY + 1}-03-31`, financialYear: fy };
  }
  if (preset === 'PREV_FY') {
    const startY = (m >= 4 ? y : y - 1) - 1;
    const fy = `${startY}-${startY + 1}`;
    return { dateFrom: `${startY}-04-01`, dateTo: `${startY + 1}-03-31`, financialYear: fy };
  }
  return {};
}

// =========================================================================
// Indian Formatting & Financial Unit Helpers (Section 40)
// =========================================================================

export function formatDisplayDate(dateStr?: string | null): string {
  const iso = parseOptionalISODate(dateStr);
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
}

export function formatMonthLabel(monthKey?: string | null): string {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey || '—';
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return dt.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function formatIndianNumber(value: number, decimals = 0): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

export function convertAmountByUnit(amountInr: number, unit: FinancialUnit = 'INR'): number {
  const val = Number(amountInr || 0);
  if (!Number.isFinite(val)) return 0;
  switch (unit) {
    case 'THOUSANDS':
      return val / 1_000;
    case 'LAKHS':
      return val / 100_000;
    case 'CRORES':
      return val / 10_000_000;
    case 'AUTO':
    case 'INR':
    default:
      return val;
  }
}

export function getUnitSuffix(unit: FinancialUnit = 'INR'): string {
  switch (unit) {
    case 'THOUSANDS':
      return 'K';
    case 'LAKHS':
      return 'L';
    case 'CRORES':
      return 'Cr';
    case 'AUTO':
      return 'Cr / L';
    default:
      return '';
  }
}

export function getUnitLabel(unit: FinancialUnit = 'INR'): string {
  switch (unit) {
    case 'AUTO':
      return 'Auto (₹ Cr / L)';
    case 'THOUSANDS':
      return 'Thousands (₹ K)';
    case 'LAKHS':
      return 'Lakhs (₹ L)';
    case 'CRORES':
      return 'Crores (₹ Cr)';
    default:
      return 'Actual INR (₹)';
  }
}

export function formatCurrencyINR(
  amountInr: number,
  unit: FinancialUnit = 'AUTO',
  decimals?: number
): string {
  const val = Number(amountInr || 0);
  if (!Number.isFinite(val)) return '₹0.00';
  const neg = val < 0;
  const abs = Math.abs(val);

  if (unit === 'AUTO') {
    const dec = decimals !== undefined ? decimals : 2;
    if (abs >= 10_000_000) {
      const scaled = abs / 10_000_000;
      return `${neg ? '-' : ''}₹${scaled.toLocaleString('en-IN', {
        minimumFractionDigits: dec,
        maximumFractionDigits: dec
      })} Cr`;
    }
    if (abs >= 100_000) {
      const scaled = abs / 100_000;
      return `${neg ? '-' : ''}₹${scaled.toLocaleString('en-IN', {
        minimumFractionDigits: dec,
        maximumFractionDigits: dec
      })} L`;
    }
    if (abs >= 1_000) {
      const scaled = abs / 1_000;
      return `${neg ? '-' : ''}₹${scaled.toLocaleString('en-IN', {
        minimumFractionDigits: dec,
        maximumFractionDigits: dec
      })} K`;
    }
    return `${neg ? '-' : ''}₹${abs.toLocaleString('en-IN', {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec
    })}`;
  }

  const absScaled = convertAmountByUnit(abs, unit);
  const dec = decimals !== undefined ? decimals : 2;
  const formatted = absScaled.toLocaleString('en-IN', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec
  });
  const suffix = getUnitSuffix(unit);
  return `${neg ? '-' : ''}₹${formatted}${suffix ? ` ${suffix}` : ''}`;
}

export function formatAxisCurrencyINR(
  amountInr: number,
  unit: FinancialUnit = 'AUTO'
): string {
  const val = Number(amountInr || 0);
  if (!Number.isFinite(val) || val === 0) return '₹0';
  const neg = val < 0;
  const abs = Math.abs(val);
  if (unit === 'AUTO') {
    if (abs >= 10_000_000) {
      const v = abs / 10_000_000;
      return `${neg ? '-' : ''}₹${v >= 10 ? v.toFixed(0) : v.toFixed(1)}Cr`;
    }
    if (abs >= 100_000) {
      const v = abs / 100_000;
      return `${neg ? '-' : ''}₹${v >= 10 ? v.toFixed(0) : v.toFixed(1)}L`;
    }
    if (abs >= 1_000) {
      return `${neg ? '-' : ''}₹${(abs / 1_000).toFixed(0)}K`;
    }
    return `${neg ? '-' : ''}₹${abs.toFixed(0)}`;
  }
  const suffix = getUnitSuffix(unit);
  return `${neg ? '-' : ''}₹${convertAmountByUnit(abs, unit).toFixed(0)}${suffix}`;
}

export function formatRateINR(rate: number): string {
  const val = Number(rate || 0);
  if (!Number.isFinite(val)) return '₹0.00';
  return `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatQuantityMT(mt: number, decimals = 3): string {
  const val = Number(mt || 0);
  if (!Number.isFinite(val)) return '0.000';
  return val.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function formatQuantityQTL(qtl: number): string {
  const val = Number(qtl || 0);
  if (!Number.isFinite(val)) return '0.00';
  return val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatPercent(pct: number | null | undefined, decimals = 2): string {
  if (pct === null || pct === undefined || !Number.isFinite(Number(pct))) return '—';
  return `${Number(pct).toFixed(decimals)}%`;
}

export function formatScore(score: number): string {
  const val = Number(score || 0);
  if (!Number.isFinite(val)) return '0.00';
  return val.toFixed(2);
}

export function formatCount(count: number): string {
  const val = Math.round(Number(count || 0));
  if (!Number.isFinite(val)) return '0';
  return val.toLocaleString('en-IN');
}
