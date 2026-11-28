import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as RPointerEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  GripVertical,
  Loader2,
} from "lucide-react";
import type { DateField, ValidationTask } from "@/types";
import { STATUS_META } from "@/lib/statusMeta";
import { approvalCounts, displayStatus } from "@/lib/taskLogic";
import { daysBetween, fmtDate, shiftIso } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { TruncatedText } from "@/components/common/TruncatedText";
import {
  headerRows,
  type GanttRow,
  type GroupNode,
  type Range,
  type RowRef,
  type ViewMode,
} from "../utils/timeline";

export const TREE_W_DEFAULT = 300;
export const TREE_W_MIN = 180;
export const TREE_W_MAX = 640;
/** Right-edge shadow of the left block (hierarchy column + Details drawer), drawn once over the whole chart. */
const EDGE_SHADOW = "shadow-[8px_0_12px_-8px_rgba(15,23,42,0.35)]";
/** Group row background per level — Family / Lines / Process — so the hierarchy reads at a glance. */
const LEVEL_BG = ["bg-blue-100", "bg-teal-50", "bg-amber-50"] as const;
/** Hover highlights the WHOLE row — hierarchy cell, Details drawer and timeline (opaque: the cells are sticky). */
const LEVEL_HOVER = [
  "group-hover/row:bg-blue-200",
  "group-hover/row:bg-teal-100",
  "group-hover/row:bg-amber-100",
] as const;
const TASK_HOVER = "group-hover/row:bg-accent";
/** Info columns beside the hierarchy — collapsible as one block (toggle in the header corner). */
const INFO_COLS: {
  key: "documents" | DateField | "documentOwner";
  w: number;
}[] = [
  { key: "documents", w: 124 },
  { key: "mustStart", w: 88 },
  { key: "mustCompleted", w: 88 },
  { key: "documentOwner", w: 96 },
  { key: "documentSubmission", w: 88 },
];
const INFO_W = INFO_COLS.reduce((n, c) => n + c.w, 0);
const ROW_H = 34;
const HEADER_H = 52;
/** Rows rendered above / below the viewport (virtualization) and the distance at which the next chunk loads. */
const OVERSCAN = 12;
const LOAD_AHEAD = 30;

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
  /** Rendered in the hierarchy header corner (filter funnel). */
  filterSlot?: ReactNode;
  treeWidth: number;
  onTreeWidthChange(w: number): void;
  /** Drag Items rows by their grip (WORKER / ADMIN). `toIndex` = drop position among visible siblings without the row. */
  canReorder: boolean;
  onReorder(ref: RowRef, toIndex: number): void;
  /** Tasks whose optimistic change is still being saved. */
  savingIds?: ReadonlySet<string>;
  /** Lazy loading: more tasks exist on the server; `onNearEnd` fires when the user scrolls close to the last loaded row. */
  hasMore: boolean;
  loading: boolean;
  onNearEnd(): void;
  /** Changes when the filters change → scroll back to the top. */
  resetKey: string;
  /** First chunk loading (the page shows an overlay) — suppress the "no tasks" text meanwhile. */
  resetting?: boolean;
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

/** Callbacks handed to memoized rows through a stable object (rows never re-render because a handler changed). */
interface RowHandlers {
  open(task: ValidationTask): void;
  toggle(key: string): void;
  barDown(e: RPointerEvent, task: ValidationTask, m: DragMode): void;
  barUp(task: ValidationTask): void;
  hover(task: ValidationTask, x: number, y: number): void;
  gripDown(e: RPointerEvent<HTMLButtonElement>, i: number): void;
  gripKey(e: KeyboardEvent<HTMLButtonElement>, i: number): void;
}

