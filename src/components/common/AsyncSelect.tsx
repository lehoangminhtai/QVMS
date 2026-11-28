import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import type { OptionField, SelectOption } from "@/types";
import { useOptions } from "@/hooks/useOptions";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { optionLabel } from "./MultiSelect";
import { cn } from "@/lib/utils";

interface Props {
  field: OptionField;
  value: string;
  /** `option` carries server-derived extras (e.g. the Type of an Items choice). */
  onChange(v: string, option?: SelectOption): void;
  allowEmpty?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
}

/**
 * Single select with the same look as the filter dropdowns (search box + list + check mark).
 * Choices and search come from the server (Task@options) only while it is open.
 */
export function AsyncSelect({ field, value, onChange, allowEmpty, disabled, invalid, className }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          aria-invalid={invalid || undefined}
          className={cn(
            "h-9 w-full justify-between gap-2 px-3 font-normal aria-[invalid]:border-destructive aria-[invalid]:ring-destructive/20",
            open && "border-primary ring-2 ring-primary/15",
            className,
          )}
        >
          <SelectedLabel field={field} value={value} />
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      {/* mounts only while open → one options request per open */}
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-56 p-0">
        <Options
          field={field}
          value={value}
          allowEmpty={allowEmpty}
          onPick={(v, o) => {
            onChange(v, o);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function SelectedLabel({ field, value }: { field: OptionField; value: string }) {
  const { t } = useTranslation();
  return value ? (
    <span className="truncate whitespace-pre text-foreground">{optionLabel(field, value, t)}</span>
  ) : (
    <span className="truncate text-muted-foreground">{t("actions.select")}</span>
  );
}

function Options({ field, value, allowEmpty, onPick }: { field: OptionField; value: string; allowEmpty?: boolean; onPick(v: string, o?: SelectOption): void }) {
  const { t } = useTranslation();
  const { options, loading, q, setQ } = useOptions(field, true);
  const searchable = field !== "status" && field !== "approval" && field !== "type";
  const item = (key: string, label: string, selected: boolean, onClick: () => void, muted?: boolean) => (
    <button
      key={key}
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none",
        selected && "bg-accent/60 font-medium text-accent-foreground",
        muted && "text-muted-foreground",
      )}
    >
      <Check className={cn("size-3.5 shrink-0 text-primary", !selected && "invisible")} />
      <span className="min-w-0 flex-1 truncate whitespace-pre">{label}</span>
    </button>
  );
  return (
    <>
      {searchable && (
        <div className="border-b p-2">
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("actions.search")} className="h-8" />
        </div>
      )}
      <div role="listbox" aria-busy={loading || undefined} className="max-h-64 min-h-12 overflow-y-auto p-1">
        {allowEmpty && item("__none__", t("common.none"), !value, () => onPick(""), true)}
        {options.map((o) => item(o.value, optionLabel(field, o.value, t), o.value === value, () => onPick(o.value, o)))}
        {loading && !options.length && (
          <div className="flex items-center justify-center gap-2 py-3 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {t("app.loading")}
          </div>
        )}
        {!loading && !options.length && <div className="px-2 py-3 text-center text-xs text-muted-foreground">{t("empty.noOptions")}</div>}
      </div>
    </>
  );
}
