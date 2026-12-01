import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Flag, Loader2, Pencil, Search, Trash2, X } from "lucide-react";
import type { GanttMark } from "@/services/data/taskService";
import type { ValidationTask } from "@/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fmtDate, fmtDateTime, isIsoDate, todayIso } from "@/lib/dates";
import { taskService } from "@/services/data/taskService";
import { useDebounced } from "@/hooks/useServerQuery";
import { notifyError } from "@/app/providers/AppDataProvider";
import { TypeBadge } from "@/components/common/TaskBadges";
import { TaskStatusBadge } from "@/components/common/StatusBadge";

interface Props {
  open: boolean;
  onClose(): void;
  onSubmit(date: string, label: string): Promise<boolean>;
  /** every marked date, listed under the form: click → jump to its line; pencil → edit; trash → remove (caller confirms) */
  marks: GanttMark[];
  onFocus(mark: GanttMark): void;
  onEdit(mark: GanttMark, date: string, label: string): Promise<boolean>;
  onRemove(mark: GanttMark): void;
  /** set (row menu → Critical): marks of this task only — the line is drawn on its row */
  task?: ValidationTask;
}

/** "Critical" modal: add a date (required) + optional label → a red line on the Gantt; below, all marked dates. */
export function MarkDateDialog({
  open,
  onClose,
  onSubmit,
  marks,
  onFocus,
  onEdit,
  onRemove,
  task,
}: Props) {
  const { t, i18n } = useTranslation();
  const [date, setDate] = useState(todayIso());
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const barS = task?.mustStart ?? task?.mustCompleted;
  const barE = task?.mustCompleted ?? task?.mustStart;
  useEffect(() => {
    if (open) {
      // a task: today if it falls on its bar, else the nearest end of the bar
      const d = todayIso();
      setDate(barS && barE ? (d < barS ? barS : d > barE ? barE : d) : d);
      setLabel("");
    }
  }, [open, barS, barE]);

  // one mark per date, per scope (shared / this task) — the server refuses too: 409 mark_duplicate
  const taken = marks.some(
    (m) => m.taskId === (task?.id ?? null) && m.date === date,
  );
  const valid = isIsoDate(date) && !taken;
  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    const ok = await onSubmit(date, label.trim());
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        className="gap-0 overflow-hidden p-0 sm:max-w-lg"
        {...(task && { "aria-describedby": undefined })}
        // Esc while editing a list row cancels that row (MarkEditRow), not the whole modal
        onEscapeKeyDown={(e) => {
          if (
            (document.activeElement as HTMLElement | null)?.closest(
              "[data-mark-edit]",
            )
          )
            e.preventDefault();
        }}
      >
        <div className="flex items-start gap-3 border-b bg-muted/40 px-6 py-4 pr-12">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-600 text-white shadow-sm">
            <Flag className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <DialogTitle className="text-lg font-semibold text-navy">
              {t("gantt:mark.title")}
            </DialogTitle>
            {!task && (
              <DialogDescription className="text-xs">
                {t("gantt:mark.intro")}
              </DialogDescription>
            )}
          </div>
        </div>
        {/* the row being marked */}
        {task && (
          <div className="border-b px-6 py-3">
            <p className="truncate text-[11px] text-muted-foreground">
              {task.family} › {task.lines} › {task.process}
            </p>
            <div className="mt-1 flex items-center gap-2">
              <span className="min-w-0 truncate text-sm font-semibold text-navy">
                {task.items}
              </span>
              <TypeBadge type={task.type} className="shrink-0" />
              <TaskStatusBadge task={task} className="ml-auto shrink-0" />
            </div>
            <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
              {(
                [
                  ["documentOwner", task.documentOwner ?? "—"],
                  ["mustStart", barS ? fmtDate(barS, i18n.language) : "—"],
                  ["mustCompleted", barE ? fmtDate(barE, i18n.language) : "—"],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="truncate text-muted-foreground">
                    {t(`fields.${k}`)}
                  </dt>
                  <dd className="truncate font-medium tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {/* 1 · add a date — its own Send button, so it can't be mistaken for "submitting the list" */}
        <form
          className="space-y-3 px-6 py-5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <p className="text-xs font-semibold text-muted-foreground">
            {t("gantt:mark.addSection")}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
            <div className="space-y-1.5">
              <Label htmlFor="mark-date" className="text-xs">
                {t("gantt:mark.date")}
                <span className="text-destructive">*</span>
              </Label>
              <Input
                id="mark-date"
                type="date"
                required
                autoFocus
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-invalid={taken || undefined}
                className="h-10 text-base font-semibold"
              />
              {taken && (
                <p className="text-xs font-medium text-destructive">
                  {t("gantt:mark.duplicate")}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mark-label" className="text-xs">
                {t("gantt:mark.label")}
              </Label>
              <Input
                id="mark-label"
                value={label}
                maxLength={100}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t("gantt:mark.labelPlaceholder")}
                className="h-10"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={!valid || busy}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {busy ? <Loader2 className="animate-spin" /> : <Flag />}{" "}
              {t("gantt:mark.submit")}
            </Button>
          </div>
        </form>

        {/* 2 · the dates already marked — a separate panel: browse, jump to one, remove */}
        <div className="border-t-4 border-muted bg-muted/30 px-6 py-4">
          <MarkList
            marks={marks}
            onFocus={onFocus}
            onEdit={onEdit}
            onRemove={onRemove}
          />
        </div>

        <DialogFooter className="border-t bg-card px-6 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={busy}
          >
            {t("actions.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const PAGE = 30;
type MarkRow = Awaited<
  ReturnType<typeof taskService.listMarks>
>["rows"][number];

/**
 * All marked dates (shared + every task's), searched on the server (label, task, date), loaded page by page
 * as the list scrolls. Mounted only while the modal is open; `marks` (the chart's copy) changing after an
 * add / edit / remove re-reads the pages loaded so far.
 */
function MarkList({
  marks,
  onFocus,
  onEdit,
  onRemove,
}: Pick<Props, "marks" | "onFocus" | "onEdit" | "onRemove">) {
  const { t, i18n } = useTranslation();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<number>(); // id of the row being edited
  const search = useDebounced(q.trim());
  const [list, setList] = useState<{ rows: MarkRow[]; total: number }>({
    rows: [],
    total: 0,
  });
  const [loading, setLoading] = useState(true);
  const req = useRef(0);
  const load = useCallback(
    async (offset: number, limit = PAGE) => {
      const id = ++req.current; // a newer request (search typed, list re-read) makes this one stale
      setLoading(true);
      try {
        const r = await taskService.listMarks(search, offset, limit);
        if (id === req.current)
          setList((l) => ({
            rows: offset ? [...l.rows, ...r.rows] : r.rows,
            total: r.total,
          }));
      } catch (e) {
        if (id === req.current) notifyError(e);
      } finally {
        if (id === req.current) setLoading(false);
      }
    },
    [search],
  );
  // new search → first page; same search, `marks` changed → re-read everything loaded so far
  const loaded = useRef(0);
  loaded.current = list.rows.length;
  const lastSearch = useRef<string>(undefined);
  useEffect(() => {
    const same = lastSearch.current === search;
    lastSearch.current = search;
    load(0, same ? Math.max(PAGE, loaded.current) : PAGE);
  }, [search, marks, load]);
  const { rows, total } = list;
  const onScroll = (e: React.UIEvent<HTMLUListElement>) => {
    const el = e.currentTarget;
    if (
      !loading &&
      rows.length < total &&
      el.scrollHeight - el.scrollTop - el.clientHeight < 80
    )
      load(rows.length);
  };
  const today = todayIso();
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground">
          {t("gantt:mark.list", { count: total })}
        </p>
        {loading && (
          <Loader2
            className="size-3.5 animate-spin text-muted-foreground"
            aria-hidden
          />
        )}
      </div>
      <div className="relative mb-2">
        <Search
          className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("gantt:mark.search")}
          aria-label={t("actions.search")}
          className="h-8 pl-8 text-sm"
        />
      </div>
      {/* fixed height: the modal doesn't jump while searching; long lists scroll */}
      <ul
        onScroll={onScroll}
        className="h-56 space-y-1.5 overflow-y-auto rounded-lg border bg-card p-1.5"
      >
        {rows.map((m) =>
          editing === m.id ? (
            <MarkEditRow
              key={m.id}
              mark={m}
              marks={marks}
              onCancel={() => setEditing(undefined)}
              onSave={async (date, label) => {
                const ok = await onEdit(m, date, label);
                if (ok) setEditing(undefined);
              }}
            />
          ) : (
            <li key={m.id} className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onFocus(m)}
                title={t("gantt:mark.focus")}
                className="min-w-0 flex-1 cursor-pointer rounded-md border border-red-200 bg-card px-2.5 py-1.5 text-left text-sm shadow-xs transition-colors hover:border-red-400 hover:bg-red-50"
              >
                <span className="flex items-center gap-2">
                  <span
                    className="size-2 shrink-0 rounded-full bg-red-500"
                    aria-hidden
                  />
                  <span className="shrink-0 font-semibold tabular-nums text-red-700">
                    {fmtDate(m.date, i18n.language)}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                    {m.label}
                  </span>
                  {m.taskItems && (
                    // a task's own mark: which row it sits on
                    <span
                      className="max-w-32 shrink-0 truncate rounded bg-red-50 px-1.5 text-[10px] font-medium text-red-700"
                      title={m.taskItems}
                    >
                      {m.taskItems}
                    </span>
                  )}
                  {m.date < today && (
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 text-[10px] font-medium text-slate-500">
                      {t("gantt:mark.past")}
                    </span>
                  )}
                </span>
                {/* who marked it, when */}
                <span className="mt-0.5 block truncate pl-4 text-[11px] text-muted-foreground">
                  {t("gantt:mark.created", {
                    who: m.createdBy ?? "—",
                    at: m.createdAt
                      ? fmtDateTime(m.createdAt, i18n.language)
                      : "—",
                  })}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setEditing(m.id)}
                aria-label={t("actions.edit")}
                title={t("actions.edit")}
                className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-card text-primary shadow-xs hover:border-primary/40 hover:bg-primary/10"
              >
                <Pencil className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => onRemove(m)}
                aria-label={t("actions.delete")}
                title={t("actions.delete")}
                className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-card text-destructive shadow-xs hover:border-destructive/40 hover:bg-destructive/10"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ),
        )}
        {loading && rows.length > 0 && rows.length < total && (
          <li className="flex justify-center py-1">
            <Loader2
              className="size-3.5 animate-spin text-muted-foreground"
              aria-hidden
            />
          </li>
        )}
        {!loading && !rows.length && (
          <li className="flex h-full items-center justify-center text-xs text-muted-foreground">
            {t(search ? "gantt:mark.noMatch" : "gantt:mark.none")}
          </li>
        )}
      </ul>
    </div>
  );
}

/** One list row in edit mode: date + label, ✓ saves (Enter), ✕ cancels (Esc); same one-mark-per-date rule. */
function MarkEditRow({
  mark,
  marks,
  onSave,
  onCancel,
}: {
  mark: GanttMark;
  marks: GanttMark[];
  onSave(date: string, label: string): Promise<void>;
  onCancel(): void;
}) {
  const { t } = useTranslation();
  const [date, setDate] = useState(mark.date);
  const [label, setLabel] = useState(mark.label ?? "");
  const [busy, setBusy] = useState(false);
  const taken = marks.some(
    (m) => m.id !== mark.id && m.taskId === mark.taskId && m.date === date,
  );
  const valid = isIsoDate(date) && !taken;
  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    await onSave(date, label.trim());
    setBusy(false);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save();
    } else if (e.key === "Escape") onCancel(); // the modal ignores this Esc (onEscapeKeyDown)
  };
  return (
    <li
      data-mark-edit
      className="rounded-md border border-primary/50 bg-primary/5 p-1.5"
    >
      <div className="flex items-center gap-1.5">
        <Input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          onKeyDown={keys}
          aria-invalid={taken || undefined}
          className="h-8 w-40 shrink-0 text-sm font-semibold"
        />
        <Input
          autoFocus
          value={label}
          maxLength={100}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={keys}
          placeholder={t("gantt:mark.labelPlaceholder")}
          className="h-8 min-w-0 flex-1 text-sm"
        />
        <Button
          type="button"
          size="icon-sm"
          className="size-8 shrink-0"
          disabled={!valid || busy}
          onClick={save}
          aria-label={t("actions.save")}
          title={t("actions.save")}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Check />}
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          className="size-8 shrink-0"
          disabled={busy}
          onClick={onCancel}
          aria-label={t("actions.cancel")}
          title={t("actions.cancel")}
        >
          <X />
        </Button>
      </div>
      {taken && (
        <p className="mt-1 px-0.5 text-xs font-medium text-destructive">
          {t("gantt:mark.duplicate")}
        </p>
      )}
    </li>
  );
}
