export type FinancialYearSelection = number | 'ALL';

/**
 * Returns the starting calendar year of the Indian Financial Year (01-04-YYYY to 31-03-(YYYY+1)).
 * @param year 4-digit calendar year
 * @param month 0-indexed month (0 = Jan ... 11 = Dec)
 */
export function getFinancialYearStartFromParts(year: number, month: number): number {
  return month >= 3 ? year : year - 1;
}

/**
 * Returns the starting calendar year of the Financial Year containing `refDate`.
 */
export function getCurrentFinancialYearStart(refDate: Date = new Date()): number {
  return getFinancialYearStartFromParts(refDate.getFullYear(), refDate.getMonth());
}

/**
 * Formats an FY start year as `FY2026-2027`.
 */
export function formatFinancialYearLabel(fyStart: number): string {
  return `FY${fyStart}-${fyStart + 1}`;
}

/**
 * Formats the exact date span of an FY as `01-04-2026 to 31-03-2027`.
 */
export function formatFinancialYearRange(fyStart: number): string {
  return `01-04-${fyStart} to 31-03-${fyStart + 1}`;
}

/**
 * Checks whether a (year, month 0-11) pair falls inside the given Financial Year.
 */
export function isDateInFinancialYear(year: number, month: number, fyStart: number): boolean {
  return getFinancialYearStartFromParts(year, month) === fyStart;
}

/**
 * Returns the actual calendar year of a 0-indexed month inside a given Financial Year.
 */
export function getCalendarYearForMonthInFy(month: number, fyStart: number): number {
  return month >= 3 ? fyStart : fyStart + 1;
}

/**
 * Formats a concise human-readable scope label for UI badges and empty states.
 */
export function formatFinancialYearScopeLabel(
  fySelection: FinancialYearSelection,
  selectedMonth: number | null,
  monthNames: string[]
): string {
  if (fySelection === 'ALL') {
    return selectedMonth !== null
      ? `${monthNames[selectedMonth]} (All FYs)`
      : 'All Financial Years';
  }
  const fyLabel = formatFinancialYearLabel(fySelection);
  if (selectedMonth !== null) {
    return `${monthNames[selectedMonth]} ${getCalendarYearForMonthInFy(selectedMonth, fySelection)} (${fyLabel})`;
  }
  return `${fyLabel} (${formatFinancialYearRange(fySelection)})`;
}
