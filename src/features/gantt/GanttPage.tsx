import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  CalendarCheck,
  List,
  ListTree,
  Loader2,
  Plus,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { TASK_STATUSES, type TaskFilters, type ValidationTask } from "@/types";
import { useAppData, notifyError } from "@/app/providers/AppDataProvider";
import { useAuth } from "@/app/providers/AuthProvider";
import { useTaskUI } from "@/features/validation-tasks/TaskUIProvider";
import { FilterBar } from "@/components/common/FilterBar";
import { Button } from "@/components/ui/button";
import { STATUS_META } from "@/lib/statusMeta";
import { emptyFilters } from "@/lib/taskLogic";
import {
  taskService,
  type GanttItem,
  type GanttMark,
} from "@/services/data/taskService";
import { useTaskEvents } from "@/services/data/taskEvents";
import { useDebounced } from "@/hooks/useServerQuery";
import { fmtDate, todayIso } from "@/lib/dates";
import { storageService } from "@/services/data/storageService";
import { cn } from "@/lib/utils";
import {
  GanttChart,
  TREE_W_DEFAULT,
  type GanttHandle,
} from "./components/GanttChart";
import { GanttFilterMenu } from "./components/GanttFilterMenu";
import { RefreshButton } from "@/components/common/RefreshButton";
import { useWeekStart } from "@/lib/weekStart";
import { LoadingOverlay } from "@/components/common/LoadingOverlay";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { MarkDateDialog } from "./components/MarkDateDialog";
import {
  BASE_DAY_WIDTH,
  alignRange,
  ZOOM_MAX,
  ZOOM_MIN,
  type GanttRow,
  type Range,
  type RowRef,
  type ViewMode,
} from "./utils/timeline";

/** Tasks per request — the next chunk loads when the user scrolls close to the end (one call per chunk). */
const CHUNK = 100;

interface GanttData {
  items: GanttItem[]; // display rows built by the server (group headers + tasks), chunks appended
  loaded: number; // tasks loaded so far
  total: number;
  range?: Range; // timeline span (server)
  approverColumns: string[];
  marks: GanttMark[]; // important dates (red lines)
  loading: false | "reset" | "more"; // reset = first chunk (filters changed / reload), more = next chunk
}

