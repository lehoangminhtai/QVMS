import { useRef, useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** Text that ellipsizes; shows a tooltip on hover only when it is actually cut off. */
export function TruncatedText({ text, lines = 1, className }: { text: string; lines?: 1 | 2; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const isCut = () => {
    const el = ref.current;
    return !!el && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
  };
  return (
    <Tooltip open={open} onOpenChange={(o) => setOpen(o && isCut())}>
      <TooltipTrigger asChild>
        <span ref={ref} className={cn("block min-w-0", lines === 1 ? "truncate" : "line-clamp-2 break-words", className)}>
          {text}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-80 whitespace-pre-wrap break-words">{text}</TooltipContent>
    </Tooltip>
  );
}
