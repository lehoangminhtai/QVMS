import { addDays, format, getISOWeek, getWeek, startOfWeek } from "date-fns";
import type { ValidationTask } from "@/types";
import { dateLocale, fromIso, toIso } from "@/lib/dates";

export type ViewMode = "day" | "week" | "month";
export const BASE_DAY_WIDTH: Record<ViewMode, number> = { day: 36, week: 14, month: 4 };
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;

/** A group header row (Family = 0, Lines = 1, Process = 2) — built and counted by the server (Task@gantt). */
export interface GroupNode {
  key: string;
  level: 0 | 1 | 2;
  label: string;
  count: number;
}

export type GanttRow =
  | { kind: "group"; node: GroupNode }
  | { kind: "task"; task: ValidationTask; parentKey: string };

export interface Range {
  start: string; // always the user's first day of the week (src/lib/weekStart.ts)
  days: number;
}

export interface Segment {
  key: string;
  label: string;
  start: number; // day index
  days: number;
  sub?: string;
  weekend?: boolean;
  today?: boolean;
}

function segments(range: Range, keyOf: (d: Date) => string, labelOf: (d: Date) => string): Segment[] {
  const out: Segment[] = [];
  const s = fromIso(range.start);
  for (let i = 0; i < range.days; i++) {
    const d = addDays(s, i);
    const k = keyOf(d);
    const last = out[out.length - 1];
    if (last && last.key === k) last.days++;
    else out.push({ key: k, label: labelOf(d), start: i, days: 1 });
  }
  return out;
}

export function headerRows(range: Range, mode: ViewMode, lang: string, today: string, weekStartsOn: 0 | 1 | 6 = 1) {
  const locale = dateLocale(lang);
  const f = (p: string) => (d: Date) => format(d, p, { locale });
  if (mode === "month")
    return {
      top: segments(range, f("yyyy"), f("yyyy")),
      bottom: segments(range, f("yyyy-MM"), f("LLL")),
    };
  const top = segments(range, f("yyyy-MM"), f("LLLL yyyy"));
  if (mode === "week")
    return {
      top,
      // week columns + numbers follow the user's first weekday (Monday = ISO weeks)
      bottom: segments(
        range,
        (d) => toIso(startOfWeek(d, { weekStartsOn })),
        (d) => `W${String(weekStartsOn === 1 ? getISOWeek(d) : getWeek(d, { weekStartsOn, firstWeekContainsDate: 1 })).padStart(2, "0")}`,
      ),
    };
  return {
    top,
    bottom: segments(range, toIso, f("d")).map((seg) => {
      const d = fromIso(seg.key);
      // `weekend` = Sunday only (Saturday is a working day)
      return { ...seg, sub: format(d, "EEEEE", { locale }), weekend: d.getDay() === 0, today: seg.key === today };
    }),
  };
}

// ---------------------------------------------------------------------------
// Row reordering — the server computes the new order (Task@move); only the row reference lives here.
// ---------------------------------------------------------------------------

export type RowRef = { kind: "group"; key: string } | { kind: "task"; id: string };

/** The server's timeline starts on a Monday; move its start back to the user's first weekday (adds ≤ 6 days). */
export function alignRange(range: Range, weekStartsOn: 0 | 1 | 6): Range {
  const back = (fromIso(range.start).getDay() - weekStartsOn + 7) % 7;
  return back ? { start: toIso(addDays(fromIso(range.start), -back)), days: range.days + back } : range;
}
