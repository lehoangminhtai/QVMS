/**
 * Rules for picking a task's planned dates in place (Gantt date cells — saved as soon as they pass):
 *  - both dates, or neither (clearing both is allowed);
 *  - Must Completed on or after Must Start — the same day is fine (same as the form and the server).
 * `null` = the pair can be saved; otherwise which rule is broken (and which input to mark).
 * No imports on purpose: `node scripts/check-date-draft.ts` runs the cases.
 */
export type DateDraftError = "startMissing" | "endMissing" | "order";

export function dateDraftError(start: string, end: string): DateDraftError | null {
  if (!start && end) return "startMissing";
  if (start && !end) return "endMissing";
  if (start && end && end < start) return "order"; // yyyy-mm-dd compares as text; same day = a one-day task
  return null;
}
