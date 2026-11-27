import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import i18n from "@/i18n";
import type { ImportMode, ImportResult, MasterData, MasterKey, TaskInput, TaskType, ValidationTask } from "@/types";
import { taskService } from "@/services/data/taskService";
import { masterDataService } from "@/services/data/masterDataService";
import { ApiError } from "@/services/data/apiClient";

type ApprovalAction = "APPROVE" | "REJECT" | "COMMENT" | "RESET";

interface AppData {
  tasks: ValidationTask[];
  master: MasterData;
  loading: boolean;
  error?: string;
  reload(): Promise<void>;
  // Every action resolves to true on success; on failure it shows a toast and resolves to false.
  createTask(input: TaskInput): Promise<boolean>;
  updateTask(id: string, input: TaskInput): Promise<boolean>;
  deleteTasks(ids: string[]): Promise<boolean>;
  updateDates(id: string, start: string, end: string, silent?: boolean): Promise<boolean>;
  approval(id: string, approver: string, action: ApprovalAction, comment?: string): Promise<boolean>;
  /** Persist a new row order; applied optimistically, rolled back on failure. */
  reorderTasks(ids: string[]): Promise<boolean>;
  importTasks(result: ImportResult, mode: ImportMode): Promise<boolean>;
  addMaster(key: MasterKey, value: string, type?: TaskType): Promise<boolean>;
  renameMaster(key: MasterKey, from: string, to: string): Promise<boolean>;
  /** `cascade` also deletes the tasks using the value (approvers: removes them from tasks). */
  deleteMaster(key: MasterKey, value: string, cascade?: boolean): Promise<boolean>;
  setItemType(name: string, type: TaskType): Promise<boolean>;
}

const Ctx = createContext<AppData | null>(null);
const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o);
const EMPTY_MASTER: MasterData = { families: [], lines: [], processes: [], items: [], owners: [], approvers: [] };

/** Known server error codes get a translated toast; anything else shows the server message. */
function notify(e: unknown) {
  const key = `toast.api_${e instanceof ApiError ? e.code : ""}`;
  toast.error(i18n.exists(key) ? t(key) : e instanceof Error ? e.message : String(e));
}

/** Run an API action; toast + false on failure so callers (dialogs) can stay open. */
async function attempt(fn: () => Promise<void>, success?: string): Promise<boolean> {
  try {
    await fn();
  } catch (e) {
    notify(e);
    return false;
  }
  if (success) toast.success(success);
  return true;
}

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<ValidationTask[]>([]);
  const [master, setMaster] = useState<MasterData>(EMPTY_MASTER);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    const [ts, m] = await Promise.all([taskService.list(), masterDataService.get()]);
    setTasks(ts);
    setMaster(m);
  }, []);

  useEffect(() => {
    reload()
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  }, [reload]);

  const replace = (task: ValidationTask) => setTasks((prev) => prev.map((x) => (x.id === task.id ? task : x)));

  const value = useMemo<AppData>(
    () => ({
      tasks,
      master,
      loading,
      error,
      reload,
      createTask: (input) =>
        attempt(async () => {
          const task = await taskService.create(input);
          setTasks((prev) => [...prev, task]);
        }, t("toast.created")),
      updateTask: (id, input) => attempt(async () => replace(await taskService.update(id, input)), t("toast.updated")),
      deleteTasks: (ids) =>
        attempt(async () => {
          await taskService.remove(ids);
          setTasks((prev) => prev.filter((x) => !ids.includes(x.id)));
        }, t("toast.deleted", { count: ids.length })),
      updateDates: (id, start, end, silent) =>
        attempt(async () => replace(await taskService.updateDates(id, start, end)), silent ? undefined : t("toast.datesUpdated")),
      approval: (id, approver, action, comment) =>
        attempt(async () => replace(await taskService.approval(id, approver, action, comment)), t(`toast.approval_${action}`, { name: approver })),
      async reorderTasks(ids) {
        const prev = tasks;
        const byId = new Map(prev.map((x) => [x.id, x]));
        setTasks(ids.map((id) => byId.get(id)).filter((x): x is ValidationTask => !!x));
        const ok = await attempt(() => taskService.reorder(ids));
        if (!ok) setTasks(prev);
        return ok;
      },
      importTasks: (result, mode) =>
        attempt(async () => {
          const { added, updated } = await taskService.importTasks(result, mode);
          await reload();
          toast.success(t("toast.imported", { added, updated }));
        }),
      addMaster: (key, value, type) =>
        attempt(async () => setMaster(await masterDataService.add(key, value, type)), t("toast.masterSaved")),
      renameMaster: (key, from, to) =>
        attempt(async () => {
          setMaster(await masterDataService.rename(key, from, to));
          setTasks(await taskService.list()); // server cascaded the rename
        }, t("toast.masterSaved")),
      deleteMaster: (key, value, cascade) =>
        attempt(async () => {
          setMaster(await masterDataService.remove(key, value, cascade));
          if (cascade) setTasks(await taskService.list());
        }, t("toast.masterDeleted")),
      setItemType: (name, type) =>
        attempt(async () => {
          setMaster(await masterDataService.setItemType(name, type));
          setTasks(await taskService.list()); // referencing tasks changed type
        }, t("toast.masterSaved")),
    }),
    [tasks, master, loading, error, reload],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppData() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAppData outside AppDataProvider");
  return v;
}
