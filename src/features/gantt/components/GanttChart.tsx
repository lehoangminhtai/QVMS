import { forwardRef, memo, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, ChevronUp, GripVertical } from "lucide-react";
import type { DateField, ValidationTask } from "@/types";
import { STATUS_META } from "@/lib/statusMeta";
import { approvalCounts, displayStatus } from "@/lib/taskLogic";
import { daysBetween, fmtDate, shiftIso } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { TruncatedText } from "@/components/common/TruncatedText";
import { headerRows, type GanttRow, type GroupNode, type Range, type RowRef, type ViewMode } from "../utils/timeline";

const TREE_W = 300;
/** Info columns beside the hierarchy — collapsible as one block (toggle in the header corner). */
const INFO_COLS: { key: "documents" | DateField | "documentOwner"; w: number }[] = [
  { key: "documents", w: 124 },
  { key: "mustStart", w: 88 },
  { key: "mustCompleted", w: 88 },
  { key: "documentOwner", w: 96 },
  { key: "documentSubmission", w: 88 },
];
const INFO_W = INFO_COLS.reduce((n, c) => n + c.w, 0);
const ROW_H = 34;
const HEADER_H = 52;

export interface GanttHandle {
  scrollToToday(): void;
  scrollPeriod(dir: -1 | 1): void;
}

interface Props {
  rows: GanttRow[];
  range: Range;
  dayWidth: number;
  mode: ViewMode;
  today: string;
  collapsed: Set<string>;
  editable: boolean;
  showInfo: boolean;
  onToggleInfo(): void;
  moveStateOf(ref: RowRef): { up: boolean; down: boolean };
  onMove(ref: RowRef, dir: -1 | 1): void;
  onToggle(key: string): void;
  onOpen(task: ValidationTask): void;
  onDatesChange(task: ValidationTask, start: string, end: string): void;
}

type DragMode = "move" | "start" | "end";
interface Drag {
  id: string;
  mode: DragMode;
  originX: number;
  delta: number;
  moved: boolean;
}

