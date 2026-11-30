import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type SortingState,
  type Table,
  type VisibilityState,
} from "@tanstack/react-table";
import { Loader2, Settings2 } from "lucide-react";
import type { ApprovalStatus, DateField, TaskFilters, ValidationTask } from "@/types";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TaskStatusBadge } from "@/components/common/StatusBadge";
import { ProcessBadge, TypeBadge } from "@/components/common/TaskBadges";
import { TruncatedText } from "@/components/common/TruncatedText";
import { LoadingOverlay } from "@/components/common/LoadingOverlay";
import { fmtDate } from "@/lib/dates";
import { approverOf, runDone } from "@/lib/taskLogic";
import { DonePill } from "@/components/common/StatusBadge";
import { storageService } from "@/services/data/storageService";
import { cn } from "@/lib/utils";
import { useTaskUI } from "../TaskUIProvider";
import { ColumnMenu, type ColumnFilterSpec, type SortDir } from "./ColumnMenu";

interface Props {
  data: ValidationTask[]; // the chunks loaded so far, already searched / filtered / sorted by the server
  approverColumns: string[]; // approver columns, in order (server)
  hasMore: boolean; // more chunks on the server → `onNearEnd` fires when the user scrolls close to the last row
  loadingMore: boolean;
  onNearEnd(): void;
  resetKey: string; // changes with filters / sort → scroll back to the top
  columnsSlot: HTMLElement | null; // toolbar element the Columns menu is rendered into
  loading?: boolean;
  filters: TaskFilters;
  onFiltersChange(f: TaskFilters): void;
  sorting: SortingState; // sent to the server; the table does not sort locally
  onSortingChange(s: SortingState): void;
}

const VIS_KEY = "tasks.columns";
/** Load the next chunk when the last row is closer than this (px) to the bottom of the viewport. */
const NEAR = 400;
const APPROVER_PREFIX = "appr:";

// column id → filter key used by the header menu
const OPTION_FILTERS = {
  family: "family",
  lines: "lines",
  process: "process",
  items: "items",
  type: "type",
  documentOwner: "owner",
  status: "status",
  approvers: "approval", // group header filters on the approval roll-up
} as const;
const DATE_FILTERS: DateField[] = ["mustStart", "mustCompleted", "documentSubmission"];

// Same symbols as the source workbook.
const APPROVAL_CELL: Record<ApprovalStatus, { sym: string; cls: string; rank: number }> = {
  APPROVED: { sym: "v", cls: "text-emerald-700", rank: 1 },
  PENDING: { sym: "", cls: "", rank: 0 },
};

/**
 * Fixed widths + `table-layout: fixed` keep columns from jumping when filtering/sorting changes the rows.
 * ponytail: static widths; add column resizing (TanStack `enableColumnResizing`) if users need to adjust them.
 */
const W = {
  family: 72, lines: 130, process: 88, items: 112, type: 56, documents: 120, mustStart: 104, mustCompleted: 104,
  documentOwner: 100, documentSubmission: 104, approver: 64, status: 120,
};

