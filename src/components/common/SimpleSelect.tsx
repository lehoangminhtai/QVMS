import { useTranslation } from "react-i18next";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

const NONE = "__none__"; // Radix Select forbids empty-string item values

interface Props {
  value: string;
  onChange(v: string): void;
  options: { value: string; label: string }[];
  placeholder?: string;
  allowEmpty?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  id?: string;
}

export function SimpleSelect({ value, onChange, options, placeholder, allowEmpty, disabled, invalid, className, id }: Props) {
  const { t } = useTranslation();
  const opts = value && !options.some((o) => o.value === value) ? [{ value, label: value }, ...options] : options;
  return (
    <Select value={value || (allowEmpty ? NONE : "")} onValueChange={(v) => onChange(v === NONE ? "" : v)} disabled={disabled}>
      <SelectTrigger id={id} size="sm" aria-invalid={invalid || undefined} className={cn("w-full", className)}>
        <SelectValue placeholder={placeholder ?? t("actions.select")} />
      </SelectTrigger>
      <SelectContent position="popper" className="max-h-72">
        {allowEmpty && (
          <SelectItem value={NONE} className="text-muted-foreground">
            {t("common.none")}
          </SelectItem>
        )}
        {opts.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            <span className="whitespace-pre">{o.label}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
