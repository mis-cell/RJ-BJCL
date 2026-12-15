// Strict IST (Asia/Kolkata) Date, Time, and Duration Parsing Utilities for Bally Jute Mill Gate System

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const IST_TIMEZONE = "Asia/Kolkata";

export interface ParsedDateParts {
  year: number;
  month: number;
  day: number;
  ymd: string;
}

export interface ParsedTimeParts {
  hours24: number;
  minutes: number;
  seconds: number;
  display12h: string;
}

export interface ParsedIstDateTime {
  timestampMs: number | null;
  ymd: string | null;
  dateDisplay: string;
  timeDisplay: string;
  isValid: boolean;
  hasDate: boolean;
  hasTime: boolean;
}

/** Returns current YYYY-MM-DD in IST (Asia/Kolkata). */
export function getIstTodayYmd(nowMs: number = Date.now()): string {
  return formatIstYmd(nowMs);
}

/** Formats epoch ms into YYYY-MM-DD in IST. */
export function formatIstYmd(ms: number): string {
  if (!Number.isFinite(ms)) return "";
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: IST_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(ms));
  } catch {
    const shifted = new Date(ms + IST_OFFSET_MS);
    const y = shifted.getUTCFullYear();
    const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
    const d = String(shifted.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
}

/** Formats epoch ms into 12-hour IST time string like "04:58 AM". */
export function formatIstTime12h(ms: number): string {
  if (!Number.isFinite(ms)) return "Time Not Available";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: IST_TIMEZONE,
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(ms));
  } catch {
    const shifted = new Date(ms + IST_OFFSET_MS);
    const h24 = shifted.getUTCHours();
    const m = String(shifted.getUTCMinutes()).padStart(2, "0");
    const period = h24 >= 12 ? "PM" : "AM";
    const h12 = String(h24 % 12 || 12).padStart(2, "0");
    return `${h12}:${m} ${period}`;
  }
}