export function TaskTable({ data, approverColumns, hasMore, loadingMore, onNearEnd, resetKey, columnsSlot, loading, filters, onFiltersChange, sorting, onSortingChange }: Props) {
  const { t, i18n } = useTranslation();
  const ui = useTaskUI();
  const lang = i18n.language;
  const [visibility, setVisibility] = useState<VisibilityState>(() => storageService.get<VisibilityState>(VIS_KEY) ?? {});
  const approverNames = approverColumns; // decided by the server (Task@index.approverColumns)

  const columns = useMemo<ColumnDef<ValidationTask>[]>(() => {
    const truncated = (v: string | undefined, cls?: string) =>
      v ? <TruncatedText text={v} className={cls} /> : <Dash />;
    const date = (k: DateField): ColumnDef<ValidationTask> => ({
      id: k,
      size: W[k],
      accessorFn: (r) => r[k],
      sortUndefined: "last",
      header: t(`fields.${k}`),
      cell: ({ row }) => {
        const v = row.original[k];
        const src = row.original.source?.cells[k]?.text;
        // a Run ticked Completed: its planned dates read "Done" (the date stays in the tooltip)
        if ((k === "mustStart" || k === "mustCompleted") && runDone(row.original)) return <DonePill date={v} />;
        if (!v) return src ? <span className="text-muted-foreground italic">{src}</span> : <Dash />;
        return <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-medium tabular-nums text-slate-700">{fmtDate(v, lang)}</span>;
      },
    });
    const text = (k: "family" | "lines" | "process" | "items" | "type" | "documents" | "documentOwner", cls?: string): ColumnDef<ValidationTask> => ({
      id: k,
      size: W[k],
      accessorFn: (r) => r[k],
      sortUndefined: "last",
      header: t(`fields.${k}`),
      cell: ({ row }) => truncated(row.original[k], cls),
    });
    const approver = (name: string): ColumnDef<ValidationTask> => ({
      id: APPROVER_PREFIX + name,
      size: W.approver,
      header: name,
      accessorFn: (r) => {
        const a = approverOf(r, name);
        return a ? APPROVAL_CELL[a.status].rank : -1; // not required sorts below pending
      },
      cell: ({ row }) => {
        const a = approverOf(row.original, name);
        if (!a) return null; // Run, or not one of this task's approvers → the cell is shaded instead
        const m = APPROVAL_CELL[a.status];
        return (
          <span
            className={cn("block text-center text-[13px] font-semibold", m.cls)}
            title={`${name}: ${t(`approval.${a?.status ?? "PENDING"}`)}${a?.comment ? ` — ${a.comment}` : ""}`}
          >
            {m.sym}
            {a?.comment && <sup className="ml-px text-[8px] text-muted-foreground">●</sup>}
          </span>
        );
      },
    });
    return [
      text("family", "font-medium"),
      text("lines", "text-primary underline decoration-primary/40 underline-offset-2 group-hover/row:decoration-primary"),
      { ...text("process"), cell: ({ row }) => <ProcessBadge process={row.original.process} /> },
      text("items", "font-semibold text-navy"),
      { ...text("type"), cell: ({ row }) => <TypeBadge type={row.original.type} /> },
      text("documents", "font-mono text-xs"),
      date("mustStart"),
      date("mustCompleted"),
      text("documentOwner"),
      date("documentSubmission"),
      { id: "approvers", header: t("fields.approvers"), columns: approverNames.map(approver) },
      {
        id: "status",
        size: W.status,
        header: t("fields.status"),
        accessorFn: (r) => r.status,
        cell: ({ row }) => <TaskStatusBadge task={row.original} />,
      },
    ];
  }, [t, lang, approverNames]);

  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnVisibility: visibility },
    getRowId: (r) => r.id,
    enableMultiSort: false,
    manualSorting: true,
    onSortingChange: (u) => onSortingChange(typeof u === "function" ? u(sorting) : u),
    onColumnVisibilityChange: (u) =>
      setVisibility((prev) => {
        const next = typeof u === "function" ? u(prev) : u;
        storageService.set(VIS_KEY, next);
        return next;
      }),
    getCoreRowModel: getCoreRowModel(),
  });

  const rows = table.getRowModel().rows;

  // Infinite scroll: ask for the next chunk when the last loaded row is within NEAR px of the viewport bottom
  // (also right after a chunk arrives, in case it does not fill the viewport yet).
  const scroller = useRef<HTMLDivElement>(null);
  const checkEnd = useCallback(() => {
    const el = scroller.current;
    if (el && hasMore && !loadingMore && !loading && el.scrollHeight - el.scrollTop - el.clientHeight < NEAR) onNearEnd();
  }, [hasMore, loadingMore, loading, onNearEnd]);
  useEffect(() => {
    checkEnd();
  }, [checkEnd, data.length]);
  // braces matter: scrollTo() returns a Promise in recent browsers, and React would call it as the cleanup
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [resetKey]);
  const headerGroups = table.getHeaderGroups();

  // Column hover highlight: mark the matching <col> directly (no React re-render per mouse move).
  const colgroupRef = useRef<HTMLTableColElement>(null);
  const hoverCol = useRef<Element | null>(null);
  const setHoverCol = (col: Element | null) => {
    if (col === hoverCol.current) return;
    hoverCol.current?.removeAttribute("data-hover");
    col?.setAttribute("data-hover", "");
    hoverCol.current = col;
  };
  const onBodyMouseOver = (e: MouseEvent) => {
    const td = (e.target as HTMLElement).closest("td");
    setHoverCol(td ? (colgroupRef.current?.children[td.cellIndex] ?? null) : null);
  };
  const leafCols = table.getVisibleLeafColumns();

  const menuFor = (column: Column<ValidationTask>, label: string, center?: boolean, singleLine?: boolean) => {
    const id = column.id;
    let filter: ColumnFilterSpec | undefined;
    if (id in OPTION_FILTERS) {
      const key = OPTION_FILTERS[id as keyof typeof OPTION_FILTERS];
      filter = { kind: "options", field: key, value: filters[key], onChange: (v) => onFiltersChange({ ...filters, [key]: v }) };
    } else if (DATE_FILTERS.includes(id as DateField)) {
      filter = {
        kind: "date",
        value: filters.dates[id as DateField],
        onChange: (v) => onFiltersChange({ ...filters, dates: { ...filters.dates, [id]: v } }),
      };
    }
    const sort = column.getCanSort()
      ? {
          dir: column.getIsSorted() as SortDir,
          onChange: (d: SortDir) => (d ? column.toggleSorting(d === "desc", false) : column.clearSorting()),
        }
      : undefined;
    return <ColumnMenu label={label} center={center} singleLine={singleLine} sort={sort} filter={filter} />;
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-400 bg-card shadow-sm">
      {loading && <LoadingOverlay />}
      {/* the Columns menu needs the table instance but lives in the page toolbar */}
      {columnsSlot && createPortal(<VisibilityMenu table={table} />, columnsSlot)}
      <div ref={scroller} onScroll={checkEnd} className="min-h-0 flex-1 overflow-auto">
        <table className="table-fixed border-separate border-spacing-0 text-[13px]" style={{ width: table.getTotalSize(), minWidth: "100%" }}>
          <colgroup ref={colgroupRef}>
            {leafCols.map((c) => (
              <col key={c.id} style={{ width: c.getSize() }} className="transition-colors data-[hover]:bg-primary/[0.06]" />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-10 bg-blue-50">
            {headerGroups.map((hg, depth) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => {
                  // Ungrouped columns span both header rows (like the merged "Approvers" header in the workbook).
                  if (depth > 0 && h.column.depth === 0) return null;
                  const rowSpan = h.isPlaceholder ? headerGroups.length - depth : 1;
                  const isGroup = h.subHeaders.length > 0 && !h.isPlaceholder;
                  const isApprover = h.column.id.startsWith(APPROVER_PREFIX);
                  const label = typeof h.column.columnDef.header === "string" ? h.column.columnDef.header : "";
                  const sorted = h.column.getIsSorted();
                  return (
                    <th
                      key={h.id}
                      colSpan={h.colSpan}
                      rowSpan={rowSpan}
                      aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                      className={cn(
                        "border-r border-b px-1.5 py-1 text-left align-middle text-[13px] font-semibold text-navy border-blue-200",
                        h.column.id === "status" && "border-r-0",
                        (isGroup || isApprover) && "text-center",
                        isGroup && "h-7",
                        rowSpan === 1 && !isGroup && "h-8",
                        rowSpan > 1 && "h-[60px]",
                      )}
                    >
                      {isGroup
                          ? menuFor(h.column, label, true)
                          : menuFor(h.column, label, isApprover, isApprover)}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody onMouseOver={onBodyMouseOver} onMouseLeave={() => setHoverCol(null)}>
            {rows.map((r) => (
              <tr
                key={r.id}
                tabIndex={0}
                onClick={() => ui.openView(r.original)}
                onKeyDown={(e) => e.key === "Enter" && ui.openView(r.original)}
                className={cn("group/row cursor-pointer transition-colors hover:bg-accent/60 focus-visible:bg-accent")}
              >
                {r.getVisibleCells().map((c) => {
                  const isApprover = c.column.id.startsWith(APPROVER_PREFIX);
                  // Run, or this approver wasn't picked for the task → shaded, nothing to sign
                  const noSignOff = isApprover && !approverOf(r.original, c.column.id.slice(APPROVER_PREFIX.length));
                  return (
                    <td
                      key={c.id}
                      title={noSignOff ? t("tasks:table.approvalNotRequired") : undefined}
                      className={cn(
                        "h-9 overflow-hidden border-b px-2 whitespace-nowrap",
                        isApprover && "border-l border-l-slate-100 px-0",
                        noSignOff && "border-l-slate-400 bg-slate-300",
                      )}
                    >
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && !loading && (
          <div className="sticky left-0 flex w-full flex-col items-center justify-center gap-1 py-16 text-center">
            <p className="text-sm font-medium">{t("empty.noTasks")}</p>
            <p className="text-xs text-muted-foreground">{t("empty.noTasksHint")}</p>
          </div>
        )}
        {loadingMore && (
          <div role="status" className="sticky left-0 flex items-center justify-center gap-2 py-3 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {t("app.loading")}
          </div>
        )}
      </div>
    </div>
  );
}

function VisibilityMenu({ table }: { table: Table<ValidationTask> }) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <Settings2 /> {t("tasks:table.columns")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-96 w-52 overflow-y-auto">
        <DropdownMenuLabel className="text-xs">{t("tasks:table.toggleColumns")}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {table
          .getAllLeafColumns()
          .filter((c) => c.getCanHide())
          .map((c) => (
            <DropdownMenuCheckboxItem key={c.id} checked={c.getIsVisible()} onCheckedChange={(v) => c.toggleVisibility(!!v)} onSelect={(e) => e.preventDefault()}>
              {c.id.startsWith(APPROVER_PREFIX) ? `${t("fields.approvers")} · ${c.id.slice(APPROVER_PREFIX.length)}` : t(`fields.${c.id}`)}
            </DropdownMenuCheckboxItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Dash() {
  return <span className="text-muted-foreground/50">—</span>;
}
