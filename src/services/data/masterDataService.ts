import type { MasterData, MasterKey, TaskType } from "@/types";
import { api } from "./apiClient";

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

  /** Number of values per list (Master Data sidebar). */
  counts: () => api.get<Record<"families" | "lines" | "processes" | "items", number>>("Master", "counts"),
  /** One list with usage counts; `q` is searched on the server. */
  list: (kind: MasterKey, q = "") => api.get<{ value: string; type?: TaskType; usage: number }[]>("Master", "list", { kind, q }),
};
