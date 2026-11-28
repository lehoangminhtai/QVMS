import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshButton } from "@/components/common/RefreshButton";
import { useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Download, Plus, Upload, X } from "lucide-react";
import type { DateField, TaskFilters, ValidationTask } from "@/types";
import { useAuth } from "@/app/providers/AuthProvider";
import { filtersFromParams } from "@/lib/taskLogic";
import { taskService, type TaskSort } from "@/services/data/taskService";
import { useDebounced, useServerQuery } from "@/hooks/useServerQuery";
import type { PaginationState, SortingState } from "@tanstack/react-table";
import { useTaskEvents } from "@/services/data/taskEvents";
import { FilterBar } from "@/components/common/FilterBar";
import { Button } from "@/components/ui/button";
import { TaskTable } from "./components/TaskTable";
import { ImportDialog } from "./components/ImportDialog";
import { ExportDialog } from "./components/ExportDialog";
import { useTaskUI } from "./TaskUIProvider";
import { fmtDate } from "@/lib/dates";

export function TasksPage() {
  const { t } = useTranslation();

  const ui = useTaskUI();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState<TaskFilters>(() => filtersFromParams(params));
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // Dashboard drill-down links arrive as query params.
  useEffect(() => {
    if (params.size) {
      setFilters(filtersFromParams(params));
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  // Search, filters, sort AND pagination run on the server — one Task@index call per page shown.
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 25 });
  const search = useDebounced(filters.search);
  const query = { ...filters, search };
  const sort: TaskSort | undefined = sorting[0] ? { by: sorting[0].id, dir: sorting[0].desc ? "desc" : "asc" } : undefined;
  const queryKey = JSON.stringify([query, sort]);
  // new filters / sort → back to page 1 (same render, so only one request goes out)
  const [lastKey, setLastKey] = useState(queryKey);
  if (lastKey !== queryKey) {
    setLastKey(queryKey);
    if (pagination.pageIndex) setPagination((p) => ({ ...p, pageIndex: 0 }));
  }
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);
  const { data: page, loading, refreshing } = useServerQuery(JSON.stringify([queryKey, pagination]), () => taskService.list(query, sort, pagination.pageIndex + 1, pagination.pageSize), tick);

  // Edits / approvals patch the visible page from the server's copy (no request); deletes / creates re-query this page.
  const [patched, setPatched] = useState<Record<string, ValidationTask>>({});
  useEffect(() => setPatched({}), [page]);
  useTaskEvents((e) => {
    if (e.type === "upsert") setPatched((m) => ({ ...m, [e.task.id]: e.task }));
    else setTick((n) => n + 1);
  });
  const rows = useMemo(() => (page?.rows ?? []).map((r) => patched[r.id] ?? r), [page, patched]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* One toolbar row: search + active filter chips on the left, actions on the right. Field filters live in the table header. */}
      <FilterBar value={filters} onChange={setFilters} fields={[]}>
        <ActiveFilterChips filters={filters} onChange={setFilters} />
        <RefreshButton onRefresh={refresh} loading={refreshing} seconds={10} />
        {can.import && (
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            <Upload /> {t("actions.import")}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => setExportOpen(true)}>
          <Download /> {t("actions.export")}
        </Button>
        {can.edit && (
          <Button size="sm" onClick={() => ui.openCreate()}>
            <Plus /> {t("tasks:newTask")}
          </Button>
        )}
      </FilterBar>

      <TaskTable
        data={rows}
        total={page?.total ?? 0}
        totalAll={page?.totalAll ?? 0}
        approverColumns={page?.approverColumns ?? []}
        pagination={pagination}
        onPaginationChange={setPagination}
        loading={loading}
        filters={filters}
        onFiltersChange={setFilters}
        sorting={sorting}
        onSortingChange={setSorting}
      />

      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        filters={query}
        sort={sort}
        filteredCount={page?.total ?? 0}
        totalCount={page?.totalAll ?? 0}
      />
    </div>
  );
}

const CHIP_FIELDS = [
  ["family", "family"],
  ["lines", "lines"],
  ["process", "process"],
  ["items", "items"],
  ["type", "type"],
  ["owner", "documentOwner"],
  ["status", "status"],
  ["approval", "approval"],
] as const;

function ActiveFilterChips({ filters, onChange }: { filters: TaskFilters; onChange(f: TaskFilters): void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const range = (from: string, to: string) => `${fmtDate(from, lang) || "…"} – ${fmtDate(to, lang) || "…"}`;
  const chips: { key: string; label: string; clear(): void }[] = [];
  for (const [k, field] of CHIP_FIELDS) {
    const vals = filters[k];
    if (!vals.length) continue;
    const shown = vals.map((v) => (k === "status" ? t(`status.${v}`) : k === "approval" ? t(`approvalSummary.${v}`) : v));
    chips.push({ key: k, label: `${t(`fields.${field}`)}: ${shown.join(", ")}`, clear: () => onChange({ ...filters, [k]: [] }) });
  }
  for (const [f, r] of Object.entries(filters.dates) as [DateField, { from: string; to: string } | undefined][])
    if (r && (r.from || r.to))
      chips.push({ key: f, label: `${t(`fields.${f}`)}: ${range(r.from, r.to)}`, clear: () => onChange({ ...filters, dates: { ...filters.dates, [f]: undefined } }) });
  if (filters.dateFrom || filters.dateTo)
    chips.push({ key: "window", label: `${t("filters.dateRange")}: ${range(filters.dateFrom, filters.dateTo)}`, clear: () => onChange({ ...filters, dateFrom: "", dateTo: "" }) });
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {chips.map((c) => (
        <span key={c.key} className="inline-flex max-w-96 items-center gap-1 rounded-full border border-primary/30 bg-accent py-0.5 pr-1 pl-2.5 text-xs text-accent-foreground">
          <span className="truncate whitespace-pre">{c.label}</span>
          <button type="button" onClick={c.clear} aria-label={t("actions.clear")} className="rounded-full p-0.5 hover:bg-primary/10">
            <X className="size-3" />
          </button>
        </span>
      ))}
    </div>
  );
}