export function GanttPage() {
  const { t, i18n } = useTranslation();
  const { updateDates } = useAppData();
  const ui = useTaskUI();
  const { can } = useAuth();
  const chart = useRef<GanttHandle>(null);
  const [filters, setFilters] = useState<TaskFilters>(emptyFilters);
  const [mode, setMode] = useState<ViewMode>(
    () => storageService.get<ViewMode>("gantt.mode") ?? "week",
  );
  const [layout, setLayout] = useState<"tree" | "list">(
    () => storageService.get<"tree" | "list">("gantt.layout") ?? "tree",
  );
  const flat = layout === "list";
  const [zoom, setZoom] = useState(1);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [showInfo, setShowInfo] = useState(
    () => storageService.get<boolean>("gantt.showInfo") ?? true,
  );
  const [treeWidth, setTreeWidth] = useState(
    () => storageService.get<number>("gantt.treeWidth") ?? TREE_W_DEFAULT,
  );
  const resizeTree = (w: number) => {
    setTreeWidth(w);
    storageService.set("gantt.treeWidth", w);
  };
  const today = todayIso();

  // ---- data: chunks of the filtered list, loaded on demand ----
  const search = useDebounced(filters.search);
  const query = useMemo(() => ({ ...filters, search }), [filters, search]);
  const queryKey = JSON.stringify([query, layout]);
  const [data, setData] = useState<GanttData>({
    items: [],
    loaded: 0,
    total: 0,
    approverColumns: [],
    marks: [],
    loading: "reset",
  });
  const reqId = useRef(0);

  const load = useCallback(
    async (offset: number) => {
      const id = ++reqId.current; // a newer request (e.g. filters changed) makes this one stale
      setData((d) => ({ ...d, loading: offset === 0 ? "reset" : "more" }));
      try {
        const c = await taskService.gantt(query, offset, CHUNK, flat);
        if (id !== reqId.current) return;
        setData((d) => ({
          items: offset === 0 ? c.items : [...d.items, ...c.items],
          loaded: offset + c.loaded,
          total: c.total,
          range: c.range,
          approverColumns: c.approverColumns ?? [], // older API without the field → no approver columns, not a crash
          marks: c.marks ?? [],
          loading: false,
        }));
      } catch (e) {
        if (id !== reqId.current) return;
        setData((d) => ({ ...d, loading: false }));
        notifyError(e);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queryKey captures `query` and `layout`
    [queryKey],
  );
  useEffect(() => {
    load(0);
  }, [load]);
  const hasMore = data.loaded < data.total;
  const loadMore = useCallback(() => {
    if (!data.loading && hasMore) load(data.loaded);
  }, [data.loading, data.loaded, hasMore, load]);

  const setItems = (fn: (items: GanttItem[]) => GanttItem[]) =>
    setData((d) => ({ ...d, items: fn(d.items) }));
  const swapRow = (task: ValidationTask) =>
    setItems((its) =>
      its.map((x) =>
        x.kind === "task" && x.task.id === task.id ? { ...x, task } : x,
      ),
    );

  // Edits / approvals patch the loaded rows (no request); deletes and broad changes re-read the first chunk once.
  useTaskEvents((e) => {
    if (e.type === "upsert") swapRow(e.task);
    else {
      if (e.type === "reload" && e.created) {
        // just created → after the reload, scroll to it: open its groups, load chunks until it shows up
        const c = e.created;
        setCollapsed((prev) => {
          const next = new Set(prev);
          let key = "";
          for (const part of [c.family, c.lines, c.process])
            next.delete((key += "" + part));
          return next;
        });
        setFocusId(c.id);
      }
      load(0);
    }
  });
  const [focusId, setFocusId] = useState<string>();
  useEffect(() => {
    if (!focusId || data.loading) return;
    if (chart.current?.focusTask(focusId)) setFocusId(undefined);
    else if (hasMore) loadMore();
    else setFocusId(undefined); // not in this view (filters) — nothing to show
  }, [focusId, data.loading, data.items, hasMore, loadMore]);

  // Display only: rows exactly as the server built them, minus the children of collapsed groups.
  const rows = useMemo(() => {
    const out: GanttRow[] = [];
    let hidden: string | null = null;
    for (const it of data.items) {
      const key = it.kind === "group" ? it.key : it.parentKey;
      if (hidden && (key === hidden || key.startsWith(hidden + "\u0001")))
        continue;
      hidden = null;
      if (it.kind === "task")
        out.push({ kind: "task", task: it.task, parentKey: it.parentKey });
      else {
        out.push({
          kind: "group",
          node: {
            key: it.key,
            level: it.level,
            label: it.label,
            count: it.count,
          },
        });
        if (collapsed.has(it.key)) hidden = it.key;
      }
    }
    return out;
  }, [data.items, collapsed]);
  // the server's range starts on a Monday → start it on the user's first weekday (Saturday in some sites)
  const weekStart = useWeekStart();
  const range: Range = useMemo(
    () => alignRange(data.range ?? { start: today, days: 1 }, weekStart),
    [data.range, today, weekStart],
  );

  // ---- optimistic edits: the change shows at once; one API call; rolled back with a toast on failure ----
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set());
  const [orderSaving, setOrderSaving] = useState(false);
  const markSaving = (id: string, on: boolean) =>
    setSavingIds((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  const setView = (m: ViewMode) => {
    setMode(m);
    setZoom(1);
    storageService.set("gantt.mode", m);
  };
  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // idempotent (not a toggle): the chart calls it on every move while the Details edge is dragged
  const setInfo = (v: boolean) => {
    setShowInfo(v);
    storageService.set("gantt.showInfo", v);
  };

  // Drop a dragged Items row at a new position among its visible siblings (same Process).
  const onReorder = async (ref: RowRef, toIndex: number) => {
    if (ref.kind !== "task") return;
    const movedItem = data.items.find(
      (x) => x.kind === "task" && x.task.id === ref.id,
    );
    if (!movedItem || movedItem.kind !== "task") return;
    // siblings = visible tasks under the same Process header (server-built parentKey)
    const others = rows.flatMap((r) =>
      r.kind === "task" &&
      r.parentKey === movedItem.parentKey &&
      r.task.id !== ref.id
        ? [r.task]
        : [],
    );
    if (!others.length) return;
    const before = toIndex < others.length;
    const target = others[before ? toIndex : others.length - 1];
    const prev = data.items;
    setItems((its) => {
      const r = its.filter((x) => x !== movedItem);
      const i = r.findIndex(
        (x) => x.kind === "task" && x.task.id === target.id,
      );
      r.splice(before ? i : i + 1, 0, movedItem);
      return r;
    });
    setOrderSaving(true);
    try {
      await taskService.move(ref.id, target.id, before ? "before" : "after");
    } catch (e) {
      setItems(() => prev);
      notifyError(e, t("toast.reverted"));
    } finally {
      setOrderSaving(false);
    }
  };

  const onDatesChange = async (
    task: ValidationTask,
    start: string,
    end: string,
  ) => {
    swapRow({ ...task, mustStart: start, mustCompleted: end });
    markSaving(task.id, true);
    const saved = await updateDates(task.id, start, end); // success → upsert event swaps in the server copy
    markSaving(task.id, false);
    if (!saved) return swapRow(task); // failed → back to where it was (toast already shown)
    toast.success(
      t("gantt:moved", {
        item: task.items,
        start: fmtDate(start, i18n.language),
        end: fmtDate(end, i18n.language),
      }),
      {
        action:
          task.mustStart && task.mustCompleted
            ? {
                label: t("actions.undo"),
                onClick: () =>
                  onDatesChange(saved, task.mustStart!, task.mustCompleted!),
              }
            : undefined,
      },
    );
  };

  // ---- drag a task into ANOTHER Process (any Lines / Family): confirm, then the server re-groups + re-orders it ----
  const [regroup, setRegroup] = useState<{
    task: ValidationTask;
    target: ValidationTask;
    position: "before" | "after";
  }>();
  const groupCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of data.items)
      if (it.kind === "group") m.set(it.key, it.count);
    return m;
  }, [data.items]);
  /** what the move does: the path change, groups left empty (they disappear), a same-named task already there */
  const regroupInfo = useMemo(() => {
    if (!regroup) return undefined;
    const { task, target } = regroup;
    const levels = ["family", "lines", "process"] as const;
    let from = "";
    let to = "";
    const emptied: string[] = [];
    levels.forEach((lv) => {
      from += "" + task[lv];
      to += "" + target[lv];
      // the task leaves this level's group (its key changes) and was its only task → the group disappears
      if (from !== to && groupCount.get(from) === 1)
        emptied.push(`${t(`fields.${lv}`)}: ${task[lv]}`);
    });
    const twin = data.items.some(
      (it) =>
        it.kind === "task" &&
        it.task.id !== task.id &&
        it.parentKey === to &&
        it.task.items.trim().toLowerCase() === task.items.trim().toLowerCase(),
    );
    return { emptied, twin };
  }, [regroup, groupCount, data.items, t]);
  const confirmRegroup = async () => {
    if (!regroup) return;
    const { task, target, position } = regroup;
    try {
      await taskService.move(task.id, target.id, position);
      setCollapsed((prev) => {
        const next = new Set(prev);
        let key = "";
        for (const part of [target.family, target.lines, target.process])
          next.delete((key += "" + part));
        return next;
      });
      setFocusId(task.id); // scroll to it in its new group once re-read
      await refreshRef.current();
      toast.success(
        t("gantt:moveGroup.moved", {
          item: task.items,
          path: `${target.family} › ${target.lines} › ${target.process}`,
        }),
      );
    } catch (e) {
      notifyError(e);
    }
    setRegroup(undefined);
  };

  const saving = savingIds.size > 0 || orderSaving;

  // Silent refresh: re-read everything loaded so far in one call (no overlay, scroll / extra chunks kept). Skipped while saving.
  const [refreshing, setRefreshing] = useState(false);
  // important dates: add (red button) / remove (click a line's chip) → re-read the chart (marks come with it)
  const [marking, setMarking] = useState(false);
  const [markTask, setMarkTask] = useState<ValidationTask>(); // row menu → Critical: marks of this task
  const [unmark, setUnmark] = useState<GanttMark>();
  const closeMarking = () => {
    setMarking(false);
    setMarkTask(undefined);
  };
  const refreshAfter = () => refreshRef.current(); // resolves once the chart (and its marks) is re-read

  const refresh = useCallback(async () => {
    if (saving || data.loading) return;
    const id = ++reqId.current;
    setRefreshing(true);
    try {
      const c = await taskService.gantt(
        query,
        0,
        Math.max(CHUNK, data.loaded),
        flat,
      );
      if (id === reqId.current)
        setData((d) => ({
          ...d,
          items: c.items,
          loaded: c.loaded,
          total: c.total,
          range: c.range,
          approverColumns: c.approverColumns ?? [],
          marks: c.marks ?? [],
        }));
    } catch (e) {
      notifyError(e);
    } finally {
      setRefreshing(false);
    }
  }, [saving, data.loading, data.loaded, query, flat]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* One toolbar row: search + scale controls. Field filters live behind the funnel in the chart header. */}
      <div className="flex flex-wrap items-center gap-2">
        <FilterBar
          value={filters}
          onChange={setFilters}
          fields={[]}
          searchClassName="w-40"
        />
        {saving && (
          <span
            role="status"
            className="order-last ml-1 inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-accent px-2.5 py-1 text-xs text-accent-foreground"
          >
            <Loader2 className="size-3.5 animate-spin" /> {t("gantt:saving")}
          </span>
        )}
        <div
          role="group"
          aria-label={t("gantt:layout")}
          className="inline-flex rounded-md border bg-card p-0.5"
        >
          {(
            [
              ["tree", ListTree],
              ["list", List],
            ] as const
          ).map(([l, Icon]) => (
            <button
              key={l}
              onClick={() => {
                setLayout(l);
                storageService.set("gantt.layout", l);
              }}
              aria-pressed={layout === l}
              title={t(`gantt:layouts.${l}Hint`)}
              className={cn(
                "inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium",
                layout === l
                  ? "bg-navy text-white"
                  : "text-muted-foreground hover:bg-accent",
              )}
            >
              <Icon className="size-3.5" /> {t(`gantt:layouts.${l}`)}
            </button>
          ))}
        </div>
        <div
          role="group"
          aria-label={t("gantt:view")}
          className="inline-flex rounded-md border bg-card p-0.5"
        >
          {(["day", "week", "month"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setView(m)}
              aria-pressed={mode === m}
              className={cn(
                "rounded px-2.5 py-1 text-xs font-medium",
                mode === m
                  ? "bg-navy text-white"
                  : "text-muted-foreground hover:bg-accent",
              )}
            >
              {t(`gantt:views.${m}`)}
            </button>
          ))}
        </div>
        <div className="inline-flex items-center rounded-md border bg-card">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7"
            aria-label={t("gantt:zoomOut")}
            title={t("gantt:zoomOut")}
            disabled={zoom <= ZOOM_MIN}
            onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z / 1.25))}
          >
            <ZoomOut />
          </Button>
          <span className="w-11 text-center text-xs tabular-nums text-muted-foreground">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7"
            aria-label={t("gantt:zoomIn")}
            title={t("gantt:zoomIn")}
            disabled={zoom >= ZOOM_MAX}
            onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z * 1.25))}
          >
            <ZoomIn />
          </Button>
        </div>
        <div className="inline-flex items-center rounded-md border bg-card">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7"
            aria-label={t("gantt:prev")}
            title={t("gantt:prev")}
            onClick={() => chart.current?.scrollPeriod(-1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={() => chart.current?.scrollToToday()}
          >
            <CalendarCheck /> {t("gantt:today")}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7"
            aria-label={t("gantt:next")}
            title={t("gantt:next")}
            onClick={() => chart.current?.scrollPeriod(1)}
          >
            <ChevronRight />
          </Button>
        </div>
        <RefreshButton
          onRefresh={refresh}
          loading={refreshing || !!data.loading}
          seconds={10}
        />
        <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
          {data.loading !== "reset" && (
            <span className="rounded-md border bg-card px-2 py-1 text-xs tabular-nums text-muted-foreground">
              {t("gantt:loaded", { loaded: data.loaded, total: data.total })}
            </span>
          )}
          {TASK_STATUSES.map((s) => {
            const Icon = STATUS_META[s].icon;
            return (
              <span
                key={s}
                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
              >
                <Icon
                  className="size-3"
                  style={{ color: STATUS_META[s].color }}
                />
                {t(`status.${s}`)}
              </span>
            );
          })}
          {/* ponytail: header "Critical" (shared lines) hidden for now — marks are added from the row menu.
              To bring it back: restore this button (opens MarkDateDialog with no task) and the Flag import.
          {can.edit && (
            <Button
              size="sm"
              className="h-7 bg-red-600 px-2.5 text-xs text-white hover:bg-red-700"
              onClick={() => setMarking(true)}
            >
              <Flag /> {t("gantt:mark.button")}
            </Button>
          )} */}
          {can.edit && (
            <Button
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={() => ui.openCreate()}
            >
              <Plus /> {t("tasks:newTask")}
            </Button>
          )}
        </div>
      </div>

      <MarkDateDialog
        open={marking || !!markTask}
        onClose={closeMarking}
        task={markTask}
        marks={data.marks}
        onFocus={(m) => {
          closeMarking();
          chart.current?.focusMark(m);
        }}
        onRemove={setUnmark}
        onEdit={async (m, date, label) => {
          try {
            await taskService.updateMark(m.id, date, label || undefined);
            await refreshAfter();
            toast.success(
              t("gantt:mark.updated", { date: fmtDate(date, i18n.language) }),
            );
            return true;
          } catch (e) {
            notifyError(e);
            return false;
          }
        }}
        onSubmit={async (date, label) => {
          try {
            await taskService.addMark(date, label || undefined, markTask?.id);
            toast.success(
              t("gantt:mark.added", { date: fmtDate(date, i18n.language) }),
            );
            refreshAfter();
            return true;
          } catch (e) {
            notifyError(e);
            return false;
          }
        }}
      />
      <ConfirmDialog
        open={!!regroup}
        onOpenChange={(o) => !o && setRegroup(undefined)}
        title={t("gantt:moveGroup.title", { item: regroup?.task.items ?? "" })}
        description={
          regroup &&
          regroupInfo && (
            <div className="space-y-3">
              <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">
                <span className="text-xs text-muted-foreground">
                  {t("gantt:moveGroup.from")}
                </span>
                <span className="font-medium whitespace-pre text-muted-foreground line-through decoration-muted-foreground/40">
                  {regroup.task.family} › {regroup.task.lines} ›{" "}
                  {regroup.task.process}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("gantt:moveGroup.to")}
                </span>
                <span className="font-semibold whitespace-pre text-navy">
                  {regroup.target.family} › {regroup.target.lines} ›{" "}
                  {regroup.target.process}
                </span>
              </div>
              {regroupInfo.emptied.length > 0 && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
                  <p className="font-semibold">
                    {t("gantt:moveGroup.emptied", {
                      count: regroupInfo.emptied.length,
                    })}
                  </p>
                  <ul className="mt-1 list-disc pl-5 whitespace-pre">
                    {regroupInfo.emptied.map((g) => (
                      <li key={g}>{g}</li>
                    ))}
                  </ul>
                </div>
              )}
              {regroupInfo.twin && (
                <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  {t("gantt:moveGroup.twin", { item: regroup.task.items })}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {t("gantt:moveGroup.note")}
              </p>
            </div>
          )
        }
        confirmLabel={t("gantt:moveGroup.confirm")}
        destructive={!!regroupInfo?.emptied.length}
        onConfirm={confirmRegroup}
      />
      <ConfirmDialog
        open={!!unmark}
        onOpenChange={(o) => !o && setUnmark(undefined)}
        title={t("gantt:mark.removeTitle")}
        description={
          unmark &&
          `${fmtDate(unmark.date, i18n.language)}${unmark.label ? ` · ${unmark.label}` : ""}`
        }
        confirmLabel={t("actions.delete")}
        destructive
        onConfirm={async () => {
          if (!unmark) return;
          try {
            await taskService.removeMark(unmark.id);
            await refreshAfter(); // the line is gone by the time the dialog closes
            toast.success(
              t("gantt:mark.removed", {
                date: fmtDate(unmark.date, i18n.language),
              }),
            );
          } catch (e) {
            notifyError(e);
          }
          setUnmark(undefined);
        }}
      />

      <div className="relative flex min-h-0 flex-1 flex-col">
        {data.loading === "reset" && <LoadingOverlay />}
        <GanttChart
          ref={chart}
          rows={rows}
          range={range}
          dayWidth={BASE_DAY_WIDTH[mode] * zoom}
          mode={mode}
          weekStart={weekStart}
          today={today}
          collapsed={collapsed}
          canEdit={can.editTask}
          canDelete={can.deleteTask}
          approverColumns={data.approverColumns}
          marks={data.marks}
          onMarkClick={can.edit ? setUnmark : undefined}
          onMarkTask={can.edit ? setMarkTask : undefined}
          savingIds={savingIds}
          hasMore={hasMore}
          loading={data.loading === "more"}
          resetting={data.loading === "reset"}
          onNearEnd={loadMore}
          resetKey={queryKey}
          showInfo={showInfo}
          onShowInfoChange={setInfo}
          filterSlot={<GanttFilterMenu value={filters} onChange={setFilters} />}
          treeWidth={treeWidth}
          onTreeWidthChange={resizeTree}
          flat={flat}
          canReorder={can.edit && !flat}
          onReorder={onReorder}
          onMoveTask={(task, target, position) =>
            setRegroup({ task, target, position })
          }
          onToggle={toggle}
          onOpen={ui.openTask}
          onAddTask={can.edit ? (prefill) => ui.openCreate(prefill) : undefined}
          onDelete={(task) => ui.confirmDelete([task])}
          onEdit={(task) => ui.openEdit(task)}
          onDatesChange={onDatesChange}
        />
      </div>
    </div>
  );
}
