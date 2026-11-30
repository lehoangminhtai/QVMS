import { useEffect, useState } from "react";
import type { OptionField } from "@/types";
import { useOptions } from "@/hooks/useOptions";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface Props {
  field: Extract<OptionField, "family" | "lines" | "process">;
  value: string;
  onChange(v: string): void;
  invalid?: boolean;
  placeholder?: string;
}

/**
 * Free text with suggestions: the values tasks already use, searched on the server as you type.
 * Picking one keeps groups spelled the same (the server also snaps "nova " to an existing "Nova").
 */
export function SuggestInput({ field, value, onChange, invalid, placeholder }: Props) {
  const [open, setOpen] = useState(false);
  const { options, setQ } = useOptions(field, open);
  useEffect(() => setQ(value), [value, setQ]);
  const shown = options.filter((o) => o.value !== value).slice(0, 8);

  return (
    <Popover open={open && shown.length > 0} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <Input
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
          aria-invalid={invalid || undefined}
          autoComplete="off"
          placeholder={placeholder}
          className="h-9"
        />
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-[var(--radix-popover-trigger-width)] min-w-56 p-1"
        onOpenAutoFocus={(e) => e.preventDefault()} // typing stays in the input
      >
        <div role="listbox" className="max-h-56 overflow-y-auto">
          {shown.map((o) => (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={false}
              // mousedown + preventDefault: the input keeps focus, so its blur doesn't close the list first
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(o.value);
                setOpen(false);
              }}
              className={cn("flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent")}
            >
              <span className="min-w-0 flex-1 truncate whitespace-pre">{o.value}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{o.count}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
