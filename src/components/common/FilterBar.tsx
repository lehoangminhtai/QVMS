import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CalendarRange, RotateCcw, Search, X } from "lucide-react";
import type { TaskFilters } from "@/types";
import { activeFilterCount, emptyFilters } from "@/lib/taskLogic";
import { fmtDate } from "@/lib/dates";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import { MultiSelect } from "./MultiSelect";
import { cn } from "@/lib/utils";

export type FilterField = "family" | "lines" | "process" | "items" | "type" | "owner" | "status" | "approval" | "dateRange";

interface Props {
  value: TaskFilters;
  onChange(v: TaskFilters): void;
  fields: FilterField[];
  search?: boolean;
  children?: ReactNode; // trailing actions
  /** search box width (default w-60) — narrower on crowded toolbars */
  searchClassName?: string;
}

export function FilterBar({ value, onChange, fields, search = true, children, searchClassName = "w-60" }: Props) {
  const { t, i18n } = useTranslation();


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
            className={cn("h-8 pl-8 text-sm", searchClassName)}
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
                className={cn("h-8 gap-1 px-2.5 font-normal", hasRange && "border-primary/40 bg-accent")}
              >
                <CalendarRange className="size-3.5 text-muted-foreground" />
                <span className="text-foreground/80">{t("filters.dateRange")}</span>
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
            field={f}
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
