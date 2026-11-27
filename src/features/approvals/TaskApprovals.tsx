import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check, MessageSquare, RotateCcw, X } from "lucide-react";
import type { ValidationTask } from "@/types";
import { Button } from "@/components/ui/button";
import { ApprovalBar } from "@/components/common/ApprovalIndicator";
import { useAppData } from "@/app/providers/AppDataProvider";
import { useAuth } from "@/app/providers/AuthProvider";
import { APPROVAL_META } from "@/lib/statusMeta";
import { approvalCounts } from "@/lib/taskLogic";
import { fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { ApprovalActionDialog, type ApprovalDialogAction } from "./ApprovalActionDialog";

/** Per-approver status with simulated Approve / Reject / Comment / Reset actions. */
export function TaskApprovals({ task }: { task: ValidationTask }) {
  const { t, i18n } = useTranslation();
  const { approval } = useAppData();
  const { can, session } = useAuth();
  const [dialog, setDialog] = useState<{ approver: string; action: ApprovalDialogAction }>();
  const c = approvalCounts(task);

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">{t("tasks:drawer.approvalProgress")}</span>
          <span className="font-medium tabular-nums">
            {t("tasks:drawer.approvedOf", { approved: c.APPROVED, total: c.total })}
            {c.NEEDS_REVIEW > 0 && <span className="text-amber-700"> · {c.NEEDS_REVIEW} {t("approval.NEEDS_REVIEW")}</span>}
            {c.REJECTED > 0 && <span className="text-red-700"> · {c.REJECTED} {t("approval.REJECTED")}</span>}
          </span>
        </div>
        <ApprovalBar task={task} />
      </div>
      <ul className="divide-y rounded-md border">
        {task.approvers.map((a) => {
          const M = APPROVAL_META[a.status];
          const Icon = M.icon;
          return (
            <li key={a.name} className="flex items-start gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{a.name}</span>
                  {a.name === session?.user.name && <span className="text-[10px] text-primary">({t("users.you")})</span>}
                  <span className={cn("inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-px text-[11px] font-medium", M.cls)}>
                    <Icon className="size-3" />
                    {t(`approval.${a.status}`)}
                  </span>
                </div>
                {a.comment && <p className="mt-0.5 text-xs text-muted-foreground">“{a.comment}”</p>}
                {a.approvedAt && <p className="text-[11px] text-muted-foreground">{fmtDateTime(a.approvedAt, i18n.language)}</p>}
              </div>
              <div className="flex shrink-0 gap-0.5">
                {can.sign(a.name) && (<>
                <IconAction label={t("approvalDialog.submit_APPROVE")} onClick={() => setDialog({ approver: a.name, action: "APPROVE" })} disabled={a.status === "APPROVED"} className="text-emerald-700">
                  <Check />
                </IconAction>
                <IconAction label={t("approvalDialog.submit_REJECT")} onClick={() => setDialog({ approver: a.name, action: "REJECT" })} disabled={a.status === "REJECTED"} className="text-red-700">
                  <X />
                </IconAction>
                <IconAction label={t("approvalDialog.submit_COMMENT")} onClick={() => setDialog({ approver: a.name, action: "COMMENT" })}>
                  <MessageSquare />
                </IconAction>
                </>)}
                {can.reset(a.name) && (
                  <IconAction label={t("approvalDialog.reset")} onClick={() => approval(task.id, a.name, "RESET")} disabled={a.status === "PENDING"}>
                    <RotateCcw />
                  </IconAction>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {dialog && (
        <ApprovalActionDialog
          open
          action={dialog.action}
          approver={dialog.approver}
          taskLabel={`${task.family} · ${task.lines} · ${task.process} · ${task.items}`}
          onClose={() => setDialog(undefined)}
          onSubmit={async (comment) => {
            await approval(task.id, dialog.approver, dialog.action, comment || undefined);
            setDialog(undefined);
          }}
        />
      )}
    </div>
  );
}

function IconAction({ label, onClick, disabled, className, children }: { label: string; onClick(): void; disabled?: boolean; className?: string; children: ReactNode }) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" className={cn("size-7", className)} onClick={onClick} disabled={disabled} aria-label={label} title={label}>
      {children}
    </Button>
  );
}
