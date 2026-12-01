import type {
  ImportMode,
  ImportResult,
  OptionField,
  SelectOption,
  TaskFilters,
  TaskInput,
  ValidationTask,
} from "@/types";
import { api, type Query } from "./apiClient";

export interface TaskSort {
  by: string; // column id, e.g. "mustStart" or "appr:Toby"
  dir: "asc" | "desc";
}

/** TaskFilters → query params of Task@index / Task@dashboard (search + filters run on the server). */
export function filterQuery(f?: Partial<TaskFilters>, sort?: TaskSort): Query {
  if (!f) return sort ? { sortBy: sort.by, sortDir: sort.dir } : {};
  const q: Query = {
    q: f.search?.trim() || undefined,
    family: f.family,
    lines: f.lines,
    process: f.process,
    items: f.items,
    type: f.type,
    owner: f.owner,
    status: f.status,
    approval: f.approval,
    from: f.dateFrom || undefined,
    to: f.dateTo || undefined,
    sortBy: sort?.by,
    sortDir: sort?.dir,
  };
  for (const [field, r] of Object.entries(f.dates ?? {})) {
    if (r?.from) q[`dates[${field}][from]`] = r.from;
    if (r?.to) q[`dates[${field}][to]`] = r.to;
  }
  return q;
}

export interface TaskPage {
  rows: ValidationTask[];
  approverColumns: string[]; // table approver columns (active APPROVER users, in order)
  total: number; // matching the filters
  totalAll: number; // all tasks
  page: number;
  pageSize: number;
}

/** Display rows of the Gantt, built by the server: group headers (Family / Lines / Process) + tasks, in order. */
export type GanttItem =
  | {
      kind: "group";
      key: string;
      level: 0 | 1 | 2;
      label: string;
      count: number;
    }
  | { kind: "task"; parentKey: string; task: ValidationTask };

export interface GanttChunk {
  items: GanttItem[];
  loaded: number; // tasks in this chunk
  total: number; // tasks matching the filters
  offset: number;
  range: { start: string; days: number }; // timeline span (server)
  approverColumns: string[]; // Details drawer approver columns (active APPROVER users, in order)
  marks: GanttMark[]; // important dates (red lines), shared by everyone
}

/** An important date drawn as a red line on the Gantt. */
export interface GanttMark {
  id: number;
  taskId: string | null; // set = drawn on that task's row only (right-click → Critical); null = across the Gantt
  date: string; // yyyy-mm-dd
  label: string | null;
}

/** Aggregates for the Dashboard, computed on the server for the given filters. */
export interface DashboardData {
  total: number;
  kpi: Record<ValidationTask["status"], number>;
  byStatus: { status: ValidationTask["status"]; value: number }[];
  byFamily: (Record<string, string | number> & {
    name: string;
    total: number;
  })[];
  byProcess: (Record<string, string | number> & {
    name: string;
    total: number;
  })[];
  stages: { name: string; total: number; done: number }[];
  pendingApprovals: ValidationTask[];
  recent: ValidationTask[];
}

type ApprovalAction = "APPROVE" | "RESET";

/** Validation tasks — backed by the QVMS API (`?c=Task`). */
export const taskService = {
  /** One page of a server-side search / filter / sort (Validation Tasks table). */
  list: (
    filters: Partial<TaskFilters>,
    sort: TaskSort | undefined,
    page: number,
    pageSize: number,
  ) =>
    api.get<TaskPage>("Task", "index", {
      ...filterQuery(filters, sort),
      page: String(page),
      pageSize: String(pageSize),
    }),
  /** Every matching row (Excel export). */
  listAll: (filters: Partial<TaskFilters>, sort?: TaskSort) =>
    api.get<TaskPage>("Task", "index", {
      ...filterQuery(filters, sort),
      all: "1",
    }),
  show: (id: string) => api.get<ValidationTask>("Task", "show", { id }),
  /** Choices of one dropdown, searched on the server. */
  options: (field: OptionField, q = "") =>
    api.get<SelectOption[]>("Task", "options", { field, q }),
  /** A chunk of the Gantt in hierarchy order + full group stats + the timeline range — one call per chunk.
   *  `flat` = list view: tasks only (no group headers), newest created first. */
  gantt: (
    filters: Partial<TaskFilters>,
    offset: number,
    limit: number,
    flat = false,
  ) =>
    api.get<GanttChunk>("Task", "gantt", {
      ...filterQuery(filters),
      offset: String(offset),
      limit: String(limit),
      flat: flat ? "1" : undefined,
    }),
  dashboard: (filters: Partial<TaskFilters>) =>
    api.get<DashboardData>("Task", "dashboard", filterQuery(filters)),
  create: (input: TaskInput) =>
    api.post<ValidationTask>("Task", "store", input),
  update: (id: string, input: TaskInput) =>
    api.post<ValidationTask>("Task", "update", { id, ...input }),
  updateDates: (id: string, mustStart: string, mustCompleted: string) =>
    api.post<ValidationTask>("Task", "updateDates", {
      id,
      mustStart,
      mustCompleted,
    }),
  remove: (ids: string[]) =>
    api.post<{ deleted: number }>("Task", "destroy", { ids }),
  /** Worker sends the task for approval (saving `documents` in the same call): NOT_STARTED → PENDING_APPROVAL (Run / no approvers → COMPLETED). */
  /** `approvers` = the Submit modal's ticked names (omitted = keep the task's). */
  submit: (id: string, documents?: string, approvers?: string[]) =>
    api.post<ValidationTask>("Task", "submit", { id, documents, approvers }),
  /** Sign / reset. The last signature completes the task; resetting one re-opens it. */
  approval: (id: string, approver: string, action: ApprovalAction) =>
    api.post<ValidationTask>("Task", "approval", { id, approver, action }),
  /** Drag & drop in the Gantt: place `id` before/after a sibling task; the server renumbers the order. */
  /** Drop before / after `targetId`; a target in another Process moves the task into that group (returns it). */
  move: (id: string, targetId: string, position: "before" | "after") =>
    api.post<ValidationTask>("Task", "move", { id, targetId, position }),
  /** Important dates ("Critical") on the Gantt: the lines come with `gantt`; `listMarks` = searchable list (modal). */
  /** All marks (shared + every task's, with the task name), by date — one page. */
  listMarks: (q: string, offset: number, limit: number) =>
    api.get<{
      rows: (GanttMark & {
        taskItems: string | null;
        createdBy: string | null;
        createdAt: string | null;
      })[];
      total: number;
    }>("Mark", "index", { q, offset: String(offset), limit: String(limit) }),
  addMark: (date: string, label?: string, taskId?: string) =>
    api.post<{ id: number }>("Mark", "store", { date, label, taskId }),
  updateMark: (id: number, date: string, label?: string) =>
    api.post<{ id: number }>("Mark", "update", { id, date, label }),
  removeMark: (id: number) =>
    api.post<{ deleted: number }>("Mark", "destroy", { id }),
  /** Import preview: how many parsed rows match existing tasks (merge key). */
  importCheck: (
    keys: Pick<ValidationTask, "family" | "lines" | "process" | "items">[],
  ) => api.post<{ matching: number }>("Task", "importCheck", { keys }),
  /** Apply rows parsed + previewed client-side. Merge updates rows with the same Family/Lines/Process/Items. */
  importTasks: (result: ImportResult, mode: ImportMode) =>
    api.post<{ added: number; updated: number }>("Task", "import", {
      mode,
      tasks: result.tasks,
      itemTypes: result.itemTypes,
      approverNames: result.approverNames,
    }),
};
