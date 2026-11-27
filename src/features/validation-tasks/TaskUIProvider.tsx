import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TaskInput, ValidationTask } from "@/types";
import { useAppData } from "@/app/providers/AppDataProvider";
import { TaskDetailDrawer } from "./components/TaskDetailDrawer";
import { TaskFormDialog, type TaskDialogMode } from "./components/TaskFormDialog";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";

interface TaskUI {
  /** Open the detail drawer; `list` enables previous/next navigation in the caller's order. */
  openTask(id: string, list?: string[]): void;
  /** Open the task popup in read-only view (Edit button switches to edit in place). */
  openView(id: string, list?: string[]): void;
  openCreate(prefill?: Partial<TaskInput>): void;
  openEdit(id: string): void;
  openDuplicate(id: string): void;
  confirmDelete(ids: string[], onDone?: () => void): void;
}

const Ctx = createContext<TaskUI | null>(null);

const blank = (approvers: string[]): TaskInput => ({
  family: "",
  lines: "",
  process: "",
  items: "",
  type: "Doc",
  approvers: approvers.map((name) => ({ name, status: "PENDING" })),
  status: "NOT_STARTED",
});

const toInput = (t: ValidationTask): TaskInput => ({
  family: t.family,
  lines: t.lines,
  process: t.process,
  items: t.items,
  type: t.type,
  documents: t.documents,
  mustStart: t.mustStart,
  mustCompleted: t.mustCompleted,
  documentOwner: t.documentOwner,
  documentSubmission: t.documentSubmission,
  approvers: t.approvers.map((a) => ({ ...a })),
  status: t.status,
});

export function TaskUIProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { tasks, master, createTask, updateTask, deleteTasks } = useAppData();
  const [drawer, setDrawer] = useState<{ id: string; list?: string[] }>();
  const [form, setForm] = useState<{ mode: TaskDialogMode; id?: string; initial: TaskInput; list?: string[] }>();
  const [del, setDel] = useState<{ ids: string[]; onDone?: () => void }>();

  const byId = useCallback((id?: string) => tasks.find((x) => x.id === id), [tasks]);

  const api = useMemo<TaskUI>(
    () => ({
      openTask: (id, list) => setDrawer({ id, list }),
      openView: (id, list) => {
        const x = byId(id);
        if (x) setForm({ mode: "view", id, initial: toInput(x), list });
      },
      openCreate: (prefill) => setForm({ mode: "create", initial: { ...blank(master.approvers), ...prefill } }),
      openEdit: (id) => {
        const x = byId(id);
        if (x) setForm({ mode: "edit", id, initial: toInput(x) });
      },
      openDuplicate: (id) => {
        const x = byId(id);
        if (x) setForm({ mode: "duplicate", initial: toInput(structuredClone(x)) });
      },
      confirmDelete: (ids, onDone) => setDel({ ids, onDone }),
    }),
    [byId, master.approvers],
  );

  const current = byId(drawer?.id);
  const idx = drawer?.list && drawer.id ? drawer.list.indexOf(drawer.id) : -1;
  const go = (d: number) => drawer?.list && setDrawer({ ...drawer, id: drawer.list[idx + d] });
  const delTasks = del ? del.ids.map(byId).filter(Boolean) : [];

  // view/edit popup follows the live record so approvals and saves show immediately
  const formTask = byId(form?.id);
  const formInitial = useMemo(() => (formTask ? toInput(formTask) : form?.initial), [formTask, form?.initial]);
  const fIdx = form?.list && form.id ? form.list.indexOf(form.id) : -1;
  const goForm = (d: number) => {
    const id = form?.list?.[fIdx + d];
    const x = byId(id);
    if (form && id && x) setForm({ ...form, id, initial: toInput(x) });
  };

  return (
    <Ctx.Provider value={api}>
      {children}
      <TaskDetailDrawer
        open={!!drawer}
        task={current}
        onClose={() => setDrawer(undefined)}
        onEdit={() => current && api.openEdit(current.id)}
        onDuplicate={() => current && api.openDuplicate(current.id)}
        onDelete={() => current && api.confirmDelete([current.id], () => setDrawer(undefined))}
        onPrev={idx > 0 ? () => go(-1) : undefined}
        onNext={drawer?.list && idx >= 0 && idx < drawer.list.length - 1 ? () => go(1) : undefined}
        position={drawer?.list && idx >= 0 ? `${idx + 1}/${drawer.list.length}` : undefined}
      />
      {form && formInitial && (
        <TaskFormDialog
          open
          mode={form.mode}
          initial={formInitial}
          task={form.id ? formTask : undefined}
          onClose={() => setForm(undefined)}
          onSubmit={(input) => ((form.mode === "edit" || form.mode === "view") && form.id ? updateTask(form.id, input) : createTask(input))}
          onDelete={form.id ? () => api.confirmDelete([form.id!], () => setForm(undefined)) : undefined}
          onPrev={form.mode === "view" && fIdx > 0 ? () => goForm(-1) : undefined}
          onNext={form.mode === "view" && form.list && fIdx >= 0 && fIdx < form.list.length - 1 ? () => goForm(1) : undefined}
          position={form.mode === "view" && form.list && fIdx >= 0 ? `${fIdx + 1}/${form.list.length}` : undefined}
        />
      )}
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(undefined)}
        title={t("tasks:delete.title", { count: del?.ids.length ?? 0 })}
        description={
          <div className="space-y-2">
            <p>{t("tasks:delete.body", { count: del?.ids.length ?? 0 })}</p>
            {delTasks.length > 0 && delTasks.length <= 5 && (
              <ul className="list-disc pl-5 text-xs">
                {delTasks.map((x) => (
                  <li key={x!.id} className="whitespace-pre">{`${x!.family} · ${x!.lines} · ${x!.process} · ${x!.items}`}</li>
                ))}
              </ul>
            )}
          </div>
        }
        confirmLabel={t("actions.delete")}
        destructive
        onConfirm={async () => {
          if (!del) return;
          if (await deleteTasks(del.ids)) del.onDone?.();
          setDel(undefined);
        }}
      />
    </Ctx.Provider>
  );
}

export function useTaskUI() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTaskUI outside TaskUIProvider");
  return v;
}