export const GanttChart = forwardRef<GanttHandle, Props>(function GanttChart(
  { rows, range, dayWidth: dw, mode, today, collapsed, editable, showInfo, onToggleInfo, moveStateOf, onMove, onToggle, onOpen, onDatesChange },
  ref,
) {
  const { t, i18n } = useTranslation();
  const scroller = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag>();
  const [hover, setHover] = useState<{ task: ValidationTask; x: number; y: number }>();
  const width = range.days * dw;
  const LEFT = TREE_W + (showInfo ? INFO_W : 0);
  const idx = (iso: string) => daysBetween(range.start, iso);
  const todayX = idx(today) * dw;
  const header = useMemo(() => headerRows(range, mode, i18n.language, today), [range, mode, i18n.language, today]);

  const scrollToToday = () => {
    const el = scroller.current;
    if (el) el.scrollTo({ left: Math.max(0, todayX - (el.clientWidth - LEFT) / 3), behavior: "smooth" });
  };
  useImperativeHandle(ref, () => ({
    scrollToToday,
    scrollPeriod: (dir) => scroller.current?.scrollBy({ left: dir * (scroller.current.clientWidth - LEFT) * 0.8, behavior: "smooth" }),
  }));

  // keep "today" in view when the scale changes
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = Math.max(0, todayX - (el.clientWidth - LEFT) / 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dw, range.start, showInfo]);

  const bg = [
    dw >= 6 &&
      `repeating-linear-gradient(to right, transparent 0 ${5 * dw}px, rgba(100,116,139,0.07) ${5 * dw}px ${7 * dw}px)`,
    mode === "day" && `repeating-linear-gradient(to right, transparent 0 ${dw - 1}px, #eef0f3 ${dw - 1}px ${dw}px)`,
    mode === "week" && `repeating-linear-gradient(to right, transparent 0 ${7 * dw - 1}px, #e6e9ee ${7 * dw - 1}px ${7 * dw}px)`,
  ]
    .filter(Boolean)
    .join(",");

  // ---- drag / resize ----
  const onPointerDown = (e: RPointerEvent, task: ValidationTask, m: DragMode) => {
    if (!editable || e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setHover(undefined);
    setDrag({ id: task.id, mode: m, originX: e.clientX, delta: 0, moved: false });
  };
  const onPointerMove = (e: RPointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.originX;
    const moved = drag.moved || Math.abs(dx) > 4; // threshold avoids accidental edits on click
    const delta = moved ? Math.round(dx / dw) : 0;
    if (moved !== drag.moved || delta !== drag.delta) setDrag({ ...drag, moved, delta });
  };
  const onPointerUp = (task: ValidationTask) => {
    if (!drag) return;
    const d = drag;
    setDrag(undefined);
    if (!d.moved) return onOpen(task);
    if (!d.delta) return;
    const [s, e] = previewDates(task, d);
    onDatesChange(task, s, e);
  };

  return (
    <div
      ref={scroller}
      className={cn("relative min-h-0 flex-1 overflow-auto rounded-lg border bg-card", drag && "cursor-grabbing select-none")}
      onPointerMove={onPointerMove}
    >
      <div style={{ width: LEFT + width }} className="relative">
        {/* header */}
        <div className="sticky top-0 z-30 flex border-b bg-card" style={{ height: HEADER_H }}>
          <div className="sticky left-0 z-40 flex shrink-0 border-r bg-card text-xs font-medium text-muted-foreground" style={{ width: LEFT }}>
            <div className="flex shrink-0 items-end justify-between gap-2 px-3 pb-1.5" style={{ width: TREE_W }}>
              <span className="truncate">{t("gantt:hierarchy")}</span>
              <button
                type="button"
                onClick={onToggleInfo}
                aria-pressed={showInfo}
                title={showInfo ? t("gantt:hideInfo") : t("gantt:showInfo")}
                className="inline-flex shrink-0 items-center gap-1 rounded border bg-card px-1.5 py-0.5 text-[11px] text-foreground hover:bg-accent"
              >
                {showInfo ? <ChevronsLeft className="size-3" /> : <ChevronsRight className="size-3" />}
                {t("gantt:info")}
              </button>
            </div>
            {showInfo &&
              INFO_COLS.map((c) => (
                <div key={c.key} className="flex shrink-0 items-end border-l px-2 pb-1.5" style={{ width: c.w }}>
                  <TruncatedText text={t(`fields.${c.key}`)} lines={2} className="leading-tight" />
                </div>
              ))}
          </div>
          <div className="relative" style={{ width }}>
            {header.top.map((s) => (
              <div key={s.key} className="absolute top-0 h-6 border-l px-2 pt-1 text-xs font-semibold whitespace-nowrap text-navy" style={{ left: s.start * dw, width: s.days * dw }}>
                <span className="sticky" style={{ left: LEFT + 8 }}>{s.label}</span>
              </div>
            ))}
            {header.bottom.map((s) => (
              <div
                key={s.key}
                className={cn(
                  "absolute bottom-0 flex h-[26px] flex-col items-center justify-center overflow-hidden border-t border-l text-[11px] leading-tight text-muted-foreground",
                  s.weekend && "bg-slate-50",
                  s.today && "bg-blue-50 font-semibold text-primary",
                )}
                style={{ left: s.start * dw, width: s.days * dw }}
                title={s.key}
              >
                <span>{s.label}</span>
                {s.sub && dw >= 24 && <span className="text-[9px] opacity-70">{s.sub}</span>}
              </div>
            ))}
          </div>
        </div>

        {/* body */}
        <div className="relative">
          <div className="pointer-events-none absolute top-0 bottom-0" style={{ left: LEFT, width, backgroundImage: bg || undefined }} />
          {todayX >= 0 && todayX <= width && (
            <div className="pointer-events-none absolute top-0 bottom-0 z-[5] w-0.5 bg-primary/70" style={{ left: LEFT + todayX + dw / 2 - 1 }}>
              <span className="absolute -top-0 left-1 rounded-sm bg-primary px-1 text-[10px] font-medium text-white">{t("gantt:today")}</span>
            </div>
          )}

          {rows.map((r) =>
            r.kind === "group" ? (
              <GroupRow
                key={r.node.key}
                row={r}
                collapsed={collapsed.has(r.node.key)}
                onToggle={onToggle}
                idx={idx}
                dw={dw}
                width={width}
                leftW={LEFT}
                showInfo={showInfo}
                move={moveStateOf({ kind: "group", key: r.node.key })}
                onMove={(dir) => onMove({ kind: "group", key: r.node.key }, dir)}
              />
            ) : (
              <div key={r.task.id} className="flex border-b border-slate-100" style={{ height: ROW_H }}>
                <div className="sticky left-0 z-10 flex shrink-0 border-r bg-card" style={{ width: LEFT }}>
                  <div className="group/tree relative flex shrink-0" style={{ width: TREE_W }}>
                    <button
                      className="flex min-w-0 flex-1 items-center gap-2 pr-3 text-left text-[13px] hover:bg-accent"
                      style={{ paddingLeft: 12 + 3 * 16 }}
                      onClick={() => onOpen(r.task)}
                    >
                      <StatusDot task={r.task} today={today} />
                      <span className="truncate font-medium">{r.task.items}</span>
                      {!showInfo && <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{r.task.documentOwner ?? ""}</span>}
                    </button>
                    <MoveButtons state={moveStateOf({ kind: "task", id: r.task.id })} onMove={(dir) => onMove({ kind: "task", id: r.task.id }, dir)} />
                  </div>
                  {showInfo && <InfoCells task={r.task} />}
                </div>
                <div className="relative" style={{ width }}>
                  <TaskBar
                    task={r.task}
                    today={today}
                    idx={idx}
                    dw={dw}
                    drag={drag?.id === r.task.id ? drag : undefined}
                    editable={editable}
                    leftW={LEFT}
                    onPointerDown={onPointerDown}
                    onPointerUp={onPointerUp}
                    onOpen={onOpen}
                    onHover={(x, y) => !drag && setHover(x < 0 ? undefined : { task: r.task, x, y })}
                  />
                </div>
              </div>
            ),
          )}
          {!rows.length && <div className="sticky left-0 py-16 text-center text-sm text-muted-foreground" style={{ width: "min(100%, 100vw)" }}>{t("empty.noTasks")}</div>}
        </div>
      </div>
      {hover && !drag && <HoverCard {...hover} today={today} />}
    </div>
  );
});

