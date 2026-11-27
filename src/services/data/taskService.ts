import type { ImportMode, ImportResult, TaskInput, ValidationTask } from "@/types";
import { api } from "./apiClient";

type ApprovalAction = "APPROVE" | "REJECT" | "COMMENT" | "RESET";

/** Validation tasks — backed by the QVMS API (`?c=Task`). */
export const taskService = {
  list: () => api.get<ValidationTask[]>("Task", "index"),
  create: (input: TaskInput) => api.post<ValidationTask>("Task", "store", input),
  update: (id: string, input: TaskInput) => api.post<ValidationTask>("Task", "update", { id, ...input }),
  updateDates: (id: string, mustStart: string, mustCompleted: string) =>
    api.post<ValidationTask>("Task", "updateDates", { id, mustStart, mustCompleted }),
  remove: (ids: string[]) => api.post<{ deleted: number }>("Task", "destroy", { ids }),
  /** Simulated approval action (no auth yet). Never changes the task's execution status. */
  approval: (id: string, approver: string, action: ApprovalAction, comment?: string) =>
    api.post<ValidationTask>("Task", "approval", { id, approver, action, comment }),
  /** Persist row order (Gantt move up/down). */
  reorder: (ids: string[]) => api.post<void>("Task", "reorder", { ids }),
  /** Apply rows parsed + previewed client-side. Merge updates rows with the same Family/Lines/Process/Items. */
  importTasks: (result: ImportResult, mode: ImportMode) =>
    api.post<{ added: number; updated: number }>("Task", "import", {
      mode,
      tasks: result.tasks,
      itemTypes: result.itemTypes,
      approverNames: result.approverNames,
    }),
};
