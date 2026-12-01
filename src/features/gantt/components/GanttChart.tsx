import { TypeBadge } from "@/components/common/TaskBadges";
import { toast } from "sonner";
import { DonePill, TaskStatusBadge } from "@/components/common/StatusBadge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as RPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  Flag,
  GripVertical,
  Hourglass,
  Loader2,
  Pencil,
  Plus,
  Send,
  Trash2,
  X,
} from "lucide-react";
import type { DateField, ValidationTask } from "@/types";
import { STATUS_META } from "@/lib/statusMeta";
import { approvalCounts } from "@/lib/taskLogic";
import { daysBetween, fmtDate, fromIso, isIsoDate, shiftIso } from "@/lib/dates";
import { dateDraftError, type DateDraftError } from "@/lib/dateDraft";
import type { GanttMark } from "@/services/data/taskService";
import { cn } from "@/lib/utils";
import { TruncatedText } from "@/components/common/TruncatedText";
import { InputTip } from "@/components/common/InputTip";
import { ResizeHandle } from "@/components/common/ResizeHandle";
import { useEditLock } from "@/hooks/useEditLock";
import { storageService } from "@/services/data/storageService";
import { useAuth } from "@/app/providers/AuthProvider";
import { useAppData } from "@/app/providers/AppDataProvider";
import { SubmitDialog } from "@/features/validation-tasks/components/TaskFormDialog";
import { ApprovalActionDialog } from "@/features/approvals/ApprovalActionDialog";
import { WORKFLOW } from "@/lib/workflow";
import { approverOf, documentsLocked, runDone } from "@/lib/taskLogic";
import { toInput } from "@/features/validation-tasks/TaskUIProvider";
import {
  headerRows,
  type GanttRow,
  type GroupNode,
  type Range,
  type RowRef,
  type ViewMode,
} from "../utils/timeline";

export const TREE_W_DEFAULT = 300;
export const TREE_W_MIN = 120;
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
/** Info columns beside the hierarchy — same set as the Validation Tasks table. */
type InfoCol = (
  | {
      key: PathField | "documents" | DateField | "documentOwner" | "status";
      w: number;
    }
  | { key: "approver"; name: string; w: number }
) & { def?: number }; // def = default width (double-click on a border resets to it)
/** Every column border drags; narrow enough to truncate (the cell then shows a tooltip). */
const COL_MIN = 28;
const COL_MAX = 400;
const COL_W_KEY = "gantt.colWidths";
const DRAWER_W_KEY = "gantt.drawerWidth";
type PathField = "family" | "lines" | "process";
/** List view only (no group rows to show the path): Family / Lines / Process as cells, edited in place. */
const PATH_COLS: InfoCol[] = [
  { key: "family", w: 110 },
  { key: "lines", w: 100 },
  { key: "process", w: 110 },
];
/** Always shown next to the hierarchy (and edited inline from the row menu). */
const FIXED_COLS: InfoCol[] = [
  { key: "documents", w: 112 },
  { key: "mustStart", w: 112 },
  { key: "mustCompleted", w: 112 },
];
/** The rest sits in the collapsible Details drawer (toggle in the header corner), approvers + status appended. */
const DRAWER_COLS: InfoCol[] = [
  { key: "documentOwner", w: 88 },
  { key: "documentSubmission", w: 80 },
];
const APPROVER_W = 48;
const STATUS_W = 96;
/** A row's two planned-date cells while being picked (saved once complete). Rules: src/lib/dateDraft.ts. */
interface DatePair {
  mustStart: string;
  mustCompleted: string;
}
const ROW_H = 34;
const HEADER_H = 52;
/** Rows rendered above / below the viewport (virtualization) and the distance at which the next chunk loads. */
const OVERSCAN = 12;
const LOAD_AHEAD = 30;

export interface GanttHandle {
  scrollToToday(): void;
  scrollPeriod(dir: -1 | 1): void;
  /** Scroll to an important date and make its red line pulse for a moment. */
  focusMark(mark: GanttMark): void;
  /** Scroll to a loaded task (row + bar) and highlight it; false if it isn't among the rows. */
  focusTask(id: string): boolean;
}

