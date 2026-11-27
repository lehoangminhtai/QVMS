import { useTranslation } from "react-i18next";
import type { TaskStatus } from "@/types";
import { STATUS_META } from "@/lib/statusMeta";
import { cn } from "@/lib/utils";

export function StatusBadge({ status, derived, className }: { status: TaskStatus; derived?: boolean; className?: string }) {
  const { t } = useTranslation();
  const m = STATUS_META[status];
  const Icon = m.icon;
  return (
    <span
      title={derived ? t("status.derivedHint") : undefined}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-[4px] border px-1.5 py-0.5 text-xs font-medium",
        m.badge,
        derived && "border-dashed",
        className,
      )}
    >
      <Icon className="size-3" aria-hidden />
      {t(`status.${status}`)}
    </span>
  );
}
