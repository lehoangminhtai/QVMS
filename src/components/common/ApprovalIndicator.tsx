import { useTranslation } from "react-i18next";
import type { ValidationTask } from "@/types";
import { APPROVAL_META, SUMMARY_META } from "@/lib/statusMeta";
import { approvalCounts, approvalSummary } from "@/lib/taskLogic";
import { cn } from "@/lib/utils";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

/** Compact per-approver chips + "n/m" count. */
export function ApprovalIndicator({ task, showLabel }: { task: ValidationTask; showLabel?: boolean }) {
  const { t } = useTranslation();
  const c = approvalCounts(task);
  const summary = approvalSummary(task);
  return (
    <div className="flex items-center gap-1.5">
      <div className="flex -space-x-1">
        {task.approvers.map((a) => (
          <span
            key={a.name}
            title={`${a.name}: ${t(`approval.${a.status}`)}${a.comment ? ` — ${a.comment}` : ""}`}
            className={cn(
              "inline-flex size-5 items-center justify-center rounded-full border text-[9px] font-semibold ring-1 ring-white",
              APPROVAL_META[a.status].cls,
            )}
          >
            {initials(a.name)}
          </span>
        ))}
      </div>
      <span className={cn("text-xs tabular-nums", SUMMARY_META[summary])}>
        {c.APPROVED}/{c.total}
        {showLabel && <> · {t(`approvalSummary.${summary}`)}</>}
      </span>
    </div>
  );
}

export function ApprovalBar({ task }: { task: ValidationTask }) {
  const c = approvalCounts(task);
  const pct = (n: number) => (c.total ? `${(n / c.total) * 100}%` : "0%");
  return (
    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div className="bg-emerald-500" style={{ width: pct(c.APPROVED) }} />
      <div className="bg-amber-400" style={{ width: pct(c.NEEDS_REVIEW) }} />
      <div className="bg-red-500" style={{ width: pct(c.REJECTED) }} />
    </div>
  );
}