interface Props {
  rows: GanttRow[];
  range: Range;
  dayWidth: number;
  mode: ViewMode;
  /** the user's first weekday (week columns / numbers) */
  weekStart: 0 | 1 | 6;
  today: string;
  collapsed: Set<string>;
  /** may this task's bar be dragged / resized / edited inline (its owner before submit, or an admin) */
  canEdit(task: ValidationTask): boolean;
  canDelete(task: ValidationTask): boolean;
  /** Approver columns of the Details drawer (server, in order). */
  approverColumns: string[];
  /** Important dates → red lines (a task's own marks: also drawn over its bar); `onMarkClick` (if allowed) makes their chip clickable (remove). */
  marks: GanttMark[];
  onMarkClick?(mark: GanttMark): void;
  /** Context menu → Critical: mark a date on this task (shown when set). */
  onMarkTask?(task: ValidationTask): void;
  showInfo: boolean;
  onShowInfoChange(open: boolean): void;
  /** "+ Add task" on a Family / Lines / Process row (shown on hover when set) → create with that path filled in. */
  onAddTask?(prefill: {
    family: string;
    lines?: string;
    process?: string;
  }): void;
  /** Rendered in the hierarchy header corner (filter funnel). */
  filterSlot?: ReactNode;
  treeWidth: number;
  onTreeWidthChange(w: number): void;
  /** List view: tasks only (no group rows) → no indent, the Family › Lines › Process path shown beside the name. */
  flat?: boolean;
  /** Drag Items rows by their grip (WORKER / ADMIN). `toIndex` = drop position among visible siblings without the row. */
  canReorder: boolean;
  onReorder(ref: RowRef, toIndex: number): void;
  /** A task dropped next to a task of ANOTHER Process → move it into that group (caller confirms). */
  onMoveTask(
    task: ValidationTask,
    target: ValidationTask,
    position: "before" | "after",
  ): void;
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
  /** Context menu → View details / Delete (confirm is the caller's). */
  onOpen(task: ValidationTask): void;
  onDelete(task: ValidationTask): void;
  /** Context menu → Edit: the full edit form (modal). */
  onEdit(task: ValidationTask): void;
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
  toggle(key: string): void;
  add(groupKey: string): void;
  /** left click on a task name → scroll the timeline to its bar */
  focus(task: ValidationTask, top?: number): void;
  menu(task: ValidationTask, x: number, y: number): void;
  /** a date cell picked a valid, complete pair → save it (same path as dragging the bar) */
  dates(task: ValidationTask, start: string, end: string): void;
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
      canEdit,
      canDelete,
      approverColumns,
      marks,
      showInfo,
      onShowInfoChange,
      filterSlot,
      treeWidth: TREE_W,
      onTreeWidthChange,
      canReorder,
      flat = false,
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
    const tbar = useRef<HTMLDivElement>(null); // timeline scrollbar (synced with the chart's scrollLeft)
    const ibar = useRef<HTMLDivElement>(null); // Details scrollbar (shown while the drawer is partly covered)
    // The chart (overflow-x hidden) owns scrollLeft; the bar mirrors it. barX = the value the BAR last pushed into
    // the chart: the chart's echo of it must not be written back, or it fights a bar that is still moving (drag).
    // mirrorX = the value the CHART last pushed into the bar: the bar's (late, async) echo of it is ignored too —
    // during an animation the chart has moved on by then, and treating the echo as a user scroll stopped it.
    const barX = useRef<number | null>(null);
    const mirrorX = useRef<number | null>(null);
    const onBarScroll = (x: number) => {
      const el = scroller.current;
      if (mirrorX.current !== null && Math.abs(x - mirrorX.current) <= 1)
        return;
      mirrorX.current = null;
      if (!el || Math.abs(el.scrollLeft - x) <= 1) return;
      cancelAnimationFrame(anim.current); // the user took over
      barX.current = x;
      el.scrollLeft = x;
    };
    /** Smooth horizontal scroll of the chart, by hand (browser smooth scrolling is unreliable on overflow hidden). */
    const anim = useRef(0);
    // `top` (optional) animates the vertical scroll in the SAME frames: a separate native smooth scrollTo({top})
    // pins scrollLeft to its starting value every frame and undid the horizontal move (focus after create).
    const smoothX = (to: number, top?: number) => {
      const el = scroller.current;
      if (!el) return;
      cancelAnimationFrame(anim.current);
      const from = el.scrollLeft;
      const d =
        Math.min(Math.max(0, to), el.scrollWidth - el.clientWidth) - from;
      const fromY = el.scrollTop;
      const dy =
        top === undefined
          ? 0
          : Math.min(Math.max(0, top), el.scrollHeight - el.clientHeight) -
            fromY;
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / 300);
        const e = 1 - (1 - k) ** 3; // ease-out
        el.scrollLeft = from + d * e;
        if (dy) el.scrollTop = fromY + dy * e;
        if (k < 1) anim.current = requestAnimationFrame(step);
      };
      anim.current = requestAnimationFrame(step);
    };
    useEffect(() => () => cancelAnimationFrame(anim.current), []);
    const onScroll = () => {
      const el = scroller.current;
      if (el && tbar.current) {
        const echo =
          barX.current !== null && Math.abs(el.scrollLeft - barX.current) <= 1;
        barX.current = null;
        if (!echo && Math.abs(tbar.current.scrollLeft - el.scrollLeft) > 1) {
          mirrorX.current = el.scrollLeft;
          tbar.current.scrollLeft = el.scrollLeft;
        }
      }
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
    // user-set column widths (by column id), remembered in this browser
    const [colW, setColW] = useState<Record<string, number>>(
      () => storageService.get<Record<string, number>>(COL_W_KEY) ?? {},
    );
    const resizeCol = (id: string, w: number) =>
      setColW((m) => {
        const n = { ...m, [id]: w };
        storageService.set(COL_W_KEY, n);
        return n;
      });
    const fixedCols = useMemo(
      () =>
        [...(flat ? PATH_COLS : []), ...FIXED_COLS].map((c) => ({
          ...c,
          def: c.w,
          w: colW[colId(c)] ?? c.w,
        })),
      [colW, flat],
    );
    const fixedW = fixedCols.reduce((n, c) => n + c.w, 0);
    const cols = useMemo<InfoCol[]>(
      () =>
        [
          ...DRAWER_COLS,
          ...approverColumns.map((name) => ({
            key: "approver" as const,
            name,
            w: APPROVER_W,
          })),
          { key: "status" as const, w: STATUS_W },
        ].map((c) => ({ ...c, def: c.w, w: colW[colId(c)] ?? c.w })),
      [approverColumns, colW],
    );
    const infoW = cols.reduce((n, c) => n + c.w, 0);
    // Sticky left panel = hierarchy column + fixed columns + (open) Details drawer. The drawer PUSHES the
    // timeline, so every date stays reachable by scrolling (floating over it hid the first ~infoW px for good).
    // Details drawer width actually shown: dragged by the panel's outer edge (null = all columns), 0 when closed
    const [drawerW, setDrawerWState] = useState<number | null>(
      () => storageService.get<number>(DRAWER_W_KEY) ?? null,
    );
    const setDrawerW = (w: number | null) => {
      setDrawerWState(w);
      if (w === null) storageService.remove(DRAWER_W_KEY);
      else storageService.set(DRAWER_W_KEY, w);
    };
    const shownW = showInfo ? Math.min(drawerW ?? infoW, infoW) : 0;
    // how far the partly covered Details columns are scrolled (their own bar under them)
    const [infoScroll, setInfoScroll] = useState(0);
    const infoBar = showInfo && shownW > 0 && shownW < infoW;
    const infoOffset = infoBar ? Math.min(infoScroll, infoW - shownW) : 0;
    // a (re)mounted Details bar starts where the columns already are
    useLayoutEffect(() => {
      if (ibar.current) ibar.current.scrollLeft = infoOffset;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [infoBar]);
    const COVER = TREE_W + fixedW + shownW;
    const LEFT = COVER;
    const todayX = daysBetween(range.start, today) * dw;
    const header = useMemo(
      () => headerRows(range, mode, i18n.language, today, props.weekStart),
      [range, mode, i18n.language, today, props.weekStart],
    );

    const [drag, setDrag] = useState<Drag>();
    const [hover, setHover] = useState<{
      task: ValidationTask;
      x: number;
      y: number;
    }>();
    const [panning, setPanning] = useState(false);
    const panMoved = useRef(false); // the click that ends a drag-to-scroll must not jump to a bar
    const [menu, setMenu] = useState<{
      task: ValidationTask;
      x: number;
      y: number;
    }>();
    const [flashId, setFlashId] = useState<string>();
    const [flashMark, setFlashMark] = useState<number>();
    const markTimer = useRef(0);
    useEffect(() => () => clearTimeout(markTimer.current), []);
    const flashTimer = useRef(0);
    useEffect(() => () => clearTimeout(flashTimer.current), []);
    const [rowDrag, setRowDrag] = useState<{
      start: number;
      end: number;
      dy: number;
      lineY?: number;
      /** drop into another Process: allowed (this user may edit the task) / not */
      tone?: "move" | "deny";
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
    const live = useRef({
      props,
      drag,
      dw,
      rows,
      meta,
      rowDrag,
      cover: COVER,
      t,
      infoW,
      drawerX: TREE_W + fixedW,
    });
    live.current = {
      props,
      drag,
      dw,
      rows,
      meta,
      rowDrag,
      cover: COVER,
      t,
      infoW,
      drawerX: TREE_W + fixedW,
    };

    // Horizontal wheel / shift+wheel (the chart has no native x-scroll): over the Details columns → scroll them,
    // over the timeline → scroll it. Non-passive so shift+wheel doesn't also scroll vertically.
    useEffect(() => {
      const el = scroller.current;
      if (!el) return;
      const onWheel = (e: WheelEvent) => {
        const dx = e.deltaX || (e.shiftKey ? e.deltaY : 0);
        if (!dx) return;
        e.preventDefault();
        const x = e.clientX - el.getBoundingClientRect().left;
        const { cover, drawerX } = live.current;
        if (x >= cover) el.scrollLeft += dx;
        else if (x >= drawerX && ibar.current) ibar.current.scrollLeft += dx;
      };
      el.addEventListener("wheel", onWheel, { passive: false });
      return () => el.removeEventListener("wheel", onWheel);
    }, []);

    const handlers = useMemo<RowHandlers>(
      () => ({
        toggle: (key) => live.current.props.onToggle(key),
        // group key = "FamilyLinesProcess" → the path as create-form prefill
        add: (key) => {
          const [family, lines, process] = key.split("").slice(1);
          // only the levels this row has (an undefined key would blank the form's default "")
          live.current.props.onAddTask?.({
            family,
            ...(lines !== undefined && { lines }),
            ...(process !== undefined && { process }),
          });
        },
        focus: (task, top) => {
          if (panMoved.current) return;
          setFlashId(task.id);
          clearTimeout(flashTimer.current);
          flashTimer.current = window.setTimeout(
            () => setFlashId(undefined),
            1500,
          );
          const el = scroller.current;
          if (!el) return;
          const start = task.mustStart ?? task.mustCompleted;
          // no dates: only the vertical move (if asked) — the row still lights up
          if (!start)
            return top === undefined ? undefined : smoothX(el.scrollLeft, top);
          const { dw: w, cover, props: p } = live.current; // panel = cover (the drawer pushes the timeline)
          const x = daysBetween(p.range.start, start) * w;
          // same placement as "Today": bar start at ~1/3 of the visible timeline
          smoothX(x - (el.clientWidth - cover) / 3, top);
        },
        menu: (task, x, y) => {
          setHover(undefined);
          setMenu({ task, x, y });
        },
        dates: (task, start, end) =>
          live.current.props.onDatesChange(task, start, end),
        // bar drag / resize
        barDown: (e, task, m) => {
          if (!live.current.props.canEdit(task) || e.button !== 0) return;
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
          if (!d.moved || !d.delta) return;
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
          // a task may also land next to a task of ANOTHER Process (any Lines / Family): it moves into that group
          const r0 = rs[i];
          const targets =
            r0.kind === "task"
              ? rs.flatMap((r, k) =>
                  r.kind === "task" && k !== i
                    ? [{ k, task: r.task, parentKey: r.parentKey }]
                    : [],
                )
              : [];
          let cross:
            | {
                target: ValidationTask;
                position: "before" | "after";
                allowed: boolean;
              }
            | undefined;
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
            // the task row nearest to the dragged row's centre decides the group
            let near: (typeof targets)[number] | undefined;
            for (const c of targets)
              if (
                !near ||
                Math.abs(c.k * ROW_H + ROW_H / 2 - center) <
                  Math.abs(near.k * ROW_H + ROW_H / 2 - center)
              )
                near = c;
            if (r0.kind === "task" && near && near.parentKey !== r0.parentKey) {
              const before = center < near.k * ROW_H + ROW_H / 2;
              const allowed = live.current.props.canEdit(r0.task); // changing Family / Lines / Process = an edit
              cross = {
                target: near.task,
                position: before ? "before" : "after",
                allowed,
              };
              toIndex = own;
              setRowDrag({
                start: i,
                end,
                dy,
                lineY: (before ? near.k : near.k + 1) * ROW_H,
                tone: allowed ? "move" : "deny",
              });
              return;
            }
            cross = undefined;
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
            if (cross) {
              if (cross.allowed && r0.kind === "task")
                live.current.props.onMoveTask(
                  r0.task,
                  cross.target,
                  cross.position,
                );
              else if (!cross.allowed)
                toast.error(live.current.t("gantt:moveGroup.denied"));
            } else if (toIndex !== own)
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

    const colHandle = (
      c: InfoCol,
      className?: string,
      children?: ReactNode,
    ) => (
      <ResizeHandle
        width={c.w}
        min={COL_MIN}
        max={COL_MAX}
        def={c.def ?? c.w}
        onChange={(w) => resizeCol(colId(c), w)}
        label={t("gantt:resizeColumn")}
        className={className}
      >
        {children}
      </ResizeHandle>
    );
    // every mark is a full-height line (under the bars); a task's own marks are drawn again OVER its bar (TaskRow)
    const taskMarks = useMemo(() => {
      const map = new Map<string, GanttMark[]>();
      for (const m of marks)
        if (m.taskId) map.set(m.taskId, [...(map.get(m.taskId) ?? []), m]);
      return map;
    }, [marks]);
    // Red-line chips: lines close together would overlap their labels → stack them in lanes (greedy, by date).
    const markText = (m: GanttMark) =>
      `${fmtDate(m.date, i18n.language)}${m.label ? ` · ${m.label}` : ""}`;
    // same day as Today → nudge right so both lines show side by side
    const markLeft = (m: GanttMark, x: number) =>
      LEFT + x + dw / 2 - 1 + (m.date === today ? 4 : 0);
    const markLanes = useMemo(() => {
      const ends: number[] = []; // right edge of the last chip in each lane
      const lane = new Map<number, number>();
      for (const m of [...marks].sort((a, b) => a.date.localeCompare(b.date))) {
        const x = daysBetween(range.start, m.date) * dw + dw / 2 + 4; // chip starts just right of its line
        const w = Math.min(192, 10 + markText(m).length * 5.8); // ≈ 10px text; capped like max-w-48
        let i = ends.findIndex((end) => end + 10 <= x);
        if (i < 0) i = ends.push(0) - 1;
        ends[i] = x + w;
        lane.set(m.id, i);
      }
      return lane;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- markText only reads i18n.language
    }, [marks, range.start, dw, i18n.language]);

    const headCell = (c: InfoCol) => (
      <div
        key={colId(c)}
        className={cn(
          "relative flex shrink-0 items-end border-l px-1.5 pb-1.5 text-[11px]",
          c.key === "approver" && "justify-center px-0.5",
        )}
        style={{ width: c.w }}
      >
        <TruncatedText
          text={c.key === "approver" ? c.name : t(`fields.${c.key}`)}
          lines={2}
          className="leading-tight"
        />
        {colHandle(c)}
      </div>
    );
    // Outer edge = how much of the Details drawer shows: drag in → its columns are covered one by one from the
    // right, all the way in → closed; drag out (also from closed) → revealed again. Live values: called per move.
    const revealDetails = (w: number) => {
      const full = live.current.infoW;
      if (w < 12) {
        onShowInfoChange(false);
        setDrawerW(null); // next open = all columns
        return;
      }
      onShowInfoChange(true);
      setDrawerW(w >= full - 4 ? null : w);
    };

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
      panMoved.current = false; // every press starts fresh (buttons / cells skip the pan below but still click)
      const el = scroller.current;
      if (!el || e.button !== 0 || e.pointerType !== "mouse") return;
      if (
        (e.target as HTMLElement).closest(
          'button, a, input, textarea, select, [role="separator"]',
        )
      )
        return;
      e.preventDefault(); // (no text selection while panning — but this also stops the browser moving focus, so:)
      // a press on the timeline / empty space still means "leave the cell": an in-cell input (Documents, a date)
      // loses focus as with any outside click. (Unsaved edits never get here: the edit lock swallows the press.)
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.matches("input, textarea, select")) active.blur();
      const start = {
        x: e.clientX,
        y: e.clientY,
        left: el.scrollLeft,
        top: el.scrollTop,
      };
      setPanning(true);
      setHover(undefined);
      const move = (ev: PointerEvent) => {
        if (Math.abs(ev.clientX - start.x) + Math.abs(ev.clientY - start.y) > 4)
          panMoved.current = true;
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
      if (el) smoothX(todayX - (COVER - LEFT) - (el.clientWidth - COVER) / 3);
    };
    useImperativeHandle(ref, () => ({
      scrollToToday,
      focusTask: (id) => {
        const el = scroller.current;
        const i = rows.findIndex((r) => r.kind === "task" && r.task.id === id);
        if (!el || i < 0) return false;
        panMoved.current = false;
        // row to ~1/3 from the top AND timeline to its bar, in one animation; + highlight
        handlers.focus(
          (rows[i] as Extract<GanttRow, { kind: "task" }>).task,
          i * ROW_H - el.clientHeight / 3,
        );
        return true;
      },
      focusMark: (m) => {
        const el = scroller.current;
        if (!el) return;
        // a task's mark: also bring its row to ~1/3 from the top (if loaded)
        const i = m.taskId
          ? rows.findIndex((r) => r.kind === "task" && r.task.id === m.taskId)
          : -1;
        // same placement as "Today": the line at ~1/3 of the visible timeline
        smoothX(
          daysBetween(range.start, m.date) * dw - (el.clientWidth - COVER) / 3,
          i < 0 ? undefined : i * ROW_H - el.clientHeight / 3,
        );
        setFlashMark(m.id);
        clearTimeout(markTimer.current);
        markTimer.current = window.setTimeout(
          () => setFlashMark(undefined),
          1800,
        );
      },
      scrollPeriod: (dir) =>
        smoothX(
          (scroller.current?.scrollLeft ?? 0) +
            dir * ((scroller.current?.clientWidth ?? 0) - COVER) * 0.8,
        ),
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

    const sun = (7 - fromIso(range.start).getDay()) % 7; // day index of the first Sunday in the range
    const bg = [
      dw >= 6 &&
        // Sundays only (Saturday is a working day); the range starts on the user's first weekday → Sunday = day `sun`
        `repeating-linear-gradient(to right, transparent 0 ${sun * dw}px, rgba(100,116,139,0.07) ${sun * dw}px ${(sun + 1) * dw}px, transparent ${(sun + 1) * dw}px ${7 * dw}px)`,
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
      cols,
      fixedCols,
      infoW,
      flat,
    };

    return (
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        <div
          ref={scroller}
          onScroll={onScroll}
          // overflow-x hidden: the native horizontal bar would span the info panel too; our own bars sit below
          className={cn(
            "relative min-h-0 flex-1 cursor-grab overflow-x-hidden overflow-y-auto",
            (drag || panning) && "cursor-grabbing select-none",
          )}
          onPointerMove={onPointerMove}
          onPointerDown={onPanStart}
          // where the Details drawer sits in the left panel
          style={
            {
              "--drawer-x": `${TREE_W + fixedW}px`,
              "--drawer-w": `${shownW}px`,
              "--drawer-scroll": `${infoOffset}px`,
              "--header-h": `${HEADER_H}px`,
            } as CSSProperties
          }
        >
          <div
            style={{ width: LEFT + width }}
            className="relative flex min-h-full flex-col"
          >
            {/* ONE shadow for the whole block (hierarchy + Details drawer, header to bottom) instead of one per row. */}
            <div
              className="pointer-events-none absolute inset-0 z-[45]"
              aria-hidden
            >
              <div
                className={cn("sticky left-0 h-full", EDGE_SHADOW)}
                style={{ width: COVER }}
              >
                {/* outer edge: drag in/out to cover / reveal the Details columns (0 = closed); grab it anywhere below the header, the knob stays mid-screen */}
                <ResizeHandle
                  width={shownW}
                  min={0}
                  max={infoW}
                  def={infoW}
                  onChange={revealDetails}
                  label={t("gantt:resizeDetails")}
                  // below the header only: the header keeps that border for resizing the last column itself
                  className="group/edge pointer-events-auto absolute top-(--header-h) -right-1.5 z-10 flex h-[calc(100%-var(--header-h))] w-3 cursor-col-resize touch-none flex-col items-center"
                >
                  <span className="pointer-events-none sticky top-[calc(50%-14px)] flex h-7 w-3 items-center justify-center rounded-sm border bg-card text-muted-foreground shadow-sm group-hover/edge:border-primary group-hover/edge:text-primary">
                    <GripVertical className="size-3" />
                  </span>
                </ResizeHandle>
              </div>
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
                <InfoDrawer open={showInfo} width={infoW} className="bg-card">
                  {cols.map(headCell)}
                </InfoDrawer>
                <div
                  className="relative flex shrink-0 items-end justify-between gap-2 px-3 pb-1.5"
                  style={{ width: TREE_W }}
                >
                  <ResizeHandle
                    width={TREE_W}
                    min={TREE_W_MIN}
                    max={TREE_W_MAX}
                    def={TREE_W_DEFAULT}
                    onChange={onTreeWidthChange}
                    label={t("gantt:resizePanel")}
                  />
                  {filterSlot ?? <span />}
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerW(null); // the button always opens it in full
                      onShowInfoChange(!showInfo);
                    }}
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
                {fixedCols.map(headCell)}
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
                // drop line: blue = reorder in the same Process; amber = move into another Process; red = not allowed
                <div
                  className={cn(
                    "pointer-events-none absolute right-0 left-0 z-40 -translate-y-1/2",
                    !rowDrag.tone &&
                      "h-0.5 bg-primary shadow-[0_0_0_2px_rgba(29,78,216,0.15)]",
                    rowDrag.tone === "move" &&
                      "h-1 bg-amber-500 shadow-[0_0_0_2px_rgba(245,158,11,0.25)]",
                    rowDrag.tone === "deny" &&
                      "h-1 bg-destructive shadow-[0_0_0_2px_rgba(239,68,68,0.25)]",
                  )}
                  style={{ top: rowDrag.lineY }}
                >
                  {rowDrag.tone && (
                    // sticky: the label stays at the left edge of the view however far the timeline is scrolled
                    <span
                      className={cn(
                        "sticky inline-block -translate-y-1/2 rounded px-1.5 py-px text-[10px] font-semibold whitespace-nowrap text-white shadow",
                        rowDrag.tone === "move"
                          ? "bg-amber-500"
                          : "bg-destructive",
                      )}
                      style={{ left: 8, marginLeft: 28 }}
                    >
                      {t(
                        rowDrag.tone === "move"
                          ? "gantt:moveGroup.dropHere"
                          : "gantt:moveGroup.denied",
                      )}
                    </span>
                  )}
                </div>
              )}
              <div
                className="pointer-events-none absolute top-0 bottom-0"
                style={{ left: LEFT, width, backgroundImage: bg || undefined }}
              />
              {/* important dates: red lines, like "Today" */}
              {marks.map((m) => {
                const x = daysBetween(range.start, m.date) * dw;
                if (x < 0 || x > width) return null;
                return (
                  <div
                    key={m.id}
                    className={cn(
                      "pointer-events-none absolute top-0 bottom-0 z-[5] w-0.5 bg-red-500",
                      flashMark === m.id &&
                        "animate-pulse shadow-[0_0_0_3px_rgba(239,68,68,0.35)]",
                    )}
                    style={{ left: markLeft(m, x) }}
                  />
                );
              })}
              {/* their chips: a layer ABOVE every line (a later day's line must not cross an earlier chip) but under
                  the sticky left panel (z-10); sticky → they stay just below the header while the rows scroll */}
              {marks.map((m) => {
                const x = daysBetween(range.start, m.date) * dw;
                if (x < 0 || x > width) return null;
                const text = markText(m);
                const y = 16 + (markLanes.get(m.id) ?? 0) * 21; // 15px chip + 6px gap
                return (
                  <div
                    key={m.id}
                    // z-8: over the bars (z-6) and a task's own line (z-7), under the sticky left panel (z-10)
                    className="pointer-events-none absolute top-0 bottom-0 z-8 w-0"
                    style={{ left: markLeft(m, x) + 4 }}
                  >
                    <button
                      type="button"
                      disabled={!props.onMarkClick}
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onMarkClick?.(m);
                      }}
                      title={
                        props.onMarkClick
                          ? `${text} — ${t("gantt:mark.removeHint")}`
                          : text
                      }
                      style={{ marginTop: y, top: HEADER_H + y }}
                      className="pointer-events-auto sticky block w-max max-w-48 truncate rounded-sm bg-red-500 px-1 text-[10px] font-medium whitespace-nowrap text-white shadow-sm enabled:hover:bg-red-600 disabled:cursor-default"
                    >
                      {text}
                    </button>
                  </div>
                );
              })}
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
                    canAdd={!!props.onAddTask}
                    {...shared}
                  />
                ) : (
                  <TaskRow
                    key={r.task.id}
                    task={r.task}
                    index={i}
                    flash={flashId === r.task.id}
                    editable={canEdit(r.task)}
                    saving={savingIds?.has(r.task.id) ?? false}
                    drag={drag?.id === r.task.id ? drag : undefined}
                    // a lone task in its Process can still be dragged — into another Process
                    gripable={canReorder && rows.length > 1}
                    gripPad={gripPad}
                    lifted={lifted}
                    liftStart={lifted && i === rowDrag!.start}
                    dy={dy}
                    marks={taskMarks.get(r.task.id)}
                    // only the row holding the focused mark re-renders
                    flashMark={
                      taskMarks.get(r.task.id)?.some((m) => m.id === flashMark)
                        ? flashMark
                        : undefined
                    }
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
                  className={cn("sticky left-0 z-10 shrink-0 border-r bg-card")}
                  style={{ width: LEFT }}
                >
                  <InfoDrawer open={showInfo} width={infoW} className="bg-card">
                    <div className="h-full" style={{ width: infoW }} />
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
          {hover && !drag && !rowDrag && !menu && <HoverCard {...hover} />}
          {/* right-click menu, anchored at the pointer (portaled: `fixed` must not be offset by a transformed ancestor);
            non-modal so another right-click re-opens it elsewhere */}
          {createPortal(
            <DropdownMenu
              open={!!menu}
              onOpenChange={(o) => !o && setMenu(undefined)}
              modal={false}
            >
              <DropdownMenuTrigger asChild>
                <span
                  aria-hidden
                  className="pointer-events-none fixed size-0"
                  style={{ left: menu?.x, top: menu?.y }}
                />
              </DropdownMenuTrigger>
              {menu && (
                <DropdownMenuContent
                  align="start"
                  sideOffset={2}
                  className="w-44"
                >
                  <DropdownMenuItem onSelect={() => props.onOpen(menu.task)}>
                    <Eye /> {t("actions.view")}
                  </DropdownMenuItem>
                  {canEdit(menu.task) && (
                    <DropdownMenuItem onSelect={() => props.onEdit(menu.task)}>
                      <Pencil /> {t("actions.edit")}
                    </DropdownMenuItem>
                  )}
                  {props.onMarkTask && (
                    <DropdownMenuItem
                      className="text-red-600 focus:text-red-700 [&_svg]:text-red-600!"
                      onSelect={() => props.onMarkTask?.(menu.task)}
                    >
                      <Flag /> {t("gantt:mark.button")}
                    </DropdownMenuItem>
                  )}
                  {canDelete(menu.task) && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => props.onDelete(menu.task)}
                      >
                        <Trash2 /> {t("actions.delete")}
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              )}
            </DropdownMenu>,
            document.body,
          )}
        </div>
        {/* Two horizontal scrollbars, each under what it scrolls: the hidden Details columns / the timeline. */}
        <div className="flex shrink-0 border-t bg-card">
          <div
            className="shrink-0"
            style={{ width: infoBar ? TREE_W + fixedW : COVER }}
          />
          {infoBar && (
            <div
              ref={ibar}
              onScroll={(e) => setInfoScroll(e.currentTarget.scrollLeft)}
              className="shrink-0 overflow-x-auto border-x bg-muted/40 [scrollbar-width:thin]"
              style={{ width: shownW }}
            >
              <div style={{ width: infoW, height: 1 }} />
            </div>
          )}
          <div
            ref={tbar}
            onScroll={(e) => onBarScroll(e.currentTarget.scrollLeft)}
            className="shrink-0 overflow-x-auto [scrollbar-width:thin]"
            style={{ width: Math.max(0, view.w - COVER) }}
          >
            <div style={{ width, height: 1 }} />
          </div>
        </div>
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
  // Must Completed on or after Must Start (a one-day task: same day) — resizing stops at one day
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
  cols: InfoCol[];
  fixedCols: InfoCol[];
  infoW: number;
  flat: boolean;
}

const colId = (c: InfoCol) => (c.key === "approver" ? `appr:${c.name}` : c.key);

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
  cols,
  fixedCols,
  infoW,
  canAdd,
}: Shared & {
  node: GroupNode;
  collapsed: boolean;
  lifted: boolean;
  dy: number;
  canAdd: boolean;
}) {
  const { t } = useTranslation();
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
        // full row height incl. the row's bottom border (-mb-px + own border): otherwise the today / Critical lines
        // passing under the panel show through that 1px border as red / blue dots
        className={cn(
          "sticky left-0 z-10 -mb-px flex shrink-0 border-r border-b",
          LEVEL_BG[level],
          LEVEL_HOVER[level],
          level === 0 ? "border-b-blue-200" : level === 1 ? "border-b-teal-100" : "border-b-amber-100",
        )}
        style={{ width: leftW, height: ROW_H }}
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
            <TruncatedText text={n.label} className="whitespace-pre" />
            {/* count right after the label ("Nova 63"); the row's right end is for "+ Add task" */}
            <span className="shrink-0 rounded bg-slate-200/70 px-1.5 text-[10px] font-medium text-slate-600 tabular-nums">
              {n.count}
            </span>
          </button>
          {canAdd && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handlers.add(n.key);
              }}
              className="absolute top-1/2 right-1.5 z-10 inline-flex h-6 -translate-y-1/2 items-center gap-1 rounded-md border border-primary/40 bg-white px-2 text-[11px] font-semibold text-primary opacity-0 shadow-xs transition-opacity group-hover/row:opacity-100 hover:bg-primary hover:text-primary-foreground focus-visible:opacity-100"
            >
              <Plus className="size-3" /> {t("gantt:addTask")}
            </button>
          )}
        </div>
        <InfoCells cols={fixedCols} />
        <InfoDrawer
          open={showInfo}
          width={infoW}
          className={cn(LEVEL_BG[level], LEVEL_HOVER[level])}
        >
          <InfoCells cols={cols} />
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
    flash: boolean;
    editable: boolean;
    saving: boolean;
    drag?: Drag;
    gripable: boolean;
    gripPad: number;
    lifted: boolean;
    liftStart: boolean;
    dy: number;
    /** this task's own Critical dates → their line is drawn over this row's bar */
    marks?: GanttMark[];
    flashMark?: number;
  },
) {
  const { t } = useTranslation();
  const { task, index, handlers, width, leftW, treeW, showInfo, gripPad } = p;
  // Date cells are calendars (when editable): a pick is saved at once if the pair is complete + valid
  // (both dates, end after start — the server checks again). A task with no dates keeps the first pick here,
  // the other cell red, until both are chosen.
  const savedStart = task.mustStart ?? "";
  const savedEnd = task.mustCompleted ?? "";
  const [pend, setPend] = useState<DatePair>({
    mustStart: savedStart,
    mustCompleted: savedEnd,
  });
  useEffect(
    () => setPend({ mustStart: savedStart, mustCompleted: savedEnd }),
    [savedStart, savedEnd],
  );
  const dateError = dateDraftError(pend.mustStart, pend.mustCompleted);
  const commit = useRef(0);
  useEffect(() => () => clearTimeout(commit.current), []);
  const pickDate = (k: keyof DatePair, v: string) => {
    if (!v) return; // the picker's "clear" is ignored: here a task keeps both dates (the edit form can clear them)
    const next = { ...pend, [k]: v };
    setPend(next);
    clearTimeout(commit.current);
    // typing digits passes through half dates (0002-…, month 1 before 12): wait for a 4-digit 20xx year and a pause
    const plausible =
      /^20\d\d-\d\d-\d\d$/.test(next.mustStart) &&
      /^20\d\d-\d\d-\d\d$/.test(next.mustCompleted);
    if (!plausible || dateDraftError(next.mustStart, next.mustCompleted))
      return;
    if (next.mustStart === savedStart && next.mustCompleted === savedEnd)
      return;
    commit.current = window.setTimeout(
      () => handlers.dates(task, next.mustStart, next.mustCompleted),
      500,
    );
  };
  // just focused (created / jumped to) → amber flash; otherwise card + row hover
  const cellBg = p.flash
    ? "bg-amber-100 transition-colors duration-500"
    : cn("bg-card", TASK_HOVER);
  return (
    <div
      className={cn(
        "group/row flex border-b border-slate-100",
        p.lifted && "relative z-30 opacity-95",
        p.liftStart && "shadow-lg",
      )}
      style={{ height: ROW_H, ...liftStyle(p.lifted, p.dy) }}
      onContextMenu={(e) => {
        const el = e.target as HTMLElement;
        if (el.closest("input")) return; // native menu in the inputs (copy / paste)
        // only on the task's info (left panel) or its bar — empty timeline space opens nothing
        if (!el.closest("[data-row-info], [data-gantt-bar]")) return;
        e.preventDefault();
        handlers.menu(task, e.clientX, e.clientY);
      }}
    >
      <div
        data-row-info
        // full row height incl. the bottom border (see GroupRow): lines under the panel don't show through
        className={cn("sticky left-0 z-10 -mb-px flex shrink-0 border-r border-b border-b-slate-100", cellBg)}
        style={{ width: leftW, height: ROW_H }}
        // left click on the name or any column → jump to the bar (inputs / row buttons stop it)
        onClick={(e) =>
          !(e.target as HTMLElement).closest("input") && handlers.focus(task)
        }
      >
        <div className="relative flex shrink-0" style={{ width: treeW }}>
          <button
            className="flex min-w-0 flex-1 items-center gap-2 pr-3 text-left text-[13px]"
            style={{ paddingLeft: 12 + gripPad + (p.flat ? 0 : 3 * 16) }}
            title={t("gantt:rowHint")}
          >
            <StatusDot task={task} />
            <TruncatedText text={task.items} className="font-medium" />
            <TypeBadge
              type={task.type}
              className="w-8 shrink-0 px-0 text-[10px]"
            />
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
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => handlers.gripKey(e, index)}
              className="absolute top-1/2 left-0.5 z-10 flex h-6 w-4 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/50 hover:bg-black/5 hover:text-foreground active:cursor-grabbing"
            >
              <GripVertical className="size-3.5" />
            </button>
          )}
        </div>
        <InfoCells
          cols={p.fixedCols}
          task={task}
          dates={p.editable && !runDone(task) ? pend : null}
          editable={p.editable}
          onDate={pickDate}
          dateError={dateError}
        />
        <InfoDrawer open={showInfo} width={p.infoW} className={cellBg}>
          <InfoCells cols={p.cols} task={task} />
        </InfoDrawer>
      </div>
      <div
        className={cn("relative", "group-hover/row:bg-accent/60")}
        style={{ width }}
      >
        <TaskBar {...p} />
        {/* this task's own Critical lines: the same full-height line runs under every bar, here it goes OVER the bar (z-6) */}
        {p.marks?.map((m) => {
          const x = daysBetween(p.rangeStart, m.date) * p.dw;
          if (x < 0 || x > width) return null;
          return (
            <div
              key={m.id}
              className={cn(
                "pointer-events-none absolute top-0 bottom-0 z-7 w-0.5 bg-red-500",
                p.flashMark === m.id &&
                  "animate-pulse shadow-[0_0_0_3px_rgba(239,68,68,0.35)]",
              )}
              // same x as the full-height line (markLeft, minus the panel)
              style={{ left: x + p.dw / 2 - 1 + (m.date === p.today ? 4 : 0) }}
            />
          );
        })}
      </div>
    </div>
  );
});

