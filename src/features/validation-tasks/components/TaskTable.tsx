import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type PaginationState,
  type SortingState,
  type Table,
  type VisibilityState,
} from "@tanstack/react-table";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Settings2 } from "lucide-react";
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
import { StatusBadge } from "@/components/common/StatusBadge";
import { SimpleSelect } from "@/components/common/SimpleSelect";
import { TruncatedText } from "@/components/common/TruncatedText";
import { LoadingOverlay } from "@/components/common/LoadingOverlay";
import { displayStatus, isScheduleDerived } from "@/lib/taskLogic";
import { fmtDate } from "@/lib/dates";
import { storageService } from "@/services/data/storageService";
import { cn } from "@/lib/utils";
import { useTaskUI } from "../TaskUIProvider";
import { ColumnMenu, type ColumnFilterSpec, type SortDir } from "./ColumnMenu";

interface Props {
  data: ValidationTask[]; // ONE page, already searched / filtered / sorted by the server
  total: number; // rows matching the filters (all pages)
  totalAll: number; // all tasks before filtering
  approverColumns: string[]; // approver columns, in order (server)
  pagination: PaginationState; // server-side: changing it fetches another page
  onPaginationChange(p: PaginationState): void;
  loading?: boolean;
  filters: TaskFilters;
  onFiltersChange(f: TaskFilters): void;
  sorting: SortingState; // sent to the server; the table does not sort locally
  onSortingChange(s: SortingState): void;
}

const VIS_KEY = "tasks.columns";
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

// Same symbols as the source workbook ("x" = rejected is the app's export convention).
const APPROVAL_CELL: Record<ApprovalStatus, { sym: string; cls: string; rank: number }> = {
  APPROVED: { sym: "v", cls: "text-emerald-700", rank: 3 },
  NEEDS_REVIEW: { sym: "?", cls: "text-amber-600", rank: 2 },
  REJECTED: { sym: "x", cls: "text-red-600", rank: 1 },
  PENDING: { sym: "", cls: "", rank: 0 },
};

/**
 * Fixed widths + `table-layout: fixed` keep columns from jumping when filtering/sorting changes the rows.
 * ponytail: static widths; add column resizing (TanStack `enableColumnResizing`) if users need to adjust them.
 */
const W = {
  family: 72, lines: 130, process: 88, items: 128, type: 72, documents: 120, mustStart: 96, mustCompleted: 96,
  documentOwner: 100, documentSubmission: 100, approver: 64, status: 120,
};

export function TaskTable({ data, total, totalAll, approverColumns, pagination, onPaginationChange, loading, filters, onFiltersChange, sorting, onSortingChange }: Props) {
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
        return v ? <span className="tabular-nums">{fmtDate(v, lang)}</span> : src ? <span className="text-muted-foreground italic">{src}</span> : <Dash />;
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
      accessorFn: (r) => APPROVAL_CELL[r.approvers.find((a) => a.name === name)?.status ?? "PENDING"].rank,
      cell: ({ row }) => {
        const a = row.original.approvers.find((x) => x.name === name);
        const m = APPROVAL_CELL[a?.status ?? "PENDING"];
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
      text("process"),
      text("items", "font-medium text-navy"),
      text("type"),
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
        accessorFn: (r) => displayStatus(r),
        cell: ({ row }) => <StatusBadge status={displayStatus(row.original)} derived={isScheduleDerived(row.original)} />,
      },
    ];
  }, [t, lang, approverNames]);

  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnVisibility: visibility, pagination },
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
    manualPagination: true,
    pageCount: Math.max(1, Math.ceil(total / pagination.pageSize)),
    onPaginationChange: (u) => onPaginationChange(typeof u === "function" ? u(pagination) : u),
    getCoreRowModel: getCoreRowModel(),
  });

  const rows = table.getRowModel().rows;
  const pageCount = Math.max(1, table.getPageCount());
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
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
      {loading && <LoadingOverlay />}
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="table-fixed border-separate border-spacing-0 text-[13px]" style={{ width: table.getTotalSize(), minWidth: "100%" }}>
          <colgroup ref={colgroupRef}>
            {leafCols.map((c) => (
              <col key={c.id} style={{ width: c.getSize() }} className="transition-colors data-[hover]:bg-primary/[0.06]" />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-10 bg-muted">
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
                        "border-r border-b px-1.5 py-1 text-left align-middle text-xs font-medium text-muted-foreground",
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
                onClick={() => ui.openView(r.original, data)}
                onKeyDown={(e) => e.key === "Enter" && ui.openView(r.original, data)}
                className={cn("group/row cursor-pointer transition-colors hover:bg-accent/60 focus-visible:bg-accent")}
              >
                {r.getVisibleCells().map((c) => (
                  <td
                    key={c.id}
                    className={cn(
                      "h-9 overflow-hidden border-b px-2 whitespace-nowrap",
                      c.column.id.startsWith(APPROVER_PREFIX) && "border-l border-l-slate-100 px-0",
                    )}
                  >
                    {flexRender(c.column.columnDef.cell, c.getContext())}
                  </td>
                ))}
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
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t px-3 py-2 text-xs text-muted-foreground">
        <VisibilityMenu table={table} />
        <span className="tabular-nums">{t("tasks:showing", { shown: total, total: totalAll })}</span>
        <span className="hidden lg:inline">{t("tasks:table.approverLegend")}</span>
        <div className="ml-auto flex items-center gap-2">
          <span>{t("tasks:table.rowsPerPage")}</span>
          <SimpleSelect
            className="h-7 w-20"
            value={String(pagination.pageSize)}
            onChange={(v) => onPaginationChange({ pageIndex: 0, pageSize: Number(v) })}
            options={["25", "50", "100", "200"].map((v) => ({ value: v, label: v }))}
          />
          <span className="tabular-nums">{t("tasks:table.page", { page: pagination.pageIndex + 1, total: pageCount })}</span>
          <div className="flex">
            <PageBtn label={t("tasks:table.first")} onClick={() => table.firstPage()} disabled={!table.getCanPreviousPage()} icon={<ChevronsLeft />} />
            <PageBtn label={t("actions.previous")} onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()} icon={<ChevronLeft />} />
            <PageBtn label={t("actions.next")} onClick={() => table.nextPage()} disabled={!table.getCanNextPage()} icon={<ChevronRight />} />
            <PageBtn label={t("tasks:table.last")} onClick={() => table.lastPage()} disabled={!table.getCanNextPage()} icon={<ChevronsRight />} />
          </div>
        </div>
      </div>
    </div>
  );
}

function VisibilityMenu({ table }: { table: Table<ValidationTask> }) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 text-xs">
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

function PageBtn({ label, onClick, disabled, icon }: { label: string; onClick(): void; disabled: boolean; icon: ReactNode }) {
  return (
    <Button variant="ghost" size="icon-sm" className="size-7" onClick={onClick} disabled={disabled} aria-label={label} title={label}>
      {icon}
    </Button>
  );
}

function Dash() {
  return <span className="text-muted-foreground/50">—</span>;
}
