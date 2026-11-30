import type {
  ApprovalSummary,
  ItemType,
  TaskFilters,
  TaskStatus,
  TaskType,
  ValidationTask,
} from "@/types";
import { TASK_STATUSES, APPROVAL_SUMMARIES } from "@/types";

export const norm = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Values the SERVER derives (TaskRepository): approval roll-up and counts. The FE only reads them;
 * the fallbacks cover a task not yet re-read from the server.
 */
export function approvalCounts(task: ValidationTask) {
  const p = task.approvalProgress;
  if (p) return { total: p.total, APPROVED: p.approved, PENDING: p.total - p.approved };
  const c = { total: task.approvers.length, APPROVED: 0, PENDING: 0 };
  for (const a of task.approvers) c[a.status]++;
  return c;
}

export function approvalSummary(task: ValidationTask): ApprovalSummary {
  return task.approvalSummary ?? "NONE";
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

export function newId() {
  // randomUUID exists only in secure contexts (HTTPS / localhost); plain-http hosts such as a NAS need the fallback.
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; // RFC 4122 v4
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Documents already filled in and someone has signed → it may be changed (ADMIN) but not cleared (server checks too). */
export const documentsLocked = (task: Pick<ValidationTask, "documents" | "approvers">) =>
  !!task.documents?.trim() && task.approvers.some((a) => a.status === "APPROVED");

/** A Run task its worker ticked "Completed" (Run has no workflow: that box is its only status). */
export const runDone = (task: Pick<ValidationTask, "type" | "status">) => task.type === "Run" && task.status === "COMPLETED";

/**
 * This task's row for an approver column — undefined = that approver isn't required on the task (picked out at
 * creation, or a Run): the cell is shaded like a Run, nothing to sign.
 */
export const approverOf = (task: Pick<ValidationTask, "type" | "approvers">, name: string) =>
  task.type === "Run" ? undefined : task.approvers.find((a) => a.name === name);