function TaskBar({
  task,
  rangeStart,
  dw,
  drag,
  editable,
  saving,
  flash,
  cover,
  handlers,
}: Shared & {
  task: ValidationTask;
  drag?: Drag;
  editable: boolean;
  saving: boolean;
  flash: boolean;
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
  const status = task.status;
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
        data-gantt-bar
        aria-label={`${task.items} · ${t(`status.${status}`)}`}
        className={cn(
          "group absolute top-[5px] z-[6] flex h-6 items-center gap-1 overflow-hidden rounded-[5px] border px-1.5 text-[11px] font-medium shadow-xs",
          meta.bar,
          partial && "border-dashed opacity-80",
          editable ? "cursor-grab" : "cursor-default",
          drag?.moved && "ring-2 ring-primary/50",
          flash && "animate-pulse ring-2 ring-primary ring-offset-1",
          saving && "animate-pulse ring-2 ring-primary/40",
        )}
        aria-busy={saving || undefined}
        style={{ left, width: w }}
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

/**
 * Details columns as a drawer that slides out from behind the hierarchy column and floats over the
 * timeline (each row renders its slice; they move together). Closed = clipped away, not clickable.
 */
function InfoDrawer({
  open,
  width,
  className,
  children,
}: {
  open: boolean;
  width: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      aria-hidden={!open}
      className="pointer-events-none absolute top-0 left-(--drawer-x) z-20 h-full overflow-hidden"
      // open: clipped to the dragged width (columns covered from the right); closed: room for the slide-out
      style={{ width: open ? "var(--drawer-w)" : width + 14 }}
    >
      <div
        className={cn(
          "flex h-full border-r transition-[transform,opacity] duration-200 ease-out will-change-transform",
          className,
          open
            ? "pointer-events-auto translate-x-0 opacity-100"
            : "-translate-x-full opacity-0",
        )}
        style={{
          width,
          marginLeft: open ? "calc(-1 * var(--drawer-scroll, 0px))" : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** The Details cells beside the hierarchy (same columns as the Validation Tasks table). Group rows stay empty. */
function InfoCells({
  cols,
  task,
  dates,
  onDate,
  dateError,
  editable,
}: {
  cols: InfoCol[];
  task?: ValidationTask;
  /** this user may edit the task → Family / Lines / Process cells are inputs */
  editable?: boolean;
  /** set → the planned-date cells are calendars (task editable by this user) */
  dates?: DatePair | null;
  onDate?(k: keyof DatePair, v: string): void;
  dateError?: DateDraftError | null;
}) {
  const { t, i18n } = useTranslation();
  const { can, hasRole } = useAuth();
  const admin = hasRole("ADMIN");
  const lang = i18n.language;
  const input =
    "h-6 w-full min-w-0 rounded border border-primary/40 bg-white px-1 text-[11px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";
  // the owner fills Documents right in the cell; saving it = Submit (Not Started → Pending)
  const submittable =
    !!task &&
    task.type === "Doc" &&
    task.status === "NOT_STARTED" &&
    can.editTask(task);
  return (
    <>
      {cols.map((c) => {
        let content: ReactNode = null;
        let cls = "";
        if (!task) {
          // group row
        } else if (c.key === "approver") {
          const a = approverOf(task, c.name);
          if (!a)
            cls = "bg-slate-300"; // Run, or not one of this task's approvers: no sign-off
          else {
            // waiting = submitted and this approver hasn't signed yet → the cell lights up (green when it's yours)
            const unsigned = a.status === "PENDING";
            const waiting =
              unsigned && (!WORKFLOW || task.status === "PENDING_APPROVAL");
            // the sign button: whoever may sign this row once it's waiting; ADMIN also before Submit, once Documents is in
            const mine =
              unsigned &&
              can.sign(c.name) &&
              (waiting || (admin && !!task.documents?.trim()));
            if (waiting) cls = mine ? "bg-emerald-50" : "bg-amber-50";
            content = (
              <ApproverMark
                task={task}
                name={c.name}
                waiting={waiting}
                mine={mine}
              />
            );
          }
        } else if (c.key === "status") {
          content = (
            <TaskStatusBadge task={task} className="px-1 py-0 text-[10px]" />
          );
        } else if (
          dates &&
          (c.key === "mustStart" || c.key === "mustCompleted")
        ) {
          const k = c.key;
          const start = k === "mustStart";
          // red = the input the rule is about (the missing one, or Must Completed for the order)
          const bad =
            (start && dateError === "startMissing") ||
            (!start && (dateError === "endMissing" || dateError === "order"));
          content = (
            <div className="relative flex w-full min-w-0 items-center">
              <CalendarDays
                className={cn(
                  "pointer-events-none absolute left-1 size-3",
                  bad ? "text-destructive" : "text-primary/70",
                )}
                aria-hidden
              />
              <input
                type="date"
                value={dates[k]}
                aria-label={t(`fields.${k}`)}
                // pickers only offer valid days: Must Completed from Must Start on (same day = a one-day task), and vice versa
                min={
                  !start && isIsoDate(dates.mustStart)
                    ? dates.mustStart
                    : undefined
                }
                max={
                  start && isIsoDate(dates.mustCompleted)
                    ? dates.mustCompleted
                    : undefined
                }
                onChange={(e) => onDate?.(k, e.target.value)}
                // the picker icon would clip the year in an 88px column → hidden; a click opens the picker instead
                onClick={(e) => e.currentTarget.showPicker?.()}
                aria-invalid={bad || undefined}
                title={
                  bad && dateError ? t(`gantt:dates.${dateError}`) : undefined
                }
                // always boxed like the editable Documents cell (dashed + calendar icon) → "you can edit this";
                // red = the missing / wrong one
                className={cn(
                  input,
                  "cursor-pointer border-dashed border-primary/50 bg-primary/5 pr-0.5 pl-5 font-medium text-navy tabular-nums hover:border-primary hover:bg-white focus:border-solid focus:bg-white [&::-webkit-calendar-picker-indicator]:hidden",
                  !dates[k] && "font-normal text-muted-foreground",
                  bad &&
                    "border-destructive bg-red-50 hover:border-destructive focus:border-destructive focus:ring-destructive/20",
                )}
              />
            </div>
          );
        } else if (
          c.key === "family" ||
          c.key === "lines" ||
          c.key === "process"
        ) {
          content = editable ? (
            <CellEdit task={task} field={c.key} />
          ) : (
            <TruncatedText text={task[c.key]} className="text-xs" />
          );
        } else if (c.key === "documents" && submittable) {
          content = <DocumentsSubmit task={task} />;
        } else if (
          c.key === "documents" &&
          admin &&
          task.type === "Doc" &&
          !documentsLocked(task)
        ) {
          content = <CellEdit task={task} field="documents" />; // submitted, nobody signed yet: ADMIN still corrects it in place
        } else if (c.key === "documents" || c.key === "documentOwner") {
          const v = task[c.key];
          if (v)
            content = (
              <TruncatedText
                text={v}
                className={
                  c.key === "documents" ? "font-mono text-[10.5px]" : undefined
                }
              />
            );
        } else {
          const v = task[c.key];
          const src = task.source?.cells[c.key]?.text;
          content =
            (c.key === "mustStart" || c.key === "mustCompleted") &&
            runDone(task) ? (
              <DonePill date={v} className="px-1 text-[10px]" /> // a Run ticked Completed
            ) : v ? (
              <TruncatedText text={fmtDate(v, lang)} className="tabular-nums" />
            ) : src ? (
              <TruncatedText
                text={src}
                className="text-muted-foreground italic"
              />
            ) : null;
        }
        return (
          <div
            key={colId(c)}
            className={cn(
              "flex min-w-0 shrink-0 items-center border-l border-slate-100 text-[11px]",
              // the in-cell editors float out of their cell
              !(c.key === "documents" || (editable && c.key in PATH_KEYS)) &&
                "overflow-hidden",
              dates || c.key === "approver" ? "px-1" : "px-1.5",
              cls,
            )}
            style={{ width: c.w }}
            // a squeezed status badge is clipped → its label as a tooltip
            title={
              c.key === "status" && task?.type === "Doc"
                ? t(`status.${task.status}`)
                : undefined
            }
          >
            {content}
          </div>
        );
      })}
    </>
  );
}

/**
 * One approver cell: signed = green tick; waiting for this approver = hourglass, or — for the approver
 * themselves — an Approve button right in the cell; not submitted yet = empty.
 */
function ApproverMark({
  task,
  name,
  waiting,
  mine,
}: {
  task: ValidationTask;
  name: string;
  waiting: boolean;
  mine: boolean;
}) {
  const { t } = useTranslation();
  const { approval } = useAppData();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const a = task.approvers.find((x) => x.name === name);
  const st = a?.status ?? "PENDING";
  const title = `${name}: ${t(`approval.${st}`)}`;
  if (st === "APPROVED")
    return (
      <span
        title={title}
        className="relative mx-auto flex size-5 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm ring-2 ring-emerald-100"
      >
        <Check
          className="size-3"
          strokeWidth={3.5}
          aria-label={t("approval.APPROVED")}
        />
      </span>
    );
  if (mine)
    return (
      <>
        <button
          type="button"
          title={`${t("approvalDialog.submit_APPROVE")} (${name})`}
          aria-label={`${t("approvalDialog.submit_APPROVE")} (${name})`}
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation(); // not a row click (no jump to the bar)
            setConfirming(true);
          }}
          className="relative mx-auto flex size-6 items-center justify-center rounded-full border-2 border-emerald-500 bg-white text-emerald-600 shadow-sm transition-colors hover:bg-emerald-500 hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:outline-none disabled:opacity-60"
        >
          {busy ? (
            <Loader2 className="size-3 animate-spin" />
          ) : (
            <Check className="size-3.5" strokeWidth={3} />
          )}
          {!busy && waiting && (
            <span
              className="absolute inset-0 animate-ping rounded-full border border-emerald-400 opacity-40"
              aria-hidden
            />
          )}
        </button>
        {/* same confirmation as the task popup: who signs, which task */}
        <StopBubble>
          <ApprovalActionDialog
            open={confirming}
            approver={name}
            task={task}
            onClose={() => setConfirming(false)}
            onSubmit={async () => {
              setConfirming(false);
              setBusy(true);
              await approval(task.id, name, "APPROVE"); // toast + row update come from the data layer
              setBusy(false);
            }}
          />
        </StopBubble>
      </>
    );
  if (waiting)
    return (
      <span
        title={title}
        className="relative mx-auto flex size-5 items-center justify-center rounded-full border border-dashed border-amber-400 bg-white text-amber-600"
      >
        <Hourglass className="size-3" aria-label={t("approval.PENDING")} />
      </span>
    );
  return (
    <span
      title={title}
      className="relative mx-auto size-1.5 rounded-full bg-slate-200"
      aria-hidden
    />
  ); // not submitted yet
}

/**
 * Dialogs opened from a row are portaled, but React still bubbles their clicks / presses to the row
 * (jump to the bar, drag-to-scroll, row menu). This wrapper stops them there.
 */
const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
function StopBubble({ children }: { children: ReactNode }) {
  return (
    <div
      className="contents"
      onClick={stop}
      onPointerDown={stop}
      onContextMenu={stop}
      onKeyDown={stop}
    >
      {children}
    </div>
  );
}

/** A Documents editor while focused / unsaved: lifted out of its narrow cell — wider, bigger, over the next columns. */
const FLOAT =
  "absolute top-1/2 left-0 z-30 w-72 -translate-y-1/2 rounded-md bg-white p-0.5 shadow-lg ring-1 ring-primary/30";

/** ✓ / ➤ / ✕ buttons at the right end of an in-cell input. */
function CellButton({
  title,
  onClick,
  disabled,
  tone = "primary",
  big,
  children,
}: {
  title: string;
  onClick(): void;
  disabled?: boolean;
  tone?: "primary" | "plain";
  /** the editor is floating (wider, taller) → a real-size button */
  big?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      // keep the focus in the input: a blur here would shrink the floating editor between press and release,
      // and the click would then land on whatever is behind it (the date cell)
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "flex shrink-0 items-center justify-center rounded shadow-sm disabled:opacity-60",
        big ? "size-7 [&_svg]:size-4" : "size-5",
        tone === "primary"
          ? "bg-primary text-primary-foreground hover:bg-primary/90"
          : "border bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

const PATH_KEYS = { family: 1, lines: 1, process: 1 };

/**
 * A text cell edited in place, boxed + ✏️: ADMIN's Documents on a submitted Doc task nobody signed yet, and
 * Family / Lines / Process in the list view (required — an empty value can't be saved).
 * A change shows ✓ (Enter) and ✕ (Esc); until one of them, the cell keeps focus — clicks elsewhere are refused.
 */
function CellEdit({
  task,
  field,
}: {
  task: ValidationTask;
  field: "documents" | PathField;
}) {
  const { t } = useTranslation();
  const { updateTask } = useAppData();
  const saved = task[field] ?? "";
  const [v, setV] = useState(saved);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => setV(saved), [saved]);
  const docs = v.trim();
  const changed = docs !== saved.trim();
  const mono = field === "documents";
  const label = t(`fields.${field}`);
  const invalid = !mono && !docs; // Family / Lines / Process are required
  useEditLock(changed, root, ref, t("gantt:cellLock", { field: label }));
  const [focused, setFocused] = useState(false);
  const expanded = focused || changed; // float wider while typing / unsaved; back in the cell afterwards
  // ✓ / ✕ / Enter / Esc → leave the cell: blur once the reverted / saved value is in (the edit lock is off by
  // then — blurring earlier would count as "leaving with unsaved changes")
  const [leave, setLeave] = useState(false);
  useEffect(() => {
    if (!leave || changed) return;
    ref.current?.blur();
    setLeave(false);
  }, [leave, changed]);
  const cancel = () => {
    setV(saved);
    setLeave(true);
  };
  const save = async () => {
    if (!changed || busy || invalid) return;
    setBusy(true);
    const ok = await updateTask(task.id, {
      ...toInput(task),
      [field]: docs || undefined,
    }); // toast + row update from the data layer
    setBusy(false);
    if (ok) setLeave(true); // saved → out of the cell (it shrinks back)
  };
  return (
    <div
      ref={root}
      // z-30 while floating: the "save or cancel" shake animates `transform` on this slot, which makes it its own
      // stacking context — without a z-index the next cells (dates) would paint over the floating box
      className={cn(
        "relative flex h-6 w-full min-w-0 items-center",
        expanded && "z-30",
      )}
    >
      <InputTip
        value={v}
        inputRef={ref}
        hint={label}
        className={cn(expanded && FLOAT)}
      >
        <Pencil
          className="pointer-events-none absolute left-1 size-3 text-primary/70"
          aria-hidden
        />
        <input
          ref={ref}
          value={v}
          maxLength={mono ? 100 : 255}
          onChange={(e) => setV(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            } else if (e.key === "Escape") cancel();
          }}
          aria-label={label}
          aria-invalid={(changed && invalid) || undefined}
          className={cn(
            // same box as the owner's Submit cell: dashed + ✏️ = "you can edit this"
            "h-6 w-full min-w-0 truncate rounded border border-dashed border-primary/50 bg-primary/5 pl-5 font-semibold text-navy outline-none hover:border-primary focus:border-solid focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20",
            mono ? "font-mono text-[10.5px]" : "text-xs",
            changed
              ? invalid
                ? "border-solid border-destructive bg-red-50 pr-[4.5rem] ring-2 ring-destructive/20"
                : "border-solid border-amber-500 bg-white pr-[4.5rem] ring-2 ring-amber-300/60"
              : "pr-1",
            expanded && "h-8 text-xs",
          )}
        />
        {changed && (
          <div className="absolute right-0.5 flex gap-0.5">
            <CellButton
              title={`${t("actions.save")} (Enter)`}
              onClick={save}
              disabled={busy || invalid}
              big={expanded}
            >
              {busy ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Check className="size-3" />
              )}
            </CellButton>
            <CellButton
              title={`${t("actions.cancel")} (Esc)`}
              onClick={cancel}
              disabled={busy}
              big={expanded}
              tone="plain"
            >
              <X className="size-3" />
            </CellButton>
          </div>
        )}
      </InputTip>
    </div>
  );
}

/**
 * Owner's Documents cell on a Not Started Doc task: type it here, Enter (or ➤) → confirm → Submit; ✕ (Esc) undoes
 * the typing. While typed-but-not-submitted, the cell keeps focus — clicks elsewhere are refused.
 */
function DocumentsSubmit({ task }: { task: ValidationTask }) {
  const { t } = useTranslation();
  const { submitTask } = useAppData();
  const [v, setV] = useState(task.documents ?? "");
  const [confirming, setConfirming] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => setV(task.documents ?? ""), [task.documents]);
  const docs = v.trim();
  const changed = docs !== (task.documents ?? "").trim();
  useEditLock(
    changed,
    root,
    ref,
    t("gantt:cellLock", { field: t("fields.documents") }),
  );
  const [focused, setFocused] = useState(false);
  const expanded = focused || changed; // float wider while typing / unsaved; back in the cell afterwards
  // ✓ / ✕ / Enter / Esc → leave the cell: blur once the reverted / saved value is in (the edit lock is off by
  // then — blurring earlier would count as "leaving with unsaved changes")
  const [leave, setLeave] = useState(false);
  useEffect(() => {
    if (!leave || changed) return;
    ref.current?.blur();
    setLeave(false);
  }, [leave, changed]);
  const cancel = () => {
    setV(task.documents ?? "");
    setLeave(true);
  };
  return (
    <div
      ref={root}
      // z-30 while floating: the "save or cancel" shake animates `transform` on this slot, which makes it its own
      // stacking context — without a z-index the next cells (dates) would paint over the floating box
      className={cn(
        "relative flex h-6 w-full min-w-0 items-center",
        expanded && "z-30",
      )}
    >
      <InputTip
        value={v}
        inputRef={ref}
        hint={t("gantt:docsHint")}
        className={cn(expanded && FLOAT)}
      >
        <Pencil
          className="pointer-events-none absolute left-1 size-3 text-primary/70"
          aria-hidden
        />
        <input
          ref={ref}
          value={v}
          maxLength={100}
          onChange={(e) => setV(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && docs) {
              e.preventDefault();
              setConfirming(true);
            } else if (e.key === "Escape") cancel();
          }}
          placeholder={t("gantt:docsPlaceholder")}
          aria-label={t("fields.documents")}
          className={cn(
            "h-6 w-full min-w-0 rounded border border-dashed border-primary/50 bg-primary/5 pl-5 font-mono text-[10.5px] font-semibold text-navy outline-none placeholder:font-sans placeholder:font-normal placeholder:text-primary/60 placeholder:italic hover:border-primary focus:border-solid focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20",
            changed
              ? "border-solid border-amber-500 bg-white ring-2 ring-amber-300/60"
              : "",
            // room for the buttons: big ones (28px) while floating
            docs && changed
              ? expanded
                ? "pr-[4.5rem]"
                : "pr-12"
              : docs || changed
                ? expanded
                  ? "pr-9"
                  : "pr-6"
                : "pr-1",
            expanded && "h-8 text-xs",
          )}
        />
        {(docs || changed) && (
          <div className="absolute right-0.5 flex gap-0.5">
            {docs && (
              <CellButton
                title={`${t("actions.submit")} (Enter)`}
                onClick={() => setConfirming(true)}
                big={expanded}
              >
                <Send className="size-3" />
              </CellButton>
            )}
            {changed && (
              <CellButton
                title={`${t("actions.cancel")} (Esc)`}
                onClick={cancel}
                tone="plain"
                big={expanded}
              >
                <X className="size-3" />
              </CellButton>
            )}
          </div>
        )}
      </InputTip>
      <StopBubble>
        <SubmitDialog
          open={confirming}
          onClose={() => setConfirming(false)}
          task={task}
          documents={docs}
          onConfirm={(approvers) => submitTask(task.id, docs, approvers)}
        />
      </StopBubble>
    </div>
  );
}

function StatusDot({ task }: { task: ValidationTask }) {
  const { t } = useTranslation();
  if (task.type === "Run" && task.status !== "COMPLETED")
    return <span className="size-3.5 shrink-0" aria-hidden />; // no status — keeps the names aligned
  const s = task.status;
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
}: {
  task: ValidationTask;
  x: number;
  y: number;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const s = task.status;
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
        {task.type === "Run" && task.status !== "COMPLETED" ? (
          <dd className="text-muted-foreground">—</dd>
        ) : (
          <dd className="font-medium" style={{ color: STATUS_META[s].color }}>
            {t(`status.${s}`)}
          </dd>
        )}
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
