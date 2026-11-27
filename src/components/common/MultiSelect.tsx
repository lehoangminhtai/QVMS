import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import type { OptionField } from "@/types";
import { useOptions } from "@/hooks/useOptions";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Display label of an option value — only translation happens on the FE. */
export function optionLabel(field: OptionField, value: string, t: TFunction) {
  if (field === "status") return t(`status.${value}`);
  if (field === "approval") return t(`approvalSummary.${value}`);
  return value;
}

interface Props {
  label: string;
  field: OptionField;
  value: string[];
  onChange(v: string[]): void;
  className?: string; // trigger button
}

/** Checkbox list of a dropdown — choices, counts and search come from the server (Task@options) when it mounts. */
export function OptionList({ field, value, onChange }: Omit<Props, "label" | "className">) {
  const { t } = useTranslation();
  const { options, loading, q, setQ } = useOptions(field, true);
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  const searchable = field !== "status" && field !== "approval" && field !== "type";
  return (
    <>
      {searchable && (
        <div className="border-b p-2">
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("actions.search")} className="h-8" />
        </div>
      )}
      <div role="listbox" aria-multiselectable aria-busy={loading || undefined} className="relative max-h-64 min-h-12 overflow-y-auto p-1">
        {loading && !options.length && (
          <div className="flex items-center justify-center gap-2 py-3 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {t("app.loading")}
          </div>
        )}
        {!loading && !options.length && <div className="px-2 py-3 text-center text-xs text-muted-foreground">{t("empty.noOptions")}</div>}
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={on}
              onClick={() => toggle(o.value)}
              className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm font-normal text-foreground hover:bg-accent focus-visible:bg-accent"
            >
              <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-[4px] border", on ? "border-primary bg-primary text-white" : "border-input")}>
                {on && <Check className="size-3" />}
              </span>
              <span className="min-w-0 flex-1 truncate whitespace-pre">{optionLabel(field, o.value, t)}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{o.count}</span>
            </button>
          );
        })}
      </div>
      {value.length > 0 && (
        <div className="border-t p-1">
          <Button type="button" variant="ghost" size="sm" className="h-7 w-full text-xs" onClick={() => onChange([])}>
            {t("actions.clearSelection")}
          </Button>
        </div>
      )}
    </>
  );
}

export function MultiSelect({ label, field, value, onChange, className }: Props) {
  const { t } = useTranslation();
  const selectedLabel = value.length === 1 ? optionLabel(field, value[0], t) : value.length ? `${value.length}` : "";
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("h-8 max-w-56 gap-1 px-2.5 font-normal", value.length && "border-primary/40 bg-accent", className)}
        >
          {label && <span className="text-foreground/80">{label}</span>}
          {selectedLabel && <span className="truncate font-medium text-accent-foreground">{label ? ": " : ""}{selectedLabel}</span>}
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      {/* content mounts only while open → the options request goes out only when the user opens it */}
      <PopoverContent align="start" className="w-64 p-0">
        <OptionList field={field} value={value} onChange={onChange} />
      </PopoverContent>
    </Popover>
  );
}
