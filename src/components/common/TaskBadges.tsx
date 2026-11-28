import type { TaskType } from "@/types";
import { cn } from "@/lib/utils";

const BADGE = "inline-flex max-w-full items-center justify-center truncate rounded border px-1.5 py-px text-[11px] font-semibold";

const TYPE_CLS: Record<TaskType, string> = {
  Doc: "border-sky-200 bg-sky-100 text-sky-700",
  Run: "border-violet-200 bg-violet-100 text-violet-700",
};

export function TypeBadge({ type, className }: { type: TaskType; className?: string }) {
  return <span className={cn(BADGE, TYPE_CLS[type], className)}>{type}</span>;
}

/** Known processes get a fixed color; avoids sky / violet (type) and the status colors. */
const PROCESS_CLS: Record<string, string> = {
  injection: "border-orange-200 bg-orange-50 text-orange-700",
  packing: "border-teal-200 bg-teal-50 text-teal-700",
  tufting: "border-pink-200 bg-pink-50 text-pink-700",
};
// ponytail: a new process (added in Master data) picks from this palette by name hash — stable, no code change;
// collisions possible past ~6 processes, add it to PROCESS_CLS if two look alike.
const FALLBACK = [
  "border-lime-200 bg-lime-50 text-lime-700",
  "border-cyan-200 bg-cyan-50 text-cyan-700",
  "border-indigo-200 bg-indigo-50 text-indigo-700",
  "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700",
  "border-yellow-200 bg-yellow-50 text-yellow-800",
  "border-stone-200 bg-stone-100 text-stone-700",
];

function processCls(process: string) {
  const key = process.trim().toLowerCase();
  if (PROCESS_CLS[key]) return PROCESS_CLS[key];
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return FALLBACK[h % FALLBACK.length];
}

export function ProcessBadge({ process }: { process: string }) {
  return (
    <span className={cn(BADGE, processCls(process))} title={process}>
      {process}
    </span>
  );
}
