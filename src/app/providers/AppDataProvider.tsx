import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import i18n from "@/i18n";
import type { ImportMode, ImportResult, MasterKey, TaskInput, TaskType, ValidationTask } from "@/types";
import { taskService } from "@/services/data/taskService";
import { masterDataService } from "@/services/data/masterDataService";
import { appService } from "@/services/data/authService";
import { ApiError } from "@/services/data/apiClient";
import { emitTaskEvent } from "@/services/data/taskEvents";
import { useAuth } from "./AuthProvider";

type ApprovalAction = "APPROVE" | "RESET";

/**
 * No business data is held app-wide: dropdown choices come from Task@options when a dropdown opens, approver
 * columns come with the table page, tasks are loaded per screen. Every screen
 * loads exactly the slice it shows (table page, Gantt chunk, dashboard aggregates) with one API call, and
 * mutations broadcast their result (taskEvents) so screens patch themselves instead of re-querying.
 */
interface AppData {
  /** Bumps after any master-data change — Master Data lists re-query. */
  masterVersion: number;
  loading: boolean;
  error?: string;
  reload(): Promise<void>;
  // Every action resolves to the result (or true) on success; on failure it shows a toast and resolves to false.
  createTask(input: TaskInput): Promise<boolean>;
  updateTask(id: string, input: TaskInput): Promise<boolean>;
  deleteTasks(ids: string[]): Promise<boolean>;
  updateDates(id: string, start: string, end: string): Promise<ValidationTask | false>;
  submitTask(id: string, documents?: string, approvers?: string[]): Promise<boolean>;
  approval(id: string, approver: string, action: ApprovalAction): Promise<boolean>;
  importTasks(result: ImportResult, mode: ImportMode): Promise<boolean>;
  addMaster(key: MasterKey, value: string, type?: TaskType): Promise<boolean>;
  renameMaster(key: MasterKey, from: string, to: string): Promise<boolean>;
  /** `cascade` also deletes the tasks using the value. */
  deleteMaster(key: MasterKey, value: string, cascade?: boolean): Promise<boolean>;
  setItemType(name: string, type: TaskType): Promise<boolean>;
}

const Ctx = createContext<AppData | null>(null);
const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o);

/** Known server error codes get a translated toast; anything else shows the server message. */
export function notifyError(e: unknown, description?: string, id?: string) {
  const key = `toast.api_${e instanceof ApiError ? e.code : ""}`;
  // same `id` → one toast replaced in place (polling that keeps failing doesn't stack toasts)
  toast.error(i18n.exists(key) ? t(key) : e instanceof Error ? e.message : String(e), { description, id });
}

/** Run an API action; toast + false on failure so callers (dialogs) can stay open. */
async function attempt(fn: () => Promise<void>, success?: string): Promise<boolean> {
  try {
    await fn();
  } catch (e) {
    notifyError(e);
    return false;
  }
  if (success) toast.success(success);
  return true;
}

export function AppDataProvider({ children }: { children: ReactNode }) {
  const { applyUser } = useAuth();
  const [masterVersion, setMasterVersion] = useState(0);
  const masterChanged = () => setMasterVersion((v) => v + 1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  /** One call: the current user (roles may have changed). */
  const reload = useCallback(async () => {
    const { user } = await appService.bootstrap();
    if (user) applyUser(user);
  }, [applyUser]);

  useEffect(() => {
    reload()
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  }, [reload]);

  const upsert = (task: ValidationTask) => emitTaskEvent({ type: "upsert", task });

  const value = useMemo<AppData>(
    () => ({
      masterVersion,
      loading,
      error,
      reload,
      createTask: (input) =>
        attempt(async () => {
          const created = await taskService.create(input);
          emitTaskEvent({ type: "reload", created }); // position depends on the view's sort / filters
        }, t("toast.created")),
      updateTask: (id, input) => attempt(async () => upsert(await taskService.update(id, input)), t("toast.updated")),
      deleteTasks: (ids) =>
        attempt(async () => {
          await taskService.remove(ids);
          emitTaskEvent({ type: "remove", ids });
        }, t("toast.deleted", { count: ids.length })),
      async updateDates(id, start, end) {
        try {
          const task = await taskService.updateDates(id, start, end);
          upsert(task);
          return task;
        } catch (e) {
          notifyError(e, t("toast.reverted"));
          return false;
        }
      },
      submitTask: (id, documents, approvers) => attempt(async () => upsert(await taskService.submit(id, documents, approvers)), t("toast.submitted")),
      approval: (id, approver, action) =>
        attempt(async () => upsert(await taskService.approval(id, approver, action)), t(`toast.approval_${action}`, { name: approver })),
      importTasks: (result, mode) =>
        attempt(async () => {
          const { added, updated } = await taskService.importTasks(result, mode);
          masterChanged(); // import can add master values
          emitTaskEvent({ type: "reload" });
          toast.success(t("toast.imported", { added, updated }));
        }),
      addMaster: (key, value, type) =>
        attempt(async () => {
          await masterDataService.add(key, value, type);
          masterChanged();
        }, t("toast.masterSaved")),
      renameMaster: (key, from, to) =>
        attempt(async () => {
          await masterDataService.rename(key, from, to);
          masterChanged();
          emitTaskEvent({ type: "reload" }); // server cascaded the rename to tasks
        }, t("toast.masterSaved")),
      deleteMaster: (key, value, cascade) =>
        attempt(async () => {
          await masterDataService.remove(key, value, cascade);
          masterChanged();
          if (cascade) emitTaskEvent({ type: "reload" });
        }, t("toast.masterDeleted")),
      setItemType: (name, type) =>
        attempt(async () => {
          await masterDataService.setItemType(name, type);
          masterChanged();
          emitTaskEvent({ type: "reload" }); // referencing tasks changed type
        }, t("toast.masterSaved")),
    }),
    [masterVersion, loading, error, reload],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppData() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAppData outside AppDataProvider");
  return v;
}
