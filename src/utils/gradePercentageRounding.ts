/**
 * Universal Grade Percentage Rounding Utility (Display-Level Only)
 *
 * Automatically rounds all grade composition / mix / share percentages to the
 * nearest multiple of 10% (midpoint >= 5% rounds up, < 5% rounds down) and
 * preserves an exact combined sum of 100% across any number of grades (1, 2, 3, ..., N)
 * using the Largest Remainder Method (Hamilton method on 10%-units).
 *
 * Does NOT hardcode any grade names, percentage values, or grade counts, and
 * keeps original raw weights/values untouched for database & calculation accuracy.
 */

export interface RoundedGradeItem<T> {
  item: T;
  rawPct: number;
  roundedPct: number;
}

export interface GradeCompositionEntry {
  grade: string;
  value: number;
}

export interface FormatGradeCompositionOptions {
  omitZero?: boolean;
  separator?: string;
}

/**
 * Given an array of non-negative weights, quantities, amounts, or raw percentages,
 * returns integer percentages that are multiples of 10 (0, 10, ..., 100) and sum
 * to exactly 100 (or all 0 if total <= 0).
 */
export function roundPercentagesToTen(values: number[]): number[] {
  if (!values || values.length === 0) return [];

  const sanitized = values.map(v => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  });

  const total = sanitized.reduce((sum, v) => sum + v, 0);
  if (total <= 0) {
    return sanitized.map(() => 0);
  }

  const buckets = sanitized.map((val, idx) => {
    const exactTens = (val / total) * 10;
    const floorUnits = Math.floor(exactTens + 1e-9);
    const remainder = Math.max(0, exactTens - floorUnits);
    return {
      idx,
      val,
      units: floorUnits,
      remainder
    };
  });

  const allocatedUnits = buckets.reduce((sum, b) => sum + b.units, 0);
  let deficit = 10 - allocatedUnits;

  if (deficit > 0) {
    const rankedForIncrement = buckets
      .slice()
      .sort((a, b) => {
        if (Math.abs(b.remainder - a.remainder) > 1e-9) {
          return b.remainder - a.remainder;
        }
        if (b.val !== a.val) {
          return b.val - a.val;
        }
        return a.idx - b.idx;
      });

    for (let i = 0; i < rankedForIncrement.length && deficit > 0; i++) {
      buckets[rankedForIncrement[i].idx].units += 1;
      deficit -= 1;
    }
  } else if (deficit < 0) {
    const rankedForDecrement = buckets
      .slice()
      .filter(b => b.units > 0)
      .sort((a, b) => {
        if (Math.abs(a.remainder - b.remainder) > 1e-9) {
          return a.remainder - b.remainder;
        }
        if (a.val !== b.val) {
          return a.val - b.val;
        }
        return b.idx - a.idx;
      });

    for (let i = 0; i < rankedForDecrement.length && deficit < 0; i++) {
      buckets[rankedForDecrement[i].idx].units -= 1;
      deficit += 1;
    }
  }

  return buckets.map(b => b.units * 10);
}

/**
 * Attaches exact `rawPct` and rounded integer `roundedPct` (nearest 10%, summing to 100%)
 * to each item in any dynamic list of grades without mutating the source objects.
 */
export function roundGradeItemsToTen<T>(
  items: T[],
  getValue: (item: T) => number
): Array<RoundedGradeItem<T>> {
  if (!items || items.length === 0) return [];

  const values = items.map(item => {
    const n = Number(getValue(item));
    return Number.isFinite(n) && n > 0 ? n : 0;
  });
  const total = values.reduce((sum, v) => sum + v, 0);
  const roundedList = roundPercentagesToTen(values);

  return items.map((item, idx) => ({
    item,
    rawPct: total > 0 ? (values[idx] / total) * 100 : 0,
    roundedPct: roundedList[idx] ?? 0
  }));
}

/**
 * Formats a dynamic grade composition list as integer 10%-step percentages
 * with no decimal places (e.g. "TD6 40%, TD7 60%" or "TD5 100%").
 */
export function formatRoundedGradeComposition(
  entries: GradeCompositionEntry[],
  options: FormatGradeCompositionOptions = {}
): string {
  const { omitZero = true, separator = ', ' } = options;
  if (!entries || entries.length === 0) return '—';

  const rounded = roundGradeItemsToTen(entries, e => e.value);
  const filtered = omitZero ? rounded.filter(r => r.roundedPct > 0) : rounded;
  const displayRows = filtered.length > 0 ? filtered : rounded;

  return displayRows
    .map(r => `${r.item.grade} ${r.roundedPct}%`)
    .join(separator);
}