/** Formats YYYY-MM-DD into readable date like "30 Sep 2026". */
export function formatReadableDateFromYmd(ymd: string | null | undefined): string {
  if (!ymd) return "Not Recorded";
  const parsed = parseGateDate(ymd);
  if (!parsed) return "Not Recorded";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${String(parsed.day).padStart(2, "0")} ${months[parsed.month - 1]} ${parsed.year}`;
}

/** Validates calendar date parts without rollover bugs. */
function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

/** Parses YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, or ISO timestamps into IST date parts. */
export function parseGateDate(raw: string | null | undefined): ParsedDateParts | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  // ISO timestamp e.g. 2026-09-30T11:20:00Z or 2026-09-30T11:20:00+00:00
  if (trimmed.includes("T") || /\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)) {
    const ms = Date.parse(trimmed);
    if (Number.isFinite(ms)) {
      const ymd = formatIstYmd(ms);
      const [y, m, d] = ymd.split("-").map(Number);
      if (isValidCalendarDate(y, m, d)) {
        return { year: y, month: m, day: d, ymd };
      }
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD
  let m = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (isValidCalendarDate(year, month, day)) {
      const ymd = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      return { year, month, day, ymd };
    }
    return null;
  }

  // DD-MM-YYYY or DD/MM/YYYY
  m = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = Number(m[3]);
    if (isValidCalendarDate(year, month, day)) {
      const ymd = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      return { year, month, day, ymd };
    }
    return null;
  }

  return null;
}

/** Parses 12h ("04:58 am", "07:36 AM") or 24h ("14:30", "14:30:15") or ISO timestamp into IST time parts. */
export function parseGateTime(raw: string | null | undefined): ParsedTimeParts | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  // ISO timestamp string
  if (trimmed.includes("T") || /\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)) {
    const ms = Date.parse(trimmed);
    if (Number.isFinite(ms)) {
      const shifted = new Date(ms + IST_OFFSET_MS);
      const hours24 = shifted.getUTCHours();
      const minutes = shifted.getUTCMinutes();
      const seconds = shifted.getUTCSeconds();
      return {
        hours24,
        minutes,
        seconds,
        display12h: format12h(hours24, minutes),
      };
    }
  }

  // 12-hour format: hh:mm(:ss)? am/pm (supports dots like a.m. or spacing)
  const m12 = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)$/i);
  if (m12) {
    let hours = Number(m12[1]);
    const minutes = Number(m12[2]);
    const seconds = m12[3] ? Number(m12[3]) : 0;
    const ampm = m12[4].toLowerCase().replace(/\./g, "");
    if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) {
      return null;
    }
    if (ampm === "am") {
      hours = hours === 12 ? 0 : hours;
    } else {
      hours = hours === 12 ? 12 : hours + 12;
    }
    return {
      hours24: hours,
      minutes,
      seconds,
      display12h: format12h(hours, minutes),
    };
  }

  // 24-hour format: HH:mm(:ss)?
  const m24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m24) {
    const hours24 = Number(m24[1]);
    const minutes = Number(m24[2]);
    const seconds = m24[3] ? Number(m24[3]) : 0;
    if (hours24 < 0 || hours24 > 23 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) {
      return null;
    }
    return {
      hours24,
      minutes,
      seconds,
      display12h: format12h(hours24, minutes),
    };
  }

  return null;
}

function format12h(hours24: number, minutes: number): string {
  const period = hours24 >= 12 ? "PM" : "AM";
  const h12 = String(hours24 % 12 || 12).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  return `${h12}:${mm} ${period}`;
}

/**
 * Combines separate entry_date + in_time (or out_date + out_time) in IST.
 * Also handles cases where date/time is stored as an ISO string in either field.
 * Never returns NaN or guesses missing parts.
 */
export function parseIstDateAndTime(
  dateRaw?: string | null,
  timeRaw?: string | null
): ParsedIstDateTime {
  const trimmedDate = String(dateRaw || "").trim();
  const trimmedTime = String(timeRaw || "").trim();

  // Case 1: timeRaw itself is an ISO timestamp (e.g. legacy write to out_time)
  if (trimmedTime && (trimmedTime.includes("T") || /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmedTime))) {
    const ms = Date.parse(trimmedTime);
    if (Number.isFinite(ms)) {
      const ymd = formatIstYmd(ms);
      return {
        timestampMs: ms,
        ymd,
        dateDisplay: formatReadableDateFromYmd(ymd),
        timeDisplay: formatIstTime12h(ms),
        isValid: true,
        hasDate: true,
        hasTime: true,
      };
    }
  }

  // Case 2: dateRaw itself is an ISO timestamp without separate timeRaw
  if (trimmedDate && !trimmedTime && (trimmedDate.includes("T") || /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmedDate))) {
    const ms = Date.parse(trimmedDate);
    if (Number.isFinite(ms)) {
      const ymd = formatIstYmd(ms);
      return {
        timestampMs: ms,
        ymd,
        dateDisplay: formatReadableDateFromYmd(ymd),
        timeDisplay: formatIstTime12h(ms),
        isValid: true,
        hasDate: true,
        hasTime: true,
      };
    }
  }

  const parsedDate = parseGateDate(trimmedDate);
  const parsedTime = parseGateTime(trimmedTime);

  if (parsedDate && parsedTime) {
    const utcMs =
      Date.UTC(
        parsedDate.year,
        parsedDate.month - 1,
        parsedDate.day,
        parsedTime.hours24,
        parsedTime.minutes,
        parsedTime.seconds
      ) - IST_OFFSET_MS;

    return {
      timestampMs: utcMs,
      ymd: parsedDate.ymd,
      dateDisplay: formatReadableDateFromYmd(parsedDate.ymd),
      timeDisplay: parsedTime.display12h,
      isValid: Number.isFinite(utcMs),
      hasDate: true,
      hasTime: true,
    };
  }

  return {
    timestampMs: null,
    ymd: parsedDate ? parsedDate.ymd : null,
    dateDisplay: parsedDate ? formatReadableDateFromYmd(parsedDate.ymd) : "Date Not Available",
    timeDisplay: parsedTime ? parsedTime.display12h : "Time Not Available",
    isValid: false,
    hasDate: Boolean(parsedDate),
    hasTime: Boolean(parsedTime),
  };
}

/** Parses any optional ISO timestamp string safely (e.g., created_at / updated_at / millGrossTime). */
export function parseOptionalIsoTimestamp(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

/** Human-readable duration formatter (e.g. "35 minutes", "2 hours 15 minutes", "1 day 4 hours"). */
export function formatHumanDuration(durationMs: number | null | undefined): string {
  if (durationMs === null || durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) {
    return "Time Not Available";
  }

  const totalMinutes = Math.floor(durationMs / 60_000);
  if (totalMinutes < 1) return "Less than 1 minute";
  if (totalMinutes < 60) {
    return totalMinutes === 1 ? "1 minute" : `${totalMinutes} minutes`;
  }

  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    const hrLabel = totalHours === 1 ? "1 hour" : `${totalHours} hours`;
    if (remMinutes === 0) return hrLabel;
    const minLabel = remMinutes === 1 ? "1 minute" : `${remMinutes} minutes`;
    return `${hrLabel} ${minLabel}`;
  }

  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  const dayLabel = days === 1 ? "1 day" : `${days} days`;
  if (remHours === 0) return dayLabel;
  const hrLabel = remHours === 1 ? "1 hour" : `${remHours} hours`;
  return `${dayLabel} ${hrLabel}`;
}

/** Compact duration for dense tables ("35m", "2h 15m", "1d 4h"). */
export function formatShortDuration(durationMs: number | null | undefined): string {
  if (durationMs === null || durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) {
    return "Time N/A";
  }
  const totalMinutes = Math.floor(durationMs / 60_000);
  if (totalMinutes < 1) return "< 1m";
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return remMinutes === 0 ? `${totalHours}h` : `${totalHours}h ${remMinutes}m`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours === 0 ? `${days}d` : `${days}d ${remHours}h`;
}

/** Returns current IST date (YYYY-MM-DD) and formatted 12h time (hh:mm am/pm) matching existing DB format. */
export function getCurrentIstDbDateTime(nowMs: number = Date.now()): {
  entryDate: string;
  time12hLower: string;
  isoTimestamp: string;
} {
  const entryDate = formatIstYmd(nowMs);
  const time12hLower = formatIstTime12h(nowMs).toLowerCase();
  return {
    entryDate,
    time12hLower,
    isoTimestamp: new Date(nowMs).toISOString(),
  };
}