function previewDates(task: ValidationTask, d: Pick<Drag, "mode" | "delta">): [string, string] {
  const s = task.mustStart ?? task.mustCompleted!;
  const e = task.mustCompleted ?? task.mustStart!;
  if (d.mode === "move") return [shiftIso(s, d.delta), shiftIso(e, d.delta)];
  if (d.mode === "start") {
    const ns = shiftIso(s, d.delta);
    return [ns > e ? e : ns, e];
  }
  const ne = shiftIso(e, d.delta);
  return [s, ne < s ? s : ne];
}

const GroupRow = memo(function GroupRow({ row, collapsed, onToggle, idx, dw, width, leftW, showInfo, move, onMove }: {
  row: Extract<GanttRow, { kind: "group" }>; collapsed: boolean; onToggle(k: string): void; idx(iso: string): number; dw: number; width: number;
  leftW: number; showInfo: boolean; move: { up: boolean; down: boolean }; onMove(dir: -1 | 1): void;
}) {
  const n = row.node;
  const level = n.level;
  return (
    <div className={cn("flex border-b", level === 0 ? "bg-slate-50" : "border-slate-100")} style={{ height: ROW_H }}>
      <div className={cn("sticky left-0 z-10 flex shrink-0 border-r", level === 0 ? "bg-slate-50" : "bg-card")} style={{ width: leftW }}>
        <div className="group/tree relative flex shrink-0" style={{ width: TREE_W }}>
          <button
            className={cn(
              "flex min-w-0 flex-1 items-center gap-1.5 pr-3 text-left text-[13px] hover:bg-accent",
              level === 0 && "font-semibold text-navy",
              level === 1 && "font-medium",
              level === 2 && "text-muted-foreground",
            )}
            style={{ paddingLeft: 8 + level * 16 }}
            onClick={() => onToggle(n.key)}
            aria-expanded={!collapsed}
          >
            {collapsed ? <ChevronRight className="size-3.5 shrink-0" /> : <ChevronDown className="size-3.5 shrink-0" />}
            <span className="truncate whitespace-pre">{n.label}</span>
            <span className="ml-auto shrink-0 rounded bg-slate-200/70 px-1.5 text-[10px] font-medium text-slate-600 tabular-nums">{n.count}</span>
          </button>
          <MoveButtons state={move} onMove={onMove} />
        </div>
        {showInfo && <InfoCells group={n} />}
      </div>
      <div className="relative" style={{ width }}>
        {n.start && n.end && (
          <div
            className={cn("absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full", level === 0 ? "bg-navy/60" : level === 1 ? "bg-slate-400/70" : "bg-slate-300")}
            style={{ left: idx(n.start) * dw, width: (idx(n.end) - idx(n.start) + 1) * dw }}
          />
        )}
      </div>
    </div>
  );
});

