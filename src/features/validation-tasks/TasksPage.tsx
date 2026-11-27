import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Download, Plus, Upload, X } from "lucide-react";
import type { DateField, TaskFilters } from "@/types";
import { useAppData } from "@/app/providers/AppDataProvider";
import { applyFilters, filtersFromParams } from "@/lib/taskLogic";
import { FilterBar } from "@/components/common/FilterBar";
import { Button } from "@/components/ui/button";
import { TaskTable } from "./components/TaskTable";
import { ImportDialog } from "./components/ImportDialog";
import { ExportDialog } from "./components/ExportDialog";
import { useTaskUI } from "./TaskUIProvider";
import { fmtDate } from "@/lib/dates";

export function TasksPage() {
  const { t } = useTranslation();
  const { tasks } = useAppData();
  const ui = useTaskUI();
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

  const filtered = useMemo(() => applyFilters(tasks, filters), [tasks, filters]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* One toolbar row: search + active filter chips on the left, actions on the right. Field filters live in the table header. */}
      <FilterBar value={filters} onChange={setFilters} fields={[]}>
        <ActiveFilterChips filters={filters} onChange={setFilters} />
        <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
          <Upload /> {t("actions.import")}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setExportOpen(true)}>
          <Download /> {t("actions.export")}
        </Button>
        <Button size="sm" onClick={() => ui.openCreate()}>
          <Plus /> {t("tasks:newTask")}
        </Button>
      </FilterBar>

      <TaskTable data={filtered} total={tasks.length} filters={filters} onFiltersChange={setFilters} />

      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} filtered={filtered} />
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
