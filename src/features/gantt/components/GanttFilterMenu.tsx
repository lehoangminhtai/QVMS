import { useTranslation } from "react-i18next";
import { Filter, RotateCcw } from "lucide-react";
import type { TaskFilters } from "@/types";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiSelect } from "@/components/common/MultiSelect";
import { activeFilterCount } from "@/lib/taskLogic";
import { cn } from "@/lib/utils";

const FIELDS = [
  ["family", "fields.family"],
  ["lines", "fields.lines"],
  ["process", "fields.process"],
  ["status", "fields.status"],
  ["owner", "fields.documentOwner"],
] as const;

/** Funnel in the Gantt header corner: all field filters in one popover (search stays in the toolbar). */
export function GanttFilterMenu({ value, onChange }: { value: TaskFilters; onChange(f: TaskFilters): void }) {
  const { t } = useTranslation();
  const count = activeFilterCount({ ...value, search: "" });
  const clear = () =>
    onChange({ ...value, family: [], lines: [], process: [], status: [], owner: [], dateFrom: "", dateTo: "" });

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("gantt:filters")}
          title={t("gantt:filters")}
          className={cn(
            "inline-flex h-6 shrink-0 items-center gap-1 rounded border px-1.5 text-[11px]",
            count ? "border-primary bg-primary text-white hover:bg-primary/90" : "bg-card text-foreground hover:bg-accent",
          )}
        >
          <Filter className="size-3" />
          {count > 0 && <span className="tabular-nums">{count}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-semibold">{t("gantt:filters")}</p>
          {count > 0 && (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={clear}>
              <RotateCcw className="size-3" /> {t("filters.reset")}
            </Button>
          )}
        </div>
        <div className="space-y-2.5 p-3">
          {FIELDS.map(([key, label]) => (
            <div key={key} className="grid grid-cols-[96px_1fr] items-center gap-2">
              <Label className="text-xs text-muted-foreground">{t(label)}</Label>
              <MultiSelect
                label={value[key].length ? "" : t("gantt:all")}
                field={key}
                value={value[key]}
                onChange={(v) => onChange({ ...value, [key]: v })}
                className="w-full max-w-none justify-between"
              />
            </div>
          ))}
          <div className="grid grid-cols-[96px_1fr] items-start gap-2">
            <Label className="pt-2 text-xs text-muted-foreground">{t("filters.dateRange")}</Label>
            <div className="space-y-1">
              {/* stacked: side by side the native date inputs clip the year */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-8 shrink-0 text-[11px] text-muted-foreground">{t("filters.from")}</span>
                  <Input type="date" aria-label={t("filters.from")} className="h-8 px-2 text-xs" value={value.dateFrom} onChange={(e) => onChange({ ...value, dateFrom: e.target.value })} />
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-8 shrink-0 text-[11px] text-muted-foreground">{t("filters.to")}</span>
                  <Input type="date" aria-label={t("filters.to")} className="h-8 px-2 text-xs" value={value.dateTo} min={value.dateFrom || undefined} onChange={(e) => onChange({ ...value, dateTo: e.target.value })} />
                </div>
              </div>
              <p className="text-[10px] text-muted-foreground">{t("filters.dateRangeHint")}</p>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
