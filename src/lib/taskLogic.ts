import type {
  ApprovalSummary,
  DateField,
  ItemType,
  TaskFilters,
  TaskStatus,
  TaskType,
  ValidationTask,
} from "@/types";
import { TASK_STATUSES, APPROVAL_SUMMARIES } from "@/types";
import { todayIso } from "@/lib/dates";

export const norm = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Display status = stored status, plus two schedule-derived states.
 * Assumption (not defined by the source workbook): a task that is NOT_STARTED / IN_PROGRESS
 *  - whose planned completion date has passed is shown as OVERDUE;
 *  - whose planned start date has been reached is shown as IN_PROGRESS.
 * The stored status is never overwritten by this rule.
 */
export function displayStatus(task: ValidationTask, today = todayIso()): TaskStatus {
  const s = task.status;
  if (s !== "NOT_STARTED" && s !== "IN_PROGRESS") return s;
  if (task.mustCompleted && task.mustCompleted < today) return "OVERDUE";
  if (s === "NOT_STARTED" && task.mustStart && task.mustStart <= today) return "IN_PROGRESS";
  return s;
}

export function isScheduleDerived(task: ValidationTask, today = todayIso()) {
  return displayStatus(task, today) !== task.status;
}

export function approvalCounts(task: ValidationTask) {
  const c = { total: task.approvers.length, APPROVED: 0, REJECTED: 0, NEEDS_REVIEW: 0, PENDING: 0 };
  for (const a of task.approvers) c[a.status]++;
  return c;
}

export function approvalSummary(task: ValidationTask): ApprovalSummary {
  const c = approvalCounts(task);
  if (c.REJECTED) return "REJECTED";
  if (c.total && c.APPROVED === c.total) return "APPROVED";
  if (c.NEEDS_REVIEW) return "NEEDS_REVIEW";
  if (c.APPROVED) return "IN_REVIEW";
  return "NONE";
}

export function typeForItem(items: string, mapping: ItemType[]): TaskType | undefined {
  const n = norm(items);
  return mapping.find((m) => norm(m.name) === n)?.type;
}

/** Identity used to detect duplicates on Excel merge. */
export function taskKey(t: Pick<ValidationTask, "family" | "lines" | "process" | "items">) {
  return [t.family, t.lines, t.process, t.items].map(norm).join("|");
}

export const emptyFilters = (): TaskFilters => ({
  search: "",
  family: [],
  lines: [],
  process: [],
  items: [],
  type: [],
  owner: [],
  status: [],
  approval: [],
  dateFrom: "",
  dateTo: "",
  dates: {},
});

export function activeFilterCount(f: TaskFilters) {
  return (
    (f.search ? 1 : 0) +
    (f.dateFrom || f.dateTo ? 1 : 0) +
    Object.values(f.dates).filter((r) => r && (r.from || r.to)).length +
    [f.family, f.lines, f.process, f.items, f.type, f.owner, f.status, f.approval].filter((a) => a.length).length
  );
}

const inList = (list: string[], v: string | undefined) => !list.length || list.includes(v ?? "");

export function applyFilters(tasks: ValidationTask[], f: TaskFilters, today = todayIso()) {
  const q = norm(f.search);
  return tasks.filter((t) => {
    if (
      !inList(f.family, t.family) ||
      !inList(f.lines, t.lines) ||
      !inList(f.process, t.process) ||
      !inList(f.items, t.items) ||
      !inList(f.type, t.type) ||
      !inList(f.owner, t.documentOwner)
    )
      return false;
    if (f.status.length && !f.status.includes(displayStatus(t, today))) return false;
    if (f.approval.length && !f.approval.includes(approvalSummary(t))) return false;
    if (f.dateFrom || f.dateTo) {
      // planned window must overlap the selected range
      const start = t.mustStart ?? t.mustCompleted;
      const end = t.mustCompleted ?? t.mustStart;
      if (!start || !end) return false;
      if (f.dateFrom && end < f.dateFrom) return false;
      if (f.dateTo && start > f.dateTo) return false;
    }
    for (const [field, r] of Object.entries(f.dates) as [DateField, { from: string; to: string } | undefined][]) {
      if (!r || (!r.from && !r.to)) continue;
      const v = t[field];
      if (!v || (r.from && v < r.from) || (r.to && v > r.to)) return false;
    }
    if (q) {
      const hay = norm(
        [t.family, t.lines, t.process, t.items, t.type, t.documents, t.documentOwner, ...t.approvers.map((a) => a.name)].join(" "),
      );
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

const ARRAY_KEYS = ["family", "lines", "process", "items", "type", "owner", "status", "approval"] as const;

/** URL query (e.g. from dashboard drill-down) → filters. Multiple values are comma-free: use repeated params. */
export function filtersFromParams(params: URLSearchParams): TaskFilters {
  const f = emptyFilters();
  f.search = params.get("q") ?? "";
  f.dateFrom = params.get("from") ?? "";
  f.dateTo = params.get("to") ?? "";
  for (const k of ARRAY_KEYS) {
    const vals = params.getAll(k);
    if (k === "status") f.status = vals.filter((v): v is TaskStatus => (TASK_STATUSES as readonly string[]).includes(v));
    else if (k === "approval")
      f.approval = vals.filter((v): v is ApprovalSummary => (APPROVAL_SUMMARIES as readonly string[]).includes(v));
    else f[k] = vals;
  }
  return f;
}

export function filtersToQuery(partial: Partial<TaskFilters>): string {
  const p = new URLSearchParams();
  if (partial.search) p.set("q", partial.search);
  if (partial.dateFrom) p.set("from", partial.dateFrom);
  if (partial.dateTo) p.set("to", partial.dateTo);
  for (const k of ARRAY_KEYS) for (const v of partial[k] ?? []) p.append(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function uniqueSorted(values: (string | undefined)[]) {
  return [...new Set(values.filter((v): v is string => !!v && !!v.trim()))].sort((a, b) => a.localeCompare(b));
}

export function newId() {
  // randomUUID exists only in secure contexts (HTTPS / localhost); plain-http hosts such as a NAS need the fallback.
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; // RFC 4122 v4
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