function TaskBar({ task, today, idx, dw, drag, editable, leftW, onPointerDown, onPointerUp, onOpen, onHover }: {
  task: ValidationTask; today: string; idx(iso: string): number; dw: number; drag?: Drag; editable: boolean; leftW: number;
  onPointerDown(e: RPointerEvent, t: ValidationTask, m: DragMode): void; onPointerUp(t: ValidationTask): void; onOpen(t: ValidationTask): void; onHover(x: number, y: number): void;
}) {
  const { t, i18n } = useTranslation();
  if (!task.mustStart && !task.mustCompleted)
    return (
      <span className="sticky top-0 inline-flex h-full items-center text-[11px] text-muted-foreground italic" style={{ left: leftW + 12 }}>
        {task.source?.cells.mustStart?.text ? `“${task.source.cells.mustStart.text}” · ` : ""}
        {t("gantt:noDates")}
      </span>
    );
  const [s, e] = drag ? previewDates(task, drag) : [task.mustStart ?? task.mustCompleted!, task.mustCompleted ?? task.mustStart!];
  const partial = !task.mustStart || !task.mustCompleted;
  const status = displayStatus(task, today);
  const meta = STATUS_META[status];
  const Icon = meta.icon;
  const left = idx(s) * dw;
  const w = Math.max((idx(e) - idx(s) + 1) * dw, 6);
  const c = approvalCounts(task);
  const showLabel = w > 70;

  return (
    <>
      <button
        type="button"
        aria-label={`${task.items} · ${t(`status.${status}`)}`}
        className={cn(
          "group absolute top-[5px] z-[6] flex h-6 items-center gap-1 overflow-hidden rounded-[5px] border px-1.5 text-[11px] font-medium shadow-xs",
          meta.bar,
          partial && "border-dashed opacity-80",
          editable ? "cursor-grab" : "cursor-pointer",
          drag?.moved && "ring-2 ring-primary/50",
        )}
        style={{ left, width: w }}
        onClick={(ev) => (!editable || ev.detail === 0) && onOpen(task)}
        onPointerDown={(ev) => onPointerDown(ev, task, "move")}
        onPointerUp={() => onPointerUp(task)}
        onMouseEnter={(ev) => onHover(ev.clientX, ev.clientY)}
        onMouseLeave={() => onHover(-1, -1)}
      >
        {editable && w >= 16 && (
          <span
            className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-black/10 opacity-0 group-hover:opacity-100"
            onPointerDown={(ev) => onPointerDown(ev, task, "start")}
          />
        )}
        {w >= 22 && <Icon className="size-3 shrink-0" aria-hidden />}
        {showLabel && <span className="truncate">{task.items}</span>}
        {editable && w >= 40 && <GripVertical className="ml-auto size-3 shrink-0 opacity-0 group-hover:opacity-60" aria-hidden />}
        {task.type === "Doc" && c.total > 0 && (
          <span className="absolute right-0 bottom-0 left-0 h-[3px] bg-black/10">
            <span className="block h-full bg-white/80" style={{ width: `${(c.APPROVED / c.total) * 100}%` }} />
          </span>
        )}
        {editable && w >= 16 && (
          <span
            className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-black/10 opacity-0 group-hover:opacity-100"
            onPointerDown={(ev) => onPointerDown(ev, task, "end")}
          />
        )}
      </button>
      {!showLabel && (
        <span className="pointer-events-none absolute top-0 flex h-full items-center pl-1.5 text-[11px] whitespace-nowrap text-muted-foreground" style={{ left: left + w }}>
          {task.items}
        </span>
      )}
      {drag?.moved && (
        <span className="pointer-events-none absolute -top-0.5 z-20 rounded bg-navy px-1.5 py-0.5 text-[10px] whitespace-nowrap text-white shadow" style={{ left: left + w + 6 }}>
          {fmtDate(s, i18n.language)} → {fmtDate(e, i18n.language)}
        </span>
      )}
    </>
  );
}

