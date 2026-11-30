import { useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * Wraps a small text input: when what was typed no longer fits, the whole value shows in a tooltip — on hover,
 * and live while typing (focus). Fits → no tooltip; `hint` (if any) is the native title then.
 */
export function InputTip({
  value,
  inputRef,
  hint,
  className,
  children,
}: {
  value: string;
  inputRef: RefObject<HTMLInputElement | null>;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  const [cut, setCut] = useState(false);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  // re-measure when the text or the box changes (column resize)
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const measure = () => setCut(el.scrollWidth > el.clientWidth + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, inputRef]);
  const open = cut && !!value.trim() && (hover || focus);

  return (
    <Tooltip open={open}>
      <TooltipTrigger asChild>
        <div
          className={cn("relative flex w-full min-w-0 items-center", className)}
          title={cut ? undefined : hint}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          onFocusCapture={() => setFocus(true)}
          onBlurCapture={() => setFocus(false)}
        >
          {children}
        </div>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-96 font-mono break-all whitespace-pre-wrap">
        {value}
      </TooltipContent>
    </Tooltip>
  );
}