export const GanttChart = forwardRef<GanttHandle, Props>(
  function GanttChart(props, ref) {
    const {
      rows,
      range,
      dayWidth: baseDw,
      mode,
      today,
      collapsed,
      editable,
      showInfo,
      onToggleInfo,
      filterSlot,
      treeWidth: TREE_W,
      onTreeWidthChange,
      canReorder,
      savingIds,
      hasMore,
      loading,
      onNearEnd,
      resetKey,
      resetting,
    } = props;
    const { t, i18n } = useTranslation();
    const scroller = useRef<HTMLDivElement>(null);
    const bodyRef = useRef<HTMLDivElement>(null);

    // ---- viewport: width (stretch the timeline to fill it) + visible row window (virtualization) ----
    const [view, setView] = useState({ w: 0, h: 0, top: 0 });
    useLayoutEffect(() => {
      const el = scroller.current;
      if (!el) return;
      const measure = () =>
        setView((v) =>
          v.w === el.clientWidth && v.h === el.clientHeight
            ? v
            : { ...v, w: el.clientWidth, h: el.clientHeight },
        );
      measure();
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);
    const frame = useRef(0);
    const onScroll = () => {
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        const top = scroller.current?.scrollTop ?? 0;
        // only re-render when the visible row window actually moves
        setView((v) =>
          Math.floor(v.top / ROW_H) === Math.floor(top / ROW_H)
            ? v
            : { ...v, top },
        );
      });
    };
    const winStart = Math.max(
      0,
      Math.floor((view.top - HEADER_H) / ROW_H) - OVERSCAN,
    );
    const winEnd = Math.min(
      rows.length,
      Math.ceil((view.top + view.h - HEADER_H) / ROW_H) + OVERSCAN,
    );

    // Fetch the next chunk when close to the last loaded row.
    useEffect(() => {
      if (
        hasMore &&
        !loading &&
        view.h > 0 &&
        winEnd >= rows.length - LOAD_AHEAD
      )
        onNearEnd();
    }, [hasMore, loading, view.h, winEnd, rows.length, onNearEnd]);

    // New filters → back to the top.
    useEffect(() => {
      if (scroller.current) scroller.current.scrollTop = 0;
    }, [resetKey]);

    const dw = Math.max(
      baseDw,
      view.w > TREE_W ? (view.w - TREE_W) / range.days : 0,
    );
    const width = range.days * dw;
    // Layout width of the sticky left panel = hierarchy column only. The Details drawer floats over the
    // timeline (does not push it); COVER = how much of the viewport is covered, for scroll maths.
    const LEFT = TREE_W;
    const COVER = TREE_W + (showInfo ? INFO_W : 0);
    const todayX = daysBetween(range.start, today) * dw;
    const header = useMemo(
      () => headerRows(range, mode, i18n.language, today),
      [range, mode, i18n.language, today],
    );

    const [drag, setDrag] = useState<Drag>();
    const [hover, setHover] = useState<{
      task: ValidationTask;
      x: number;
      y: number;
    }>();
    const [panning, setPanning] = useState(false);
    const [rowDrag, setRowDrag] = useState<{
      start: number;
      end: number;
      dy: number;
      lineY?: number;
    }>();

    // ---- hierarchy facts, computed once per data change (not per render / per row) ----
    const meta = useMemo(() => {
      const parent = rows.map((r) =>
        r.kind === "task"
          ? `t:${r.parentKey}`
          : `g:${r.node.key.slice(0, r.node.key.lastIndexOf("\u0001"))}`,
      );
      const siblings = new Map<string, number[]>();
      parent.forEach((p, i) =>
        siblings.set(p, [...(siblings.get(p) ?? []), i]),
      );
      const blockEnd = new Array<number>(rows.length);
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i];
        if (r.kind === "task") blockEnd[i] = i;
        else {
          let j = i + 1;
          while (
            j < rows.length &&
            !(
              rows[j].kind === "group" &&
              (rows[j] as Extract<GanttRow, { kind: "group" }>).node.level <=
                r.node.level
            )
          )
            j++;
          blockEnd[i] = j - 1;
        }
      }
      return { sibOf: (i: number) => siblings.get(parent[i]) ?? [i], blockEnd };
    }, [rows]);
    const refOf = (r: GanttRow): RowRef =>
      r.kind === "task"
        ? { kind: "task", id: r.task.id }
        : { kind: "group", key: r.node.key };

    // Latest values for the stable handlers below.
    const live = useRef({ props, drag, dw, rows, meta, rowDrag });
    live.current = { props, drag, dw, rows, meta, rowDrag };

    const handlers = useMemo<RowHandlers>(
      () => ({
        open: (task) => live.current.props.onOpen(task),
        toggle: (key) => live.current.props.onToggle(key),
        // bar drag / resize
        barDown: (e, task, m) => {
          if (!live.current.props.editable || e.button !== 0) return;
          e.stopPropagation();
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          setHover(undefined);
          setDrag({
            id: task.id,
            mode: m,
            originX: e.clientX,
            delta: 0,
            moved: false,
          });
        },
        barUp: (task) => {
          const d = live.current.drag;
          if (!d) return;
          setDrag(undefined);
          if (!d.moved) return live.current.props.onOpen(task);
          if (!d.delta) return;
          const [s, e] = previewDates(task, d);
          live.current.props.onDatesChange(task, s, e);
        },
        hover: (task, x, y) => {
          if (live.current.drag || live.current.rowDrag) return;
          setHover(x < 0 ? undefined : { task, x, y });
        },
        // row reorder: grab the grip, the row follows the pointer, a line shows the drop position
        gripDown: (e, i) => {
          const body = bodyRef.current;
          const el = scroller.current;
          if (!body || !el || e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          const { meta: m, rows: rs } = live.current;
          const sib = m.sibOf(i);
          const own = sib.indexOf(i);
          const end = m.blockEnd[i];
          const height = (end - i + 1) * ROW_H;
          const others = sib
            .filter((k) => k !== i)
            .map((k) => ({
              top: k * ROW_H,
              bottom: (m.blockEnd[k] + 1) * ROW_H,
            }));
          const startRel = e.clientY - body.getBoundingClientRect().top;
          let toIndex = own;
          const handle = e.currentTarget;
          handle.setPointerCapture(e.pointerId);
          setHover(undefined);
          setRowDrag({ start: i, end, dy: 0 });
          const move = (ev: PointerEvent) => {
            const box = el.getBoundingClientRect();
            if (ev.clientY < box.top + HEADER_H + 24)
              el.scrollTop -= 12; // auto-scroll near the edges
            else if (ev.clientY > box.bottom - 24) el.scrollTop += 12;
            const dy = ev.clientY - body.getBoundingClientRect().top - startRel;
            const center = i * ROW_H + dy + height / 2;
            toIndex = others.filter(
              (o) => (o.top + o.bottom) / 2 < center,
            ).length;
            const lineY =
              toIndex === own
                ? undefined
                : toIndex < others.length
                  ? others[toIndex].top
                  : others[others.length - 1].bottom;
            setRowDrag({ start: i, end, dy, lineY });
          };
          const up = () => {
            handle.removeEventListener("pointermove", move);
            handle.removeEventListener("pointerup", up);
            handle.removeEventListener("pointercancel", up);
            setRowDrag(undefined);
            if (toIndex !== own)
              live.current.props.onReorder(refOf(rs[i]), toIndex);
          };
          handle.addEventListener("pointermove", move);
          handle.addEventListener("pointerup", up);
          handle.addEventListener("pointercancel", up);
        },
        gripKey: (e, i) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          const sib = live.current.meta.sibOf(i);
          const own = sib.indexOf(i);
          const to = e.key === "ArrowUp" ? own - 1 : own + 1;
          if (to >= 0 && to < sib.length)
            live.current.props.onReorder(refOf(live.current.rows[i]), to);
        },
      }),
      [],
    );

    const onPointerMove = (e: RPointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.originX;
      const moved = drag.moved || Math.abs(dx) > 4; // threshold keeps clicks as clicks
      const delta = moved ? Math.round(dx / dw) : 0;
      if (moved !== drag.moved || delta !== drag.delta)
        setDrag({ ...drag, moved, delta });
    };

    /** Grab empty space and drag to scroll in any direction (mouse). Bars, buttons and handles keep their own behaviour. */
    const onPanStart = (e: RPointerEvent<HTMLDivElement>) => {
      const el = scroller.current;
      if (!el || e.button !== 0 || e.pointerType !== "mouse") return;
      if (
        (e.target as HTMLElement).closest(
          'button, a, input, textarea, select, [role="separator"]',
        )
      )
        return;
      e.preventDefault();
      const start = {
        x: e.clientX,
        y: e.clientY,
        left: el.scrollLeft,
        top: el.scrollTop,
      };
      setPanning(true);
      setHover(undefined);
      const move = (ev: PointerEvent) => {
        el.scrollLeft = start.left - (ev.clientX - start.x);
        el.scrollTop = start.top - (ev.clientY - start.y);
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        setPanning(false);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    };

    const scrollToToday = () => {
      const el = scroller.current;
      if (el)
        el.scrollTo({
          left: Math.max(
            0,
            todayX - (COVER - LEFT) - (el.clientWidth - COVER) / 3,
          ),
          behavior: "smooth",
        });
    };
    useImperativeHandle(ref, () => ({
      scrollToToday,
      scrollPeriod: (dir) =>
        scroller.current?.scrollBy({
          left: dir * (scroller.current.clientWidth - COVER) * 0.8,
          behavior: "smooth",
        }),
    }));

    // keep "today" in view when the scale changes
    useLayoutEffect(() => {
      const el = scroller.current;
      if (el)
        el.scrollLeft = Math.max(
          0,
          todayX - (COVER - LEFT) - (el.clientWidth - COVER) / 3,
        );
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dw, range.start]);

    const bg = [
      dw >= 6 &&
        // Sundays only (the range always starts on a Monday → day 7 of each week)
        `repeating-linear-gradient(to right, transparent 0 ${6 * dw}px, rgba(100,116,139,0.07) ${6 * dw}px ${7 * dw}px)`,
      mode === "day" &&
        `repeating-linear-gradient(to right, transparent 0 ${dw - 1}px, #eef0f3 ${dw - 1}px ${dw}px)`,
      mode === "week" &&
        `repeating-linear-gradient(to right, transparent 0 ${7 * dw - 1}px, #e6e9ee ${7 * dw - 1}px ${7 * dw}px)`,
    ]
      .filter(Boolean)
      .join(",");

    const gripPad = canReorder ? 12 : 0;
    const shared = {
      dw,
      width,
      leftW: LEFT,
      treeW: TREE_W,
      cover: COVER,
      showInfo,
      today,
      rangeStart: range.start,
      handlers,
    };

    return (
      <div
        ref={scroller}
        onScroll={onScroll}
        className={cn(
          "relative min-h-0 flex-1 cursor-grab overflow-auto rounded-lg border bg-card",
          (drag || panning) && "cursor-grabbing select-none",
        )}
        onPointerMove={onPointerMove}
        onPointerDown={onPanStart}
      >
        <div
          style={{ width: LEFT + width }}
          className="relative flex min-h-full flex-col"
        >
          {/* ONE shadow for the whole block (hierarchy + Details drawer, header to bottom) instead of one per row. */}
          <div className="pointer-events-none absolute inset-0 z-[45]" aria-hidden>
            <div
              className={cn("sticky left-0 h-full transition-[width] duration-200 ease-out", EDGE_SHADOW)}
              style={{ width: LEFT + (showInfo ? INFO_W : 0) }}
            />
          </div>
          {/* header */}
          <div
            className="sticky top-0 z-30 flex border-b bg-card"
            style={{ height: HEADER_H }}
          >
            <div
              className={cn(
                "sticky left-0 z-40 flex shrink-0 border-r bg-card text-xs font-medium text-muted-foreground",
                    )}
              style={{ width: LEFT }}
            >
              <InfoDrawer open={showInfo} className="bg-card">
                {INFO_COLS.map((c) => (
                  <div
                    key={c.key}
                    className="flex shrink-0 items-end border-l px-2 pb-1.5"
                    style={{ width: c.w }}
                  >
                    <TruncatedText
                      text={t(`fields.${c.key}`)}
                      lines={2}
                      className="leading-tight"
                    />
                  </div>
                ))}
              </InfoDrawer>
              <ResizeHandle
                width={TREE_W}
                onChange={onTreeWidthChange}
                label={t("gantt:resizePanel")}
              />
              <div
                className="flex shrink-0 items-end justify-between gap-2 px-3 pb-1.5"
                style={{ width: TREE_W }}
              >
                {filterSlot ?? <span />}
                <button
                  type="button"
                  onClick={onToggleInfo}
                  aria-pressed={showInfo}
                  title={showInfo ? t("gantt:hideInfo") : t("gantt:showInfo")}
                  className="inline-flex shrink-0 items-center gap-1 rounded border bg-card px-1.5 py-0.5 text-[11px] text-foreground hover:bg-accent"
                >
                  {showInfo ? (
                    <ChevronsLeft className="size-3" />
                  ) : (
                    <ChevronsRight className="size-3" />
                  )}
                  {t("gantt:info")}
                </button>
              </div>
            </div>
            <div className="relative" style={{ width }}>
              {header.top.map((s) => (
                <div
                  key={s.key}
                  className="absolute top-0 h-6 border-l px-2 pt-1 text-xs font-semibold whitespace-nowrap text-navy"
                  style={{ left: s.start * dw, width: s.days * dw }}
                >
                  <span className="sticky" style={{ left: COVER + 8 }}>
                    {s.label}
                  </span>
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
                  {s.sub && dw >= 24 && (
                    <span className="text-[9px] opacity-70">{s.sub}</span>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* body */}
          <div ref={bodyRef} className="relative flex flex-1 flex-col">
            {rowDrag?.lineY !== undefined && (
              <div
                className="pointer-events-none absolute right-0 left-0 z-40 h-0.5 -translate-y-1/2 bg-primary shadow-[0_0_0_2px_rgba(29,78,216,0.15)]"
                style={{ top: rowDrag.lineY }}
              />
            )}
            <div
              className="pointer-events-none absolute top-0 bottom-0"
              style={{ left: LEFT, width, backgroundImage: bg || undefined }}
            />
            {todayX >= 0 && todayX <= width && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-[5] w-0.5 bg-primary/70"
                style={{ left: LEFT + todayX + dw / 2 - 1 }}
              >
                <span className="absolute -top-0 left-1 rounded-sm bg-primary px-1 text-[10px] font-medium text-white">
                  {t("gantt:today")}
                </span>
              </div>
            )}

            {/* virtualized: spacer · visible rows · spacer */}
            <div style={{ height: winStart * ROW_H }} aria-hidden />
            {rows.slice(winStart, winEnd).map((r, k) => {
              const i = winStart + k;
              const lifted =
                !!rowDrag && i >= rowDrag.start && i <= rowDrag.end;
              const dy = lifted ? rowDrag!.dy : 0;
              return r.kind === "group" ? (
                <GroupRow
                  key={r.node.key}
                  node={r.node}
                  collapsed={collapsed.has(r.node.key)}
                  lifted={lifted}
                  dy={dy}
                  {...shared}
                />
              ) : (
                <TaskRow
                  key={r.task.id}
                  task={r.task}
                  index={i}
                  editable={editable}
                  saving={savingIds?.has(r.task.id) ?? false}
                  drag={drag?.id === r.task.id ? drag : undefined}
                  gripable={canReorder && meta.sibOf(i).length > 1}
                  gripPad={gripPad}
                  lifted={lifted}
                  liftStart={lifted && i === rowDrag!.start}
                  dy={dy}
                  {...shared}
                />
              );
            })}
            <div
              style={{ height: (rows.length - winEnd) * ROW_H }}
              aria-hidden
            />

            {loading && (
              <div
                className="flex border-b border-slate-100"
                style={{ height: ROW_H }}
                role="status"
              >
                <div
                  className={cn(
                    "sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r bg-card px-3 text-xs text-muted-foreground",
                            )}
                  style={{ width: LEFT }}
                >
                  <Loader2 className="size-3.5 animate-spin" />{" "}
                  {t("app.loading")}
                </div>
              </div>
            )}

            {/* Filler down to the bottom: the hierarchy column, Details drawer and timeline continue even with few / no rows. */}
            <div className="flex min-h-16 flex-1">
              <div
                className={cn(
                  "sticky left-0 z-10 shrink-0 border-r bg-card",
                        )}
                style={{ width: LEFT }}
              >
                <InfoDrawer open={showInfo} className="bg-card">
                  <div className="h-full" style={{ width: INFO_W }} />
                </InfoDrawer>
              </div>
              <div className="relative" style={{ width }}>
                {!rows.length && !loading && !resetting && (
                  <span
                    className="sticky top-0 inline-block pt-16 text-sm text-muted-foreground"
                    style={{ left: COVER + 24 }}
                  >
                    {t("empty.noTasks")}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
        {hover && !drag && !rowDrag && <HoverCard {...hover} today={today} />}
      </div>
    );
  },
);

function previewDates(
  task: ValidationTask,
  d: Pick<Drag, "mode" | "delta">,
): [string, string] {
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

interface Shared {
  dw: number;
  width: number;
  leftW: number;
  treeW: number;
  cover: number;
  showInfo: boolean;
  today: string;
  rangeStart: string;
  handlers: RowHandlers;
}

const liftStyle = (lifted: boolean, dy: number) =>
  lifted ? { transform: `translateY(${dy}px)` } : undefined;

const GroupRow = memo(function GroupRow({
  node: n,
  collapsed,
  lifted,
  dy,
  width,
  leftW,
  treeW,
  showInfo,
  handlers,
}: Shared & {
  node: GroupNode;
  collapsed: boolean;
  lifted: boolean;
  dy: number;
}) {
  const level = n.level;
  return (
    <div
      className={cn(
        "group/row flex border-b",
        LEVEL_BG[level],
        LEVEL_HOVER[level],
        level === 0
          ? "border-blue-200"
          : level === 1
            ? "border-teal-100"
            : "border-amber-100",
        lifted && "relative z-30 opacity-95",
      )}
      style={{ height: ROW_H, ...liftStyle(lifted, dy) }}
    >
      <div
        className={cn(
          "sticky left-0 z-10 flex shrink-0 border-r",
          LEVEL_BG[level],
          LEVEL_HOVER[level],
        )}
        style={{ width: leftW }}
      >
        <div className="relative flex shrink-0" style={{ width: treeW }}>
          <button
            className={cn(
              "flex min-w-0 flex-1 items-center gap-1.5 pr-3 text-left text-[13px]",
              level === 0 && "font-semibold text-navy",
              level === 1 && "font-medium",
              level === 2 && "text-muted-foreground",
            )}
            style={{ paddingLeft: 8 + level * 16 }}
            onClick={() => handlers.toggle(n.key)}
            aria-expanded={!collapsed}
          >
            {collapsed ? (
              <ChevronRight className="size-3.5 shrink-0" />
            ) : (
              <ChevronDown className="size-3.5 shrink-0" />
            )}
            <span className="truncate whitespace-pre">{n.label}</span>
            <span className="ml-auto shrink-0 rounded bg-slate-200/70 px-1.5 text-[10px] font-medium text-slate-600 tabular-nums">
              {n.count}
            </span>
          </button>
        </div>
        <InfoDrawer
          open={showInfo}
          className={cn(LEVEL_BG[level], LEVEL_HOVER[level])}
        >
          <InfoCells />
        </InfoDrawer>
      </div>
      <div style={{ width }} />
    </div>
  );
});

const TaskRow = memo(function TaskRow(
  p: Shared & {
    task: ValidationTask;
    index: number;
    editable: boolean;
    saving: boolean;
    drag?: Drag;
    gripable: boolean;
    gripPad: number;
    lifted: boolean;
    liftStart: boolean;
    dy: number;
  },
) {
  const { t } = useTranslation();
  const {
    task,
    index,
    handlers,
    width,
    leftW,
    treeW,
    showInfo,
    today,
    gripPad,
  } = p;
  return (
    <div
      className={cn(
        "group/row flex border-b border-slate-100",
        p.lifted && "relative z-30 opacity-95",
        p.liftStart && "shadow-lg",
      )}
      style={{ height: ROW_H, ...liftStyle(p.lifted, p.dy) }}
    >
      <div
        className={cn(
          "sticky left-0 z-10 flex shrink-0 border-r bg-card",
          TASK_HOVER,
        )}
        style={{ width: leftW }}
      >
        <div className="relative flex shrink-0" style={{ width: treeW }}>
          <button
            className="flex min-w-0 flex-1 items-center gap-2 pr-3 text-left text-[13px]"
            style={{ paddingLeft: 12 + gripPad + 3 * 16 - 40 }} // 40 = type badge (w-8) + gap, so the dot / name stay put
            onClick={() => handlers.open(task)}
          >
            <span
              className={cn(
                "w-8 shrink-0 rounded text-center text-[10px] font-medium",
                task.type === "Run"
                  ? "bg-violet-100 text-violet-700"
                  : "bg-sky-100 text-sky-700",
              )}
            >
              {task.type}
            </span>
            <StatusDot task={task} today={today} />
            <span className="truncate font-medium">{task.items}</span>
            {!showInfo && (
              <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                {task.documentOwner ?? ""}
              </span>
            )}
          </button>
          {p.gripable && (
            <button
              type="button"
              aria-label={t("gantt:dragRow")}
              title={t("gantt:dragRow")}
              onPointerDown={(e) => handlers.gripDown(e, index)}
              onKeyDown={(e) => handlers.gripKey(e, index)}
              className="absolute top-1/2 left-0.5 z-10 flex h-6 w-4 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/50 hover:bg-black/5 hover:text-foreground active:cursor-grabbing"
            >
              <GripVertical className="size-3.5" />
            </button>
          )}
        </div>
        <InfoDrawer open={showInfo} className={cn("bg-card", TASK_HOVER)}>
          <InfoCells task={task} />
        </InfoDrawer>
      </div>
      <div
        className={cn("relative", "group-hover/row:bg-accent/60")}
        style={{ width }}
      >
        <TaskBar {...p} />
      </div>
    </div>
  );
});

function TaskBar({
  task,
  today,
  rangeStart,
  dw,
  drag,
  editable,
  saving,
  cover,
  handlers,
}: Shared & {
  task: ValidationTask;
  drag?: Drag;
  editable: boolean;
  saving: boolean;
}) {
  const { t, i18n } = useTranslation();
  if (!task.mustStart && !task.mustCompleted)
    return (
      <span
        className="sticky top-0 inline-flex h-full items-center text-[11px] text-muted-foreground italic"
        style={{ left: cover + 12 }}
      >
        {task.source?.cells.mustStart?.text
          ? `“${task.source.cells.mustStart.text}” · `
          : ""}
        {t("gantt:noDates")}
      </span>
    );
  const idx = (iso: string) => daysBetween(rangeStart, iso);
  const [s, e] = drag
    ? previewDates(task, drag)
    : [
        task.mustStart ?? task.mustCompleted!,
        task.mustCompleted ?? task.mustStart!,
      ];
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
          saving && "animate-pulse ring-2 ring-primary/40",
        )}
        aria-busy={saving || undefined}
        style={{ left, width: w }}
        onClick={(ev) => (!editable || ev.detail === 0) && handlers.open(task)}
        onPointerDown={(ev) => handlers.barDown(ev, task, "move")}
        onPointerUp={() => handlers.barUp(task)}
        onMouseEnter={(ev) => handlers.hover(task, ev.clientX, ev.clientY)}
        onMouseLeave={() => handlers.hover(task, -1, -1)}
      >
        {editable && w >= 16 && (
          <span
            className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-black/10 opacity-0 group-hover:opacity-100"
            onPointerDown={(ev) => handlers.barDown(ev, task, "start")}
          />
        )}
        {w >= 22 &&
          (saving ? (
            <Loader2 className="size-3 shrink-0 animate-spin" aria-hidden />
          ) : (
            <Icon className="size-3 shrink-0" aria-hidden />
          ))}
        {showLabel && <span className="truncate">{task.items}</span>}
        {editable && w >= 40 && (
          <GripVertical
            className="ml-auto size-3 shrink-0 opacity-0 group-hover:opacity-60"
            aria-hidden
          />
        )}
        {task.type === "Doc" && c.total > 0 && (
          <span className="absolute right-0 bottom-0 left-0 h-[3px] bg-black/10">
            <span
              className="block h-full bg-white/80"
              style={{ width: `${(c.APPROVED / c.total) * 100}%` }}
            />
          </span>
        )}
        {editable && w >= 16 && (
          <span
            className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-black/10 opacity-0 group-hover:opacity-100"
            onPointerDown={(ev) => handlers.barDown(ev, task, "end")}
          />
        )}
      </button>
      {!showLabel && (
        <span
          className="pointer-events-none absolute top-0 flex h-full items-center pl-1.5 text-[11px] whitespace-nowrap text-muted-foreground"
          style={{ left: left + w }}
        >
          {task.items}
        </span>
      )}
      {drag?.moved && (
        <span
          className="pointer-events-none absolute -top-0.5 z-20 rounded bg-navy px-1.5 py-0.5 text-[10px] whitespace-nowrap text-white shadow"
          style={{ left: left + w + 6 }}
        >
          {fmtDate(s, i18n.language)} → {fmtDate(e, i18n.language)}
        </span>
      )}
    </>
  );
}

/** Drag the left panel's right edge to resize the hierarchy column; arrow keys work too. */
function ResizeHandle({
  width,
  onChange,
  label,
}: {
  width: number;
  onChange(w: number): void;
  label: string;
}) {
  const clamp = (w: number) =>
    Math.min(TREE_W_MAX, Math.max(TREE_W_MIN, Math.round(w)));
  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) =>
      onChange(clamp(startW + ev.clientX - startX));
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    document.body.style.cursor = "col-resize";
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={TREE_W_MIN}
      aria-valuemax={TREE_W_MAX}
      tabIndex={0}
      title={label}
      onPointerDown={onPointerDown}
      onDoubleClick={() => onChange(TREE_W_DEFAULT)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onChange(clamp(width - 16));
        if (e.key === "ArrowRight") onChange(clamp(width + 16));
      }}
      className="absolute top-0 -right-1 z-50 h-full w-2 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:bg-primary after:opacity-0 hover:after:opacity-60 focus-visible:after:opacity-100"
    />
  );
}

