import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshButton } from "@/components/common/RefreshButton";
import { useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Download, Plus, Upload, X } from "lucide-react";
import type { DateField, TaskFilters } from "@/types";
import { useAuth } from "@/app/providers/AuthProvider";
import { filtersFromParams } from "@/lib/taskLogic";
import {
  taskService,
  type TaskPage,
  type TaskSort,
} from "@/services/data/taskService";
import { useDebounced } from "@/hooks/useServerQuery";
import { notifyError } from "@/app/providers/AppDataProvider";
import type { SortingState } from "@tanstack/react-table";
import { useTaskEvents } from "@/services/data/taskEvents";
import { FilterBar } from "@/components/common/FilterBar";
import { Button } from "@/components/ui/button";
import { TaskTable } from "./components/TaskTable";
import { ImportDialog } from "./components/ImportDialog";
import { ExportDialog } from "./components/ExportDialog";
import { useTaskUI } from "./TaskUIProvider";
import { fmtDate } from "@/lib/dates";

/** Rows per request — the next chunk loads when the user scrolls close to the end. */
const CHUNK = 100;

type TaskData = Omit<TaskPage, "page" | "pageSize"> & {
  loading: false | "reset" | "more";
}; // reset = first chunk (filters changed / first load)

// ponytail: import/export temporarily hidden; flip to true to restore.
const SHOW_IMPORT_EXPORT = false;

