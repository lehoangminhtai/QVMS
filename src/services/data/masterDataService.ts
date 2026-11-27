import type { MasterData, MasterKey, TaskType, ValidationTask } from "@/types";
import { api } from "./apiClient";
import { norm } from "@/lib/taskLogic";

/** Task field each master list feeds. */
const TASK_FIELD = { families: "family", lines: "lines", processes: "process", owners: "documentOwner" } as const;

/** Master data — backed by the QVMS API (`?c=Master`). Every write returns the full, updated MasterData. */
export const masterDataService = {
  get: () => api.get<MasterData>("Master", "index"),
  add: (kind: MasterKey, value: string, type?: TaskType) => api.post<MasterData>("Master", "store", { kind, value, type }),
  /** Server cascades the rename to referencing tasks. */
  rename: (kind: MasterKey, from: string, to: string) => api.post<MasterData>("Master", "rename", { kind, from, to }),
  /**
   * Server refuses (409 in_use) while tasks reference the value, unless `cascade`:
   * then those tasks are deleted too (approvers: removed from the tasks instead).
   */
  remove: (kind: MasterKey, value: string, cascade = false) => api.post<MasterData>("Master", "destroy", { kind, value, cascade }),
  /** Type is derived from Items: the server updates referencing tasks too. */
  setItemType: (name: string, type: TaskType) => api.post<MasterData>("Master", "setItemType", { name, type }),

  /** How many tasks use a value (client-side, for the Settings table). */
  usage(tasks: ValidationTask[], key: MasterKey, value: string): number {
    if (key === "items") return tasks.filter((t) => norm(t.items) === norm(value)).length;
    if (key === "approvers") return tasks.filter((t) => t.approvers.some((a) => a.name === value)).length;
    const f = TASK_FIELD[key];
    return tasks.filter((t) => t[f] === value).length;
  },
};
