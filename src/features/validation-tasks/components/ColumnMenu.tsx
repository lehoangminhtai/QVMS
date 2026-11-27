import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowDownWideNarrow, ArrowUp, ArrowUpNarrowWide, Filter, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { OptionList } from "@/components/common/MultiSelect";
import type { OptionField } from "@/types";
import { TruncatedText } from "@/components/common/TruncatedText";
import { cn } from "@/lib/utils";

export type SortDir = false | "asc" | "desc";
type DateRange = { from: string; to: string };

export type ColumnFilterSpec =
  | { kind: "options"; field: OptionField; value: string[]; onChange(v: string[]): void }
  | { kind: "date"; value?: DateRange; onChange(v: DateRange): void };

interface Props {
  label: string;
  center?: boolean;
  singleLine?: boolean; // short names (approvers): one line, never wrapped
  sort?: { dir: SortDir; onChange(dir: SortDir): void };
  filter?: ColumnFilterSpec;
}

/** Table header cell content: label + one popover holding sort and filter. */
export function ColumnMenu({ label, center, singleLine, sort, filter }: Props) {
  const { t } = useTranslation();
  const filterCount = !filter ? 0 : filter.kind === "options" ? filter.value.length : filter.value && (filter.value.from || filter.value.to) ? 1 : 0;

  const labelEl = <TruncatedText text={label} lines={singleLine ? 1 : 2} className="leading-tight" />;
  if (!sort && !filter) return <div className={cn("flex items-center", center && "justify-center text-center")}>{labelEl}</div>;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "group flex w-full min-w-0 items-center gap-1 rounded px-1 py-0.5 text-left hover:bg-slate-200/70 hover:text-foreground data-[state=open]:bg-slate-200/70",
            center && "justify-center text-center",
            (sort?.dir || filterCount > 0) && "text-primary",
          )}
        >
          {labelEl}
          <span className="flex shrink-0 items-center gap-0.5">
            {sort?.dir === "asc" && <ArrowUp className="size-3 text-primary" aria-label={t("tasks:table.sortAsc")} />}
            {sort?.dir === "desc" && <ArrowDown className="size-3 text-primary" aria-label={t("tasks:table.sortDesc")} />}
            {filter &&
              (filterCount > 0 ? (
                <span className="inline-flex size-4 items-center justify-center rounded bg-primary text-white" aria-label={t("tasks:table.filter")}>
                  <Filter className="size-2.5" />
                </span>
              ) : (
                <Filter className="size-3 text-muted-foreground/50 group-hover:text-muted-foreground" aria-label={t("tasks:table.filter")} />
              ))}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        <p className="border-b px-3 py-2 text-xs font-semibold">{label}</p>
        {sort && (
          <div className="border-b p-1">
            <MenuBtn active={sort.dir === "asc"} onClick={() => sort.onChange(sort.dir === "asc" ? false : "asc")} icon={<ArrowUpNarrowWide />}>
              {t("tasks:table.sortAsc")}
            </MenuBtn>
            <MenuBtn active={sort.dir === "desc"} onClick={() => sort.onChange(sort.dir === "desc" ? false : "desc")} icon={<ArrowDownWideNarrow />}>
              {t("tasks:table.sortDesc")}
            </MenuBtn>
            {sort.dir && (
              <MenuBtn onClick={() => sort.onChange(false)} icon={<X />}>
                {t("tasks:table.clearSort")}
              </MenuBtn>
            )}
          </div>
        )}
        {filter && (
          <>
            <p className="flex items-center gap-1.5 px-3 pt-2 text-[11px] font-medium text-muted-foreground">
              <Filter className="size-3" /> {t("tasks:table.filter")}
            </p>
            {filter.kind === "options" ? (
              <OptionList field={filter.field} value={filter.value} onChange={filter.onChange} />
            ) : (
              <DateRangeFields value={filter.value ?? { from: "", to: "" }} onChange={filter.onChange} />
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

function MenuBtn({ active, onClick, icon, children }: { active?: boolean; onClick(): void; icon: ReactNode; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm font-normal text-foreground hover:bg-accent [&_svg]:size-3.5 [&_svg]:text-muted-foreground",
        active && "bg-accent font-medium text-accent-foreground [&_svg]:text-primary",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function DateRangeFields({ value, onChange }: { value: DateRange; onChange(v: DateRange): void }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2 p-3 pt-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-xs">{t("filters.from")}</Label>
          <Input type="date" className="h-8" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("filters.to")}</Label>
          <Input type="date" className="h-8" value={value.to} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} />
        </div>
      </div>
      {(value.from || value.to) && (
        <Button type="button" variant="ghost" size="sm" className="h-7 w-full text-xs" onClick={() => onChange({ from: "", to: "" })}>
          {t("actions.clear")}
        </Button>
      )}
    </div>
  );
}
