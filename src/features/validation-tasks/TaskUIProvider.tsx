import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TaskInput, ValidationTask } from "@/types";
import { useAppData } from "@/app/providers/AppDataProvider";
import { useTaskEvents } from "@/services/data/taskEvents";
import { TaskDetailDrawer } from "./components/TaskDetailDrawer";
import { TaskFormDialog, type TaskDialogMode } from "./components/TaskFormDialog";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";

/** Tasks are passed in by the caller (the row it shows) — no extra API call to open a drawer / popup. */
interface TaskUI {
  /** Open the detail drawer; `list` enables previous/next navigation in the caller's order. */
  openTask(task: ValidationTask, list?: ValidationTask[]): void;
  /** Open the task popup in read-only view (Edit button switches to edit in place). */
  openView(task: ValidationTask, list?: ValidationTask[]): void;
  openCreate(prefill?: Partial<TaskInput>): void;
  openEdit(task: ValidationTask): void;
  confirmDelete(tasks: ValidationTask[], onDone?: () => void): void;
}

const Ctx = createContext<TaskUI | null>(null);

/** A new task: the server fills the approver rows and derives Type from Items on save. */
const blank = (): TaskInput => ({
  family: "",
  lines: "",
  process: "",
  items: "",
  type: "Doc",
  approvers: [],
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

interface Nav {
  task: ValidationTask;
  list?: ValidationTask[];
}

export function TaskUIProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { createTask, updateTask, deleteTasks } = useAppData();
  const [drawer, setDrawer] = useState<Nav>();
  const [form, setForm] = useState<Nav & { mode: TaskDialogMode; initial: TaskInput }>();
  const [createForm, setCreateForm] = useState<{ mode: "create"; initial: TaskInput }>();
  const [del, setDel] = useState<{ tasks: ValidationTask[]; onDone?: () => void }>();

  // Keep what is open in sync with mutation results (approvals, edits, deletes) — no re-fetch.
  useTaskEvents((e) => {
    const patch = <T extends Nav>(n: T | undefined): T | undefined => {
      if (!n) return n;
      if (e.type === "remove") return e.ids.includes(n.task.id) ? undefined : { ...n, list: n.list?.filter((x) => !e.ids.includes(x.id)) };
      if (e.type !== "upsert") return n;
      const swap = (x: ValidationTask) => (x.id === e.task.id ? e.task : x);
      return { ...n, task: swap(n.task), list: n.list?.map(swap) };
    };
    setDrawer((d) => patch(d));
    setForm((f) => patch(f));
  });

  const api = useMemo<TaskUI>(
    () => ({
      openTask: (task, list) => setDrawer({ task, list }),
      openView: (task, list) => setForm({ mode: "view", task, list, initial: toInput(task) }),
      openCreate: (prefill) => setCreateForm({ mode: "create", initial: { ...blank(), ...prefill } }),
      openEdit: (task) => setForm({ mode: "edit", task, initial: toInput(task) }),
      confirmDelete: (tasks, onDone) => setDel({ tasks, onDone }),
    }),
    [],
  );

  const navOf = (n?: Nav) => {
    const i = n?.list ? n.list.findIndex((x) => x.id === n.task.id) : -1;
    return { i, total: n?.list?.length ?? 0 };
  };
  const d = navOf(drawer);
  const f = navOf(form);
  const formInitial = useMemo(() => (form ? toInput(form.task) : undefined), [form]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <TaskDetailDrawer
        open={!!drawer}
        task={drawer?.task}
        onClose={() => setDrawer(undefined)}
        onEdit={() => drawer && api.openEdit(drawer.task)}
        onDelete={() => drawer && api.confirmDelete([drawer.task], () => setDrawer(undefined))}
        onPrev={drawer?.list && d.i > 0 ? () => setDrawer({ ...drawer, task: drawer.list![d.i - 1] }) : undefined}
        onNext={drawer?.list && d.i >= 0 && d.i < d.total - 1 ? () => setDrawer({ ...drawer, task: drawer.list![d.i + 1] }) : undefined}
        position={drawer?.list && d.i >= 0 ? `${d.i + 1}/${d.total}` : undefined}
      />
      {form && formInitial && (
        <TaskFormDialog
          open
          mode={form.mode}
          initial={formInitial}
          task={form.task}
          onClose={() => setForm(undefined)}
          onSubmit={(input) => updateTask(form.task.id, input)}
          onDelete={() => api.confirmDelete([form.task], () => setForm(undefined))}
          onPrev={form.mode === "view" && form.list && f.i > 0 ? () => setForm({ ...form, task: form.list![f.i - 1] }) : undefined}
          onNext={form.mode === "view" && form.list && f.i >= 0 && f.i < f.total - 1 ? () => setForm({ ...form, task: form.list![f.i + 1] }) : undefined}
          position={form.mode === "view" && form.list && f.i >= 0 ? `${f.i + 1}/${f.total}` : undefined}
        />
      )}
      {createForm && (
        <TaskFormDialog open mode={createForm.mode} initial={createForm.initial} onClose={() => setCreateForm(undefined)} onSubmit={createTask} />
      )}
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(undefined)}
        title={t("tasks:delete.title", { count: del?.tasks.length ?? 0 })}
        description={
          <div className="space-y-2">
            <p>{t("tasks:delete.body", { count: del?.tasks.length ?? 0 })}</p>
            {del && del.tasks.length <= 5 && (
              <ul className="list-disc pl-5 text-xs">
                {del.tasks.map((x) => (
                  <li key={x.id} className="whitespace-pre">{`${x.family} · ${x.lines} · ${x.process} · ${x.items}`}</li>
                ))}
              </ul>
            )}
          </div>
        }
        confirmLabel={t("actions.delete")}
        destructive
        onConfirm={async () => {
          if (!del) return;
          if (await deleteTasks(del.tasks.map((x) => x.id))) del.onDone?.();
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
