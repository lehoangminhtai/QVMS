import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import type { OptionField, SelectOption } from "@/types";
import { useOptions } from "@/hooks/useOptions";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { optionLabel } from "./MultiSelect";
import { cn } from "@/lib/utils";

const NONE = "__none__"; // Radix Select forbids empty-string item values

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

/** Single select whose choices are fetched from the server (Task@options) when it opens. */
export function AsyncSelect({ field, value, onChange, allowEmpty, disabled, invalid, className }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { options, loading } = useOptions(field, open);
  // keep the current value selectable before the list arrives / when it is no longer in the list
  const list = value && !options.some((o) => o.value === value) ? [{ value, count: 0 }, ...options] : options;
  return (
    <Select
      open={open}
      onOpenChange={setOpen}
      value={value || (allowEmpty ? NONE : "")}
      onValueChange={(v) => (v === NONE ? onChange("") : onChange(v, options.find((o) => o.value === v)))}
      disabled={disabled}
    >
      <SelectTrigger size="sm" aria-invalid={invalid || undefined} className={cn("w-full", className)}>
        <SelectValue placeholder={t("actions.select")} />
      </SelectTrigger>
      <SelectContent position="popper" className="max-h-72">
        {allowEmpty && (
          <SelectItem value={NONE} className="text-muted-foreground">
            {t("common.none")}
          </SelectItem>
        )}
        {list.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            <span className="whitespace-pre">{optionLabel(field, o.value, t)}</span>
          </SelectItem>
        ))}
        {loading && (
          <div className="flex items-center justify-center gap-2 py-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {t("app.loading")}
          </div>
        )}
      </SelectContent>
    </Select>
  );
}