/** Move a row one step among its visible siblings; shown on hover / keyboard focus. */
function MoveButtons({ state, onMove }: { state: { up: boolean; down: boolean }; onMove(dir: -1 | 1): void }) {
  const { t } = useTranslation();
  if (!state.up && !state.down) return null;
  const btn = "flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <div className="absolute top-1/2 right-1 hidden -translate-y-1/2 rounded border bg-card shadow-sm group-hover/tree:flex focus-within:flex">
      <button type="button" className={btn} disabled={!state.up} onClick={() => onMove(-1)} aria-label={t("gantt:moveUp")} title={t("gantt:moveUp")}>
        <ChevronUp className="size-3.5" />
      </button>
      <button type="button" className={btn} disabled={!state.down} onClick={() => onMove(1)} aria-label={t("gantt:moveDown")} title={t("gantt:moveDown")}>
        <ChevronDown className="size-3.5" />
      </button>
    </div>
  );
}

/** Documents / dates / owner beside the hierarchy. Group rows show their planned window. */
function InfoCells({ task, group }: { task?: ValidationTask; group?: GroupNode }) {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  const date = (f: DateField) => {
    if (group) return f === "mustStart" ? group.start : f === "mustCompleted" ? group.end : undefined;
    return task?.[f];
  };
  return (
    <>
      {INFO_COLS.map((c) => {
        let content: ReactNode = null;
        if (c.key === "documents" || c.key === "documentOwner") {
          const v = task?.[c.key];
          if (v) content = <TruncatedText text={v} className={c.key === "documents" ? "font-mono text-[11px]" : undefined} />;
        } else {
          const v = date(c.key);
          const src = task?.source?.cells[c.key]?.text;
          content = v ? <span className={cn("tabular-nums", group && "text-muted-foreground")}>{fmtDate(v, lang)}</span> : src ? <span className="text-muted-foreground italic">{src}</span> : null;
        }
        return (
          <div key={c.key} className="flex min-w-0 shrink-0 items-center border-l border-slate-100 px-2 text-xs" style={{ width: c.w }}>
            {content}
          </div>
        );
      })}
    </>
  );
}

function StatusDot({ task, today }: { task: ValidationTask; today: string }) {
  const { t } = useTranslation();
  const s = displayStatus(task, today);
  const Icon = STATUS_META[s].icon;
  return <Icon className="size-3.5 shrink-0" style={{ color: STATUS_META[s].color }} aria-label={t(`status.${s}`)} />;
}

function HoverCard({ task, x, y, today }: { task: ValidationTask; x: number; y: number; today: string }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const s = displayStatus(task, today);
  const c = approvalCounts(task);
  const left = Math.min(x + 14, window.innerWidth - 300);
  const top = Math.min(y + 14, window.innerHeight - 200);
  return (
    <div role="tooltip" className="pointer-events-none fixed z-50 w-72 rounded-md border bg-popover p-3 text-xs shadow-lg" style={{ left, top }}>
      <p className="text-sm font-semibold text-navy">{task.items}</p>
      <p className="mb-2 text-muted-foreground whitespace-pre">{task.family} · {task.lines} · {task.process}</p>
      <dl className="grid grid-cols-[110px_1fr] gap-y-1">
        <dt className="text-muted-foreground">{t("fields.status")}</dt>
        <dd className="font-medium" style={{ color: STATUS_META[s].color }}>{t(`status.${s}`)}</dd>
        <dt className="text-muted-foreground">{t("fields.mustStart")}</dt>
        <dd>{fmtDate(task.mustStart, lang) || "—"}</dd>
        <dt className="text-muted-foreground">{t("fields.mustCompleted")}</dt>
        <dd>{fmtDate(task.mustCompleted, lang) || "—"}</dd>
        <dt className="text-muted-foreground">{t("fields.documentOwner")}</dt>
        <dd>{task.documentOwner || "—"}</dd>
        <dt className="text-muted-foreground">{t("fields.documents")}</dt>
        <dd className="font-mono">{task.documents || "—"}</dd>
        <dt className="text-muted-foreground">{t("fields.approval")}</dt>
        <dd>{c.APPROVED}/{c.total} {t("approval.APPROVED").toLowerCase()}</dd>
      </dl>
    </div>
  );
}
