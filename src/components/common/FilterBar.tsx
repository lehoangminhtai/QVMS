import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CalendarRange, RotateCcw, Search, X } from "lucide-react";
import type { TaskFilters } from "@/types";
import { APPROVAL_SUMMARIES, TASK_STATUSES } from "@/types";
import { useAppData } from "@/app/providers/AppDataProvider";
import { activeFilterCount, emptyFilters, uniqueSorted } from "@/lib/taskLogic";
import { fmtDate } from "@/lib/dates";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import { MultiSelect, type Option } from "./MultiSelect";
import { cn } from "@/lib/utils";

export type FilterField = "family" | "lines" | "process" | "items" | "type" | "owner" | "status" | "approval" | "dateRange";

interface Props {
  value: TaskFilters;
  onChange(v: TaskFilters): void;
  fields: FilterField[];
  search?: boolean;
  children?: ReactNode; // trailing actions
}

/** Filter option lists from master data + values present in tasks. */
export function useFilterOptions() {
  const { t } = useTranslation();
  const { tasks, master } = useAppData();
  return useMemo(() => {
    const plain = (vals: (string | undefined)[]): Option[] => vals.filter(Boolean).map((v) => ({ value: v!, label: v! }));
    const merge = (a: string[], b: (string | undefined)[]) => uniqueSorted([...a, ...b]);
    return {
      family: plain(merge(master.families, tasks.map((x) => x.family))),
      lines: plain(merge(master.lines, tasks.map((x) => x.lines))),
      process: plain([...new Set([...master.processes, ...tasks.map((x) => x.process)])]),
      items: plain([...new Set([...master.items.map((i) => i.name), ...tasks.map((x) => x.items)])]),
      type: plain(["Doc", "Run"]),
      owner: plain(merge(master.owners, tasks.map((x) => x.documentOwner))),
      status: TASK_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })),
      approval: APPROVAL_SUMMARIES.map((s) => ({ value: s, label: t(`approvalSummary.${s}`) })),
    };
  }, [tasks, master, t]);
}

export function FilterBar({ value, onChange, fields, search = true, children }: Props) {
  const { t, i18n } = useTranslation();

  const opts = useFilterOptions();

  const set = <K extends keyof TaskFilters>(k: K, v: TaskFilters[K]) => onChange({ ...value, [k]: v });
  const count = activeFilterCount(value);
  const hasRange = !!(value.dateFrom || value.dateTo);
  const fieldLabel: Record<Exclude<FilterField, "dateRange">, string> = {
    family: t("fields.family"),
    lines: t("fields.lines"),
    process: t("fields.process"),
    items: t("fields.items"),
    type: t("fields.type"),
    owner: t("fields.documentOwner"),
    status: t("fields.status"),
    approval: t("fields.approval"),
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {search && (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={value.search}
            onChange={(e) => set("search", e.target.value)}
            placeholder={t("filters.searchPlaceholder")}
            aria-label={t("actions.search")}
            className="h-8 w-60 pl-8 text-sm"
          />
          {value.search && (
            <button
              aria-label={t("actions.clear")}
              onClick={() => set("search", "")}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      )}
      {fields.map((f) =>
        f === "dateRange" ? (
          <Popover key={f}>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className={cn("h-8 gap-1 border-dashed px-2.5 font-normal", hasRange && "border-solid border-primary/40 bg-accent")}
              >
                <CalendarRange className="size-3.5 text-muted-foreground" />
                <span className="text-muted-foreground">{t("filters.dateRange")}</span>
                {hasRange && (
                  <span className="font-medium text-accent-foreground">
                    : {fmtDate(value.dateFrom, i18n.language) || "…"} – {fmtDate(value.dateTo, i18n.language) || "…"}
                  </span>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 space-y-3">
              <p className="text-xs text-muted-foreground">{t("filters.dateRangeHint")}</p>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">{t("filters.from")}</Label>
                  <Input type="date" className="h-8" value={value.dateFrom} onChange={(e) => set("dateFrom", e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("filters.to")}</Label>
                  <Input type="date" className="h-8" value={value.dateTo} min={value.dateFrom || undefined} onChange={(e) => set("dateTo", e.target.value)} />
                </div>
              </div>
              {hasRange && (
                <Button variant="ghost" size="sm" className="h-7 w-full text-xs" onClick={() => onChange({ ...value, dateFrom: "", dateTo: "" })}>
                  {t("actions.clear")}
                </Button>
              )}
            </PopoverContent>
          </Popover>
        ) : (
          <MultiSelect
            key={f}
            label={fieldLabel[f]}
            options={opts[f]}
            value={value[f]}
            onChange={(v) => set(f, v as never)}
          />
        ),
      )}
      {count > 0 && (
        <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={() => onChange(emptyFilters())}>
          <RotateCcw className="size-3.5" />
          {t("filters.reset")} ({count})
        </Button>
      )}
      {children && <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">{children}</div>}
    </div>
  );
}
