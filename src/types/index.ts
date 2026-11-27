export type TaskType = "Doc" | "Run";

export const TASK_STATUSES = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "PENDING_APPROVAL",
  "COMPLETED",
  "OVERDUE",
  "REJECTED",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const APPROVAL_STATUSES = ["PENDING", "NEEDS_REVIEW", "APPROVED", "REJECTED"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

/** Task-level roll-up of the individual approver statuses. */
export const APPROVAL_SUMMARIES = ["NONE", "IN_REVIEW", "NEEDS_REVIEW", "APPROVED", "REJECTED"] as const;
export type ApprovalSummary = (typeof APPROVAL_SUMMARIES)[number];

export interface TaskApprover {
  name: string;
  status: ApprovalStatus;
  comment?: string;
  approvedAt?: string;
}

export type DateField = "mustStart" | "mustCompleted" | "documentSubmission";

/** What the Excel cell held before normalization — kept for traceability and faithful export. */
export interface SourceCell {
  text?: string; // non-date text such as "done"
  formula?: string; // e.g. "=H10+3"
  unresolved?: boolean; // formula had no cached value and could not be evaluated
}

export interface SourceMeta {
  sheet: string;
  row: number;
  status: string; // raw Status cell, e.g. "Completed", "", "　"
  statusMapped: TaskStatus; // what the raw status mapped to at import time
  approvers: Record<string, string>; // raw approver cells, e.g. { Jasime: "v", Toby: "?" }
  cells: Partial<Record<DateField | "type", SourceCell>>;
}

export type HistoryEventType =
  | "IMPORTED"
  | "CREATED"
  | "UPDATED"
  | "STATUS_CHANGED"
  | "DATES_CHANGED"
  | "DOCUMENT_SUBMITTED"
  | "APPROVED"
  | "REJECTED"
  | "COMMENTED"
  | "APPROVAL_RESET"
  | "APPROVAL_COMPLETED";

export interface HistoryEvent {
  id: string;
  at: string; // ISO timestamp
  type: HistoryEventType;
  approver?: string;
  comment?: string;
  from?: string;
  to?: string;
  actor?: string; // user id
  actorName?: string;
}

export interface ValidationTask {
  id: string;
  family: string;
  lines: string;
  process: string;
  items: string;
  type: TaskType;
  documents?: string;
  mustStart?: string; // yyyy-MM-dd (planned)
  mustCompleted?: string; // yyyy-MM-dd (planned)
  documentOwner?: string;
  documentSubmission?: string; // yyyy-MM-dd (actual)
  approvers: TaskApprover[];
  status: TaskStatus; // stored execution status (never auto-overwritten)
  displayStatus?: TaskStatus; // server-derived: stored status + OVERDUE / IN_PROGRESS from the plan
  approvalSummary?: ApprovalSummary; // server-derived roll-up of the approver rows
  approvalProgress?: { total: number; approved: number; rejected: number; needsReview: number }; // server-counted
  history: HistoryEvent[];
  source?: SourceMeta;
  createdAt: string;
  updatedAt: string;
}

export type TaskInput = Omit<ValidationTask, "id" | "history" | "source" | "createdAt" | "updatedAt">;

export interface ItemType {
  name: string;
  type: TaskType;
}

export interface MasterData {
  families: string[];
  lines: string[];
  processes: string[];
  items: ItemType[];
  owners: string[];
  approvers: string[];
}

export type MasterListKey = "families" | "lines" | "processes" | "owners" | "approvers";
export type MasterKey = MasterListKey | "items";

export interface TaskFilters {
  search: string;
  family: string[];
  lines: string[];
  process: string[];
  items: string[];
  type: string[];
  owner: string[];
  status: TaskStatus[];
  approval: ApprovalSummary[];
  dateFrom: string; // planned window overlap (dashboard / gantt)
  dateTo: string;
  dates: Partial<Record<DateField, { from: string; to: string }>>; // per-column ranges (table header filters)
}

export interface ImportIssue {
  row: number;
  field?: string;
  level: "error" | "warning";
  code: string;
  value?: string;
}

export interface ImportResult {
  sheet: string;
  tasks: ValidationTask[];
  invalidRows: number[];
  issues: ImportIssue[];
  itemTypes: ItemType[];
  approverNames: string[];
}

export type ImportMode = "replace" | "merge";

export type Language = "en" | "vi" | "zh-CN";

export const ROLES = ["VIEWER", "WORKER", "APPROVER", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export interface User {
  id: string;
  name: string;
  email: string | null;
  roles: Role[];
  active: boolean;
  hasPassword: boolean;
  lastLoginAt: string | null;
  approvals?: number; // tasks where this user is an approver (User@index only)
  ownedTasks?: number; // tasks where this user is the Document Owner (User@index only)
}

export interface UserInput {
  name: string;
  email: string;
  password?: string; // empty on edit = keep current
  roles: Role[];
  active: boolean;
}

export interface AuthSession {
  token: string;
  expiresAt: string;
  user: User;
}

/** One choice of a dropdown, served by Task@options (value + how many tasks use it). */
export interface SelectOption {
  value: string;
  count: number;
  type?: TaskType; // items only: the Type the server derives from it
}
export type OptionField = "family" | "lines" | "process" | "items" | "owner" | "status" | "approval" | "type";
