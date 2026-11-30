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
  // `focused` drives the requests, `open` only the list: the list closing (Esc, a pick, no match) must not
  // flip the query on / off — that re-fired the request on every keystroke.
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  // one request after typing pauses (400ms), and only while the input has focus
  const { options, setQ } = useOptions(field, focused, 400);
  useEffect(() => setQ(value), [value, setQ]);
  const shown = options.filter((o) => o.value !== value).slice(0, 8);

  return (
    <Popover open={focused && open && shown.length > 0} onOpenChange={(o) => !o && setOpen(false)}>
      <PopoverAnchor asChild>
        <Input
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setFocused(true);
            setOpen(true);
          }}
          onBlur={() => {
            setFocused(false);
            setOpen(false);
          }}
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
        onFocusOutside={(e) => e.preventDefault()} // focus is in the input (outside the list) — that's expected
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
