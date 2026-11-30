import { useTranslation } from "react-i18next";
import type { TaskStatus, ValidationTask } from "@/types";
import { STATUS_META } from "@/lib/statusMeta";
import { cn } from "@/lib/utils";
import { fmtDate } from "@/lib/dates";
import { Check } from "lucide-react";

export function StatusBadge({ status, className }: { status: TaskStatus; className?: string }) {
  const { t } = useTranslation();
  const m = STATUS_META[status];
  const Icon = m.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-[4px] border px-1.5 py-0.5 text-xs font-medium",
        m.badge,
        className,
      )}
    >
      <Icon className="size-3" aria-hidden />
      {t(`status.${status}`)}
    </span>
  );
}

/** Planned date of a Run ticked Completed: shows "Done" instead of the date (the date stays as a tooltip). */
export function DonePill({ date, className }: { date?: string; className?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <span
      title={date ? fmtDate(date, i18n.language) : undefined}
      className={cn("inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-px text-[11px] font-semibold text-emerald-700", className)}
    >
      <Check className="size-3" strokeWidth={3} aria-hidden /> {t("tasks:table.done")}
    </span>
  );
}

/** A task's status cell: Run tasks are outside the submit / sign workflow → "—", or Completed once ticked done. */
export function TaskStatusBadge({ task, className }: { task: Pick<ValidationTask, "type" | "status">; className?: string }) {
  if (task.type === "Run" && task.status !== "COMPLETED") return <span className={cn("text-muted-foreground/50", className)}>—</span>;
  return <StatusBadge status={task.status} className={className} />;
}