export function TasksPage() {
  const { t } = useTranslation();

  const ui = useTaskUI();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState<TaskFilters>(() =>
    filtersFromParams(params),
  );
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // Dashboard drill-down links arrive as query params.
  useEffect(() => {
    if (params.size) {
      setFilters(filtersFromParams(params));
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  // Search, filters and sort run on the server. Rows load in chunks (infinite scroll): one Task@index call per chunk,
  // the next one when the user scrolls close to the last loaded row.
  const [sorting, setSorting] = useState<SortingState>([]);
  const search = useDebounced(filters.search);
  const query = useMemo(() => ({ ...filters, search }), [filters, search]);
  const sort: TaskSort | undefined = sorting[0]
    ? { by: sorting[0].id, dir: sorting[0].desc ? "desc" : "asc" }
    : undefined;
  const queryKey = JSON.stringify([query, sort]);
  const [data, setData] = useState<TaskData>({
    rows: [],
    total: 0,
    totalAll: 0,
    approverColumns: [],
    loading: "reset",
  });
  const reqId = useRef(0);

  const load = useCallback(
    async (offset: number) => {
      const id = ++reqId.current; // a newer request (e.g. filters changed) makes this one stale
      setData((d) => ({ ...d, loading: offset === 0 ? "reset" : "more" }));
      try {
        const p = await taskService.list(
          query,
          sort,
          offset / CHUNK + 1,
          CHUNK,
        );
        if (id !== reqId.current) return;
        setData((d) => ({
          ...p,
          rows: offset === 0 ? p.rows : [...d.rows, ...p.rows],
          loading: false,
        }));
      } catch (e) {
        if (id !== reqId.current) return;
        setData((d) => ({ ...d, loading: false }));
        notifyError(e);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queryKey captures `query` and `sort`
    [queryKey],
  );
  useEffect(() => {
    load(0);
  }, [load]);
  const hasMore = data.rows.length < data.total;
  const loadMore = useCallback(() => {
    if (!data.loading && hasMore) load(data.rows.length);
  }, [data.loading, data.rows.length, hasMore, load]);

  // Silent refresh (button / every 10 s / deletes, creates, imports): re-read every chunk loaded so far, no overlay.
  const [refreshing, setRefreshing] = useState(false);
  const [columnsSlot, setColumnsSlot] = useState<HTMLSpanElement | null>(null);
  const refresh = useCallback(async () => {
    if (data.loading) return;
    const id = ++reqId.current;
    setRefreshing(true);
    try {
      const n = Math.max(1, Math.ceil(data.rows.length / CHUNK));
      const pages = await Promise.all(
        Array.from({ length: n }, (_, i) =>
          taskService.list(query, sort, i + 1, CHUNK),
        ),
      );
      if (id === reqId.current)
        setData({
          ...pages[0],
          rows: pages.flatMap((p) => p.rows),
          loading: false,
        });
    } catch (e) {
      notifyError(e);
    } finally {
      setRefreshing(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queryKey captures `query` and `sort`
  }, [data.loading, data.rows.length, queryKey]);

  // Edits / approvals swap the task in the loaded rows (no request); deletes / creates / imports refresh.
  useTaskEvents((e) => {
    if (e.type === "upsert")
      setData((d) => ({
        ...d,
        rows: d.rows.map((r) => (r.id === e.task.id ? e.task : r)),
      }));
    else refresh();
  });

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* One toolbar row: search + active filter chips on the left, actions on the right. Field filters live in the table header. */}
      <FilterBar value={filters} onChange={setFilters} fields={[]}>
        <ActiveFilterChips filters={filters} onChange={setFilters} />
        <RefreshButton
          onRefresh={refresh}
          loading={refreshing || !!data.loading}
          seconds={10}
        />
        <span ref={setColumnsSlot} className="contents" />
        <span className="rounded-md border bg-card px-2 py-1 text-xs text-muted-foreground tabular-nums">
          {t("tasks:showing", { loaded: data.rows.length, total: data.total })}
        </span>
        {SHOW_IMPORT_EXPORT && can.import && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setImportOpen(true)}
          >
            <Upload /> {t("actions.import")}
          </Button>
        )}
        {SHOW_IMPORT_EXPORT && (
          <Button variant="outline" size="sm" onClick={() => setExportOpen(true)}>
            <Download /> {t("actions.export")}
          </Button>
        )}
        {can.edit && (
          <Button size="sm" onClick={() => ui.openCreate()}>
            <Plus /> {t("tasks:newTask")}
          </Button>
        )}
      </FilterBar>

      <TaskTable
        data={data.rows}
        columnsSlot={columnsSlot}
        approverColumns={data.approverColumns}
        hasMore={hasMore}
        loadingMore={data.loading === "more"}
        onNearEnd={loadMore}
        resetKey={queryKey}
        loading={data.loading === "reset"}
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
        filteredCount={data.total}
        totalCount={data.totalAll}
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

function ActiveFilterChips({
  filters,
  onChange,
}: {
  filters: TaskFilters;
  onChange(f: TaskFilters): void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const range = (from: string, to: string) =>
    `${fmtDate(from, lang) || "…"} – ${fmtDate(to, lang) || "…"}`;
  const chips: { key: string; label: string; clear(): void }[] = [];
  for (const [k, field] of CHIP_FIELDS) {
    const vals = filters[k];
    if (!vals.length) continue;
    const shown = vals.map((v) =>
      k === "status"
        ? t(`status.${v}`)
        : k === "approval"
          ? t(`approvalSummary.${v}`)
          : v,
    );
    chips.push({
      key: k,
      label: `${t(`fields.${field}`)}: ${shown.join(", ")}`,
      clear: () => onChange({ ...filters, [k]: [] }),
    });
  }
  for (const [f, r] of Object.entries(filters.dates) as [
    DateField,
    { from: string; to: string } | undefined,
  ][])
    if (r && (r.from || r.to))
      chips.push({
        key: f,
        label: `${t(`fields.${f}`)}: ${range(r.from, r.to)}`,
        clear: () =>
          onChange({ ...filters, dates: { ...filters.dates, [f]: undefined } }),
      });
  if (filters.dateFrom || filters.dateTo)
    chips.push({
      key: "window",
      label: `${t("filters.dateRange")}: ${range(filters.dateFrom, filters.dateTo)}`,
      clear: () => onChange({ ...filters, dateFrom: "", dateTo: "" }),
    });
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {chips.map((c) => (
        <span
          key={c.key}
          className="inline-flex max-w-96 items-center gap-1 rounded-full border border-primary/30 bg-accent py-0.5 pr-1 pl-2.5 text-xs text-accent-foreground"
        >
          <span className="truncate whitespace-pre">{c.label}</span>
          <button
            type="button"
            onClick={c.clear}
            aria-label={t("actions.clear")}
            className="rounded-full p-0.5 hover:bg-primary/10"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
    </div>
  );
}
