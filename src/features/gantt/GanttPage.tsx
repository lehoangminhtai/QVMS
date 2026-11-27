import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, CalendarCheck, Download, Lock, LockOpen, Plus, ZoomIn, ZoomOut } from "lucide-react";
import { TASK_STATUSES, type TaskFilters, type ValidationTask } from "@/types";
import { useAppData } from "@/app/providers/AppDataProvider";
import { useTaskUI } from "@/features/validation-tasks/TaskUIProvider";
import { ExportDialog } from "@/features/validation-tasks/components/ExportDialog";
import { FilterBar } from "@/components/common/FilterBar";
import { PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";
import { STATUS_META } from "@/lib/statusMeta";
import { applyFilters, emptyFilters } from "@/lib/taskLogic";
import { fmtDate, todayIso } from "@/lib/dates";
import { storageService } from "@/services/data/storageService";
import { cn } from "@/lib/utils";
import { GanttChart, type GanttHandle } from "./components/GanttChart";
import { allGroupKeys, BASE_DAY_WIDTH, buildTree, computeRange, flatten, moveRow, moveState, ZOOM_MAX, ZOOM_MIN, type RowRef, type ViewMode } from "./utils/timeline";

export function GanttPage() {
  const { t, i18n } = useTranslation();
  const { tasks, updateDates, reorderTasks } = useAppData();
  const ui = useTaskUI();
  const chart = useRef<GanttHandle>(null);
  const [filters, setFilters] = useState<TaskFilters>(emptyFilters);
  const [mode, setMode] = useState<ViewMode>(() => storageService.get<ViewMode>("gantt.mode") ?? "week");
  const [zoom, setZoom] = useState(1);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editable, setEditable] = useState(false);
  const [showInfo, setShowInfo] = useState(() => storageService.get<boolean>("gantt.showInfo") ?? true);
  const [exportOpen, setExportOpen] = useState(false);
  const today = todayIso();

  const filtered = useMemo(() => applyFilters(tasks, filters, today), [tasks, filters, today]);
  const tree = useMemo(() => buildTree(filtered), [filtered]);
  const rows = useMemo(() => flatten(tree, collapsed), [tree, collapsed]);
  const range = useMemo(() => computeRange(tasks, today), [tasks, today]);
  const taskOrder = useMemo(() => rows.flatMap((r) => (r.kind === "task" ? [r.task.id] : [])), [rows]);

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

  const toggleInfo = () =>
    setShowInfo((v) => {
      storageService.set("gantt.showInfo", !v);
      return !v;
    });

  // Move a row (task or group) one step among its visible siblings; the bars move with it.
  const onMove = (ref: RowRef, dir: -1 | 1) => {
    const ids = moveRow(tasks, tree, ref, dir);
    if (ids) reorderTasks(ids);
  };

  const onDatesChange = async (task: ValidationTask, start: string, end: string) => {
    const prev = { s: task.mustStart, e: task.mustCompleted };
    if (!(await updateDates(task.id, start, end, true))) return;
    toast.success(t("gantt:moved", { item: task.items, start: fmtDate(start, i18n.language), end: fmtDate(end, i18n.language) }), {
      action: prev.s && prev.e ? { label: t("actions.undo"), onClick: () => updateDates(task.id, prev.s!, prev.e!, true) } : undefined,
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <PageHeader title={t("gantt:title")} subtitle={t("gantt:subtitle", { count: filtered.length })}>
        <Button variant="outline" size="sm" onClick={() => setExportOpen(true)}>
          <Download /> {t("actions.export")}
        </Button>
        <Button size="sm" onClick={() => ui.openCreate()}>
          <Plus /> {t("tasks:newTask")}
        </Button>
      </PageHeader>

      <FilterBar value={filters} onChange={setFilters} fields={["family", "lines", "process", "status", "owner", "dateRange"]} />

      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("gantt:view")} className="inline-flex rounded-md border bg-card p-0.5">
          {(["day", "week", "month"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setView(m)}
              aria-pressed={mode === m}
              className={cn("rounded px-2.5 py-1 text-xs font-medium", mode === m ? "bg-navy text-white" : "text-muted-foreground hover:bg-accent")}
            >
              {t(`gantt:views.${m}`)}
            </button>
          ))}
        </div>
        <div className="inline-flex items-center rounded-md border bg-card">
          <Button variant="ghost" size="icon-sm" className="size-7" aria-label={t("gantt:zoomOut")} title={t("gantt:zoomOut")} disabled={zoom <= ZOOM_MIN} onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z / 1.25))}>
            <ZoomOut />
          </Button>
          <span className="w-11 text-center text-xs tabular-nums text-muted-foreground">{Math.round(zoom * 100)}%</span>
          <Button variant="ghost" size="icon-sm" className="size-7" aria-label={t("gantt:zoomIn")} title={t("gantt:zoomIn")} disabled={zoom >= ZOOM_MAX} onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z * 1.25))}>
            <ZoomIn />
          </Button>
        </div>
        <div className="inline-flex items-center rounded-md border bg-card">
          <Button variant="ghost" size="icon-sm" className="size-7" aria-label={t("gantt:prev")} title={t("gantt:prev")} onClick={() => chart.current?.scrollPeriod(-1)}>
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => chart.current?.scrollToToday()}>
            <CalendarCheck /> {t("gantt:today")}
          </Button>
          <Button variant="ghost" size="icon-sm" className="size-7" aria-label={t("gantt:next")} title={t("gantt:next")} onClick={() => chart.current?.scrollPeriod(1)}>
            <ChevronRight />
          </Button>
        </div>
        <Button variant="outline" size="sm" className="h-8" onClick={() => setCollapsed(new Set())}>
          <ChevronsUpDown /> {t("gantt:expandAll")}
        </Button>
        <Button variant="outline" size="sm" className="h-8" onClick={() => setCollapsed(new Set(allGroupKeys(tree)))}>
          <ChevronsDownUp /> {t("gantt:collapseAll")}
        </Button>
        <Button
          variant={editable ? "default" : "outline"}
          size="sm"
          className="h-8"
          aria-pressed={editable}
          onClick={() => setEditable((e) => !e)}
          title={t("gantt:editHint")}
        >
          {editable ? <LockOpen /> : <Lock />} {editable ? t("gantt:editOn") : t("gantt:editOff")}
        </Button>
        <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
          {TASK_STATUSES.map((s) => {
            const Icon = STATUS_META[s].icon;
            return (
              <span key={s} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <Icon className="size-3" style={{ color: STATUS_META[s].color }} />
                {t(`status.${s}`)}
              </span>
            );
          })}
        </div>
      </div>

      <GanttChart
        ref={chart}
        rows={rows}
        range={range}
        dayWidth={BASE_DAY_WIDTH[mode] * zoom}
        mode={mode}
        today={today}
        collapsed={collapsed}
        editable={editable}
        showInfo={showInfo}
        onToggleInfo={toggleInfo}
        moveStateOf={(ref) => moveState(tree, ref)}
        onMove={onMove}
        onToggle={toggle}
        onOpen={(task) => ui.openTask(task.id, taskOrder)}
        onDatesChange={onDatesChange}
      />

      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} filtered={filtered} />
    </div>
  );
}
