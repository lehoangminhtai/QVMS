import { addDays, endOfMonth, format, getISOWeek, startOfMonth, startOfWeek } from "date-fns";
import type { ValidationTask } from "@/types";
import { dateLocale, fromIso, toIso } from "@/lib/dates";

export type ViewMode = "day" | "week" | "month";
export const BASE_DAY_WIDTH: Record<ViewMode, number> = { day: 36, week: 14, month: 4 };
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;

export interface GroupNode {
  key: string;
  level: 0 | 1 | 2;
  label: string;
  children: GroupNode[];
  tasks: ValidationTask[]; // leaf tasks (only on level 2)
  count: number;
  start?: string;
  end?: string;
}

export type GanttRow =
  | { kind: "group"; node: GroupNode }
  | { kind: "task"; task: ValidationTask; parentKey: string };

const LEVELS = ["family", "lines", "process"] as const;

/** Family → Lines → Process groups; tasks (Items) are the leaves. Keeps source order. */
export function buildTree(tasks: ValidationTask[]): GroupNode[] {
  const roots: GroupNode[] = [];
  const index = new Map<string, GroupNode>();
  for (const t of tasks) {
    let siblings = roots;
    let key = "";
    let node: GroupNode | undefined;
    for (let level = 0; level < LEVELS.length; level++) {
      const field = LEVELS[level];
      key += `${t[field]}`;
      let n = index.get(key);
      if (!n) {
        n = { key, level: level as 0 | 1 | 2, label: t[field], children: [], tasks: [], count: 0 };
        index.set(key, n);
        siblings.push(n);
      }
      n.count++;
      const s = t.mustStart ?? t.mustCompleted;
      const e = t.mustCompleted ?? t.mustStart;
      if (s && (!n.start || s < n.start)) n.start = s;
      if (e && (!n.end || e > n.end)) n.end = e;
      siblings = n.children;
      node = n;
    }
    node?.tasks.push(t);
  }
  return roots;
}

export function allGroupKeys(nodes: GroupNode[]): string[] {
  return nodes.flatMap((n) => [n.key, ...allGroupKeys(n.children)]);
}

export function flatten(nodes: GroupNode[], collapsed: Set<string>): GanttRow[] {
  const out: GanttRow[] = [];
  const walk = (n: GroupNode) => {
    out.push({ kind: "group", node: n });
    if (collapsed.has(n.key)) return;
    n.children.forEach(walk);
    for (const t of n.tasks) out.push({ kind: "task", task: t, parentKey: n.key });
  };
  nodes.forEach(walk);
  return out;
}

export interface Range {
  start: string; // always a Monday
  days: number;
}

export function computeRange(tasks: ValidationTask[], today: string): Range {
  let min = today;
  let max = today;
  for (const t of tasks)
    for (const d of [t.mustStart, t.mustCompleted]) {
      if (d && d < min) min = d;
      if (d && d > max) max = d;
    }
  const start = startOfWeek(startOfMonth(addDays(fromIso(min), -7)), { weekStartsOn: 1 });
  const end = endOfMonth(addDays(fromIso(max), 21));
  return { start: toIso(start), days: Math.round((end.getTime() - start.getTime()) / 86400000) + 1 };
}

export interface Segment {
  key: string;
  label: string;
  start: number; // day index
  days: number;
  sub?: string;
  weekend?: boolean;
  today?: boolean;
}

function segments(range: Range, keyOf: (d: Date) => string, labelOf: (d: Date) => string): Segment[] {
  const out: Segment[] = [];
  const s = fromIso(range.start);
  for (let i = 0; i < range.days; i++) {
    const d = addDays(s, i);
    const k = keyOf(d);
    const last = out[out.length - 1];
    if (last && last.key === k) last.days++;
    else out.push({ key: k, label: labelOf(d), start: i, days: 1 });
  }
  return out;
}

export function headerRows(range: Range, mode: ViewMode, lang: string, today: string) {
  const locale = dateLocale(lang);
  const f = (p: string) => (d: Date) => format(d, p, { locale });
  if (mode === "month")
    return {
      top: segments(range, f("yyyy"), f("yyyy")),
      bottom: segments(range, f("yyyy-MM"), f("LLL")),
    };
  const top = segments(range, f("yyyy-MM"), f("LLLL yyyy"));
  if (mode === "week")
    return {
      top,
      bottom: segments(range, (d) => toIso(startOfWeek(d, { weekStartsOn: 1 })), (d) => `W${String(getISOWeek(d)).padStart(2, "0")}`),
    };
  return {
    top,
    bottom: segments(range, toIso, f("d")).map((seg) => {
      const d = fromIso(seg.key);
      return { ...seg, sub: format(d, "EEEEE", { locale }), weekend: d.getDay() === 0 || d.getDay() === 6, today: seg.key === today };
    }),
  };
}

// ---------------------------------------------------------------------------
// Row reordering (Gantt move up / down)
// ---------------------------------------------------------------------------

export type RowRef = { kind: "group"; key: string } | { kind: "task"; id: string };

/** Sibling list that contains the row: a group's siblings, or the tasks of its Process group. */
function siblingsOf(nodes: GroupNode[], ref: RowRef): { list: (GroupNode | ValidationTask)[]; index: number } | undefined {
  if (ref.kind === "group") {
    const i = nodes.findIndex((n) => n.key === ref.key);
    if (i >= 0) return { list: nodes, index: i };
  }
  for (const n of nodes) {
    if (ref.kind === "task") {
      const i = n.tasks.findIndex((t) => t.id === ref.id);
      if (i >= 0) return { list: n.tasks, index: i };
    }
    const found = siblingsOf(n.children, ref);
    if (found) return found;
  }
  return undefined;
}

const idOf = (x: GroupNode | ValidationTask) => ("key" in x ? x.key : x.id);

/** Can the row move up/down among the rows the user currently sees? */
export function moveState(visible: GroupNode[], ref: RowRef) {
  const s = siblingsOf(visible, ref);
  return { up: !!s && s.index > 0, down: !!s && s.index < s.list.length - 1 };
}

/**
 * New task order after moving a row one step among its VISIBLE siblings (filters may hide some).
 * The full tree is rebuilt from all tasks, the row is placed next to its visible neighbour, and the
 * tree is flattened back to a task order — so groups become contiguous, matching the Gantt.
 */
export function moveRow(all: ValidationTask[], visible: GroupNode[], ref: RowRef, dir: -1 | 1): string[] | undefined {
  const vis = siblingsOf(visible, ref);
  const neighbour = vis?.list[vis.index + dir];
  if (!vis || !neighbour) return undefined;

  const full = buildTree(all);
  const s = siblingsOf(full, ref);
  if (!s) return undefined;
  const [moved] = s.list.splice(s.index, 1);
  const n = s.list.findIndex((x) => idOf(x) === idOf(neighbour));
  if (n < 0) return undefined;
  s.list.splice(dir < 0 ? n : n + 1, 0, moved);

  const ids: string[] = [];
  const walk = (node: GroupNode) => {
    node.children.forEach(walk);
    for (const t of node.tasks) ids.push(t.id);
  };
  full.forEach(walk);
  return ids;
}
