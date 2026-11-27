import { addDays, differenceInCalendarDays, format, isValid, parse } from "date-fns";
import { enUS, vi, zhCN, type Locale } from "date-fns/locale";

const ISO = "yyyy-MM-dd";

const LOCALES: Record<string, Locale> = { en: enUS, vi, "zh-CN": zhCN };

export function dateLocale(lang: string): Locale {
  return LOCALES[lang] ?? enUS;
}

/** Parse a yyyy-MM-dd string as a local calendar date (no timezone drift). */
export function fromIso(iso: string): Date {
  return parse(iso, ISO, new Date());
}

export function toIso(d: Date): string {
  return format(d, ISO);
}

export function isIsoDate(s: string | undefined): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && isValid(fromIso(s));
}

export function todayIso(): string {
  return toIso(new Date());
}

export function shiftIso(iso: string, days: number): string {
  return toIso(addDays(fromIso(iso), days));
}

export function daysBetween(a: string, b: string): number {
  return differenceInCalendarDays(fromIso(b), fromIso(a));
}

/** Display format used across the app (all languages). */
export const DATE_FORMAT = "yyyy/MM/dd";

export function fmtDate(iso: string | undefined, lang: string): string {
  if (!isIsoDate(iso)) return "";
  return format(fromIso(iso), DATE_FORMAT, { locale: dateLocale(lang) });
}

export function fmtDateTime(isoTs: string, lang: string): string {
  const d = new Date(isoTs);
  return isValid(d) ? format(d, `${DATE_FORMAT} HH:mm`, { locale: dateLocale(lang) }) : isoTs;
}

/** Excel serial (1900 date system) → yyyy-MM-dd. */
export function excelSerialToIso(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400000);
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function isoToExcelSerial(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000 + 25569;
}