/**
 * Details columns as a drawer that slides out from behind the hierarchy column and floats over the
 * timeline (each row renders its slice; they move together). Closed = clipped away, not clickable.
 */
function InfoDrawer({
  open,
  className,
  children,
}: {
  open: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      aria-hidden={!open}
      className="pointer-events-none absolute top-0 left-full z-20 h-full overflow-hidden"
      style={{ width: INFO_W + 14 }}
    >
      <div
        className={cn(
          "flex h-full border-r transition-[transform,opacity] duration-200 ease-out will-change-transform",
          className,
          open
            ? "pointer-events-auto translate-x-0 opacity-100"
            : "-translate-x-full opacity-0",
        )}
        style={{ width: INFO_W }}
      >
        {children}
      </div>
    </div>
  );
}

/** Documents / dates / owner beside the hierarchy. Group rows stay empty — only tasks carry info. */
function InfoCells({ task }: { task?: ValidationTask }) {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  return (
    <>
      {INFO_COLS.map((c) => {
        let content: ReactNode = null;
        if (c.key === "documents" || c.key === "documentOwner") {
          const v = task?.[c.key];
          if (v)
            content = (
              <TruncatedText
                text={v}
                className={
                  c.key === "documents" ? "font-mono text-[11px]" : undefined
                }
              />
            );
        } else {
          const v = task?.[c.key];
          const src = task?.source?.cells[c.key]?.text;
          content = v ? (
            <span className="tabular-nums">{fmtDate(v, lang)}</span>
          ) : src ? (
            <span className="text-muted-foreground italic">{src}</span>
          ) : null;
        }
        return (
          <div
            key={c.key}
            className="flex min-w-0 shrink-0 items-center border-l border-slate-100 px-2 text-xs"
            style={{ width: c.w }}
          >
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
  return (
    <Icon
      className="size-3.5 shrink-0"
      style={{ color: STATUS_META[s].color }}
      aria-label={t(`status.${s}`)}
    />
  );
}

function HoverCard({
  task,
  x,
  y,
  today,
}: {
  task: ValidationTask;
  x: number;
  y: number;
  today: string;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const s = displayStatus(task, today);
  const c = approvalCounts(task);
  const left = Math.min(x + 14, window.innerWidth - 300);
  const top = Math.min(y + 14, window.innerHeight - 200);
  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 w-72 rounded-md border bg-popover p-3 text-xs shadow-lg"
      style={{ left, top }}
    >
      <p className="text-sm font-semibold text-navy">{task.items}</p>
      <p className="mb-2 text-muted-foreground whitespace-pre">
        {task.family} · {task.lines} · {task.process}
      </p>
      <dl className="grid grid-cols-[110px_1fr] gap-y-1">
        <dt className="text-muted-foreground">{t("fields.status")}</dt>
        <dd className="font-medium" style={{ color: STATUS_META[s].color }}>
          {t(`status.${s}`)}
        </dd>
        <dt className="text-muted-foreground">{t("fields.mustStart")}</dt>
        <dd>{fmtDate(task.mustStart, lang) || "—"}</dd>
        <dt className="text-muted-foreground">{t("fields.mustCompleted")}</dt>
        <dd>{fmtDate(task.mustCompleted, lang) || "—"}</dd>
        <dt className="text-muted-foreground">{t("fields.documentOwner")}</dt>
        <dd>{task.documentOwner || "—"}</dd>
        <dt className="text-muted-foreground">{t("fields.documents")}</dt>
        <dd className="font-mono">{task.documents || "—"}</dd>
        <dt className="text-muted-foreground">{t("fields.approval")}</dt>
        <dd>
          {c.APPROVED}/{c.total} {t("approval.APPROVED").toLowerCase()}
        </dd>
      </dl>
    </div>
  );
}
