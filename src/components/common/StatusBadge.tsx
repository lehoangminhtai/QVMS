import { useTranslation } from "react-i18next";
import type { TaskStatus, ValidationTask } from "@/types";
import { STATUS_META } from "@/lib/statusMeta";
import { cn } from "@/lib/utils";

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

/** A task's status cell: Run tasks are outside the submit / sign workflow → no status ("—"). */
export function TaskStatusBadge({ task, className }: { task: Pick<ValidationTask, "type" | "status">; className?: string }) {
  if (task.type === "Run") return <span className={cn("text-muted-foreground/50", className)}>—</span>;
  return <StatusBadge status={task.status} className={className} />;
}
