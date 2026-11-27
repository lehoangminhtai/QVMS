import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface Option {
  value: string;
  label: string;
}

interface Props {
  label: string;
  options: Option[];
  value: string[];
  onChange(v: string[]): void;
}

/** Searchable checkbox list — used by toolbar filters and table header filters. */
export function OptionList({ options, value, onChange }: Omit<Props, "label">) {
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()));
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <>
      {options.length > 8 && (
        <div className="border-b p-2">
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("actions.search")} className="h-8" />
        </div>
      )}
      <div role="listbox" aria-multiselectable className="max-h-64 overflow-y-auto p-1">
        {shown.length === 0 && <div className="px-2 py-3 text-center text-xs text-muted-foreground">{t("empty.noOptions")}</div>}
        {shown.map((o) => {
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
              <span className="truncate whitespace-pre">{o.label}</span>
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

export function MultiSelect({ label, options, value, onChange }: Props) {
  const selectedLabel =
    value.length === 1 ? (options.find((o) => o.value === value[0])?.label ?? value[0]) : value.length ? `${value.length}` : "";
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("h-8 max-w-56 gap-1 border-dashed px-2.5 font-normal", value.length && "border-solid border-primary/40 bg-accent")}
        >
          <span className="text-muted-foreground">{label}</span>
          {selectedLabel && <span className="truncate font-medium text-accent-foreground">: {selectedLabel}</span>}
          <ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        <OptionList options={options} value={value} onChange={onChange} />
      </PopoverContent>
    </Popover>
  );
}
