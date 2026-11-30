import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check, MessageSquare, RotateCcw, UserCheck, UserRound } from "lucide-react";
import type { ValidationTask } from "@/types";
import { Button } from "@/components/ui/button";
import { ApprovalBar } from "@/components/common/ApprovalIndicator";
import { useAppData } from "@/app/providers/AppDataProvider";
import { useAuth } from "@/app/providers/AuthProvider";
import { approvalCounts } from "@/lib/taskLogic";
import { fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { WORKFLOW } from "@/lib/workflow";
import { ApprovalActionDialog, type ApprovalDialogAction } from "./ApprovalActionDialog";

/** Per-approver status with Approve / Comment / Reset actions (no reject: an approver either signs or has not yet). */
export function TaskApprovals({ task }: { task: ValidationTask }) {
  const { t, i18n } = useTranslation();
  const { approval } = useAppData();
  const { can, session, hasRole } = useAuth();
  const admin = hasRole("ADMIN"); // admins may sign any row before Submit — but only once Documents is filled in
  const [dialog, setDialog] = useState<{ approver: string; action: ApprovalDialogAction }>();
  const c = approvalCounts(task);

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">{t("tasks:drawer.approvalProgress")}</span>
          <span className="font-medium tabular-nums">
            {t("tasks:drawer.approvedOf", { approved: c.APPROVED, total: c.total })}
          </span>
        </div>
        <ApprovalBar task={task} />
      </div>
      {/* one compact tile per approver: avatar (green = signed) + name + when */}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2">
        {task.approvers.map((a) => {
          const signed = a.status === "APPROVED";
          const Avatar = signed ? UserCheck : UserRound;
          return (
            <li
              key={a.name}
              title={a.comment ? `“${a.comment}”` : undefined}
              className={cn("flex items-center gap-2.5 rounded-lg border px-2.5 py-2", signed ? "border-emerald-200 bg-emerald-50/70" : "bg-card")}
            >
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", signed ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-500")}>
                <Avatar className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1 truncate text-sm font-semibold text-foreground">
                  <span className="truncate">{a.name}</span>
                  {a.name === session?.user.name && <span className="shrink-0 text-[10px] font-medium text-primary">({t("users.you")})</span>}
                  {a.comment && <MessageSquare className="size-3 shrink-0 text-muted-foreground" aria-label={a.comment} />}
                </p>
                <p className={cn("truncate text-[11px]", signed ? "text-emerald-700" : "text-muted-foreground")}>
                  {signed && a.approvedAt ? fmtDateTime(a.approvedAt, i18n.language) : t(`approval.${a.status}`)}
                </p>
              </div>
              <div className="flex shrink-0">
                {can.sign(a.name) && (<>
                {/* workflow: signing opens once the worker has submitted the task; manual: any time */}
                {!signed && (
                  <IconAction label={t("approvalDialog.submit_APPROVE")} onClick={() => setDialog({ approver: a.name, action: "APPROVE" })} disabled={!task.documents?.trim() || (WORKFLOW && !admin && task.status !== "PENDING_APPROVAL")} className="text-emerald-700">
                    <Check />
                  </IconAction>
                )}
                <IconAction label={t("approvalDialog.submit_COMMENT")} onClick={() => setDialog({ approver: a.name, action: "COMMENT" })}>
                  <MessageSquare />
                </IconAction>
                </>)}
                {can.reset(a.name) && signed && (
                  <IconAction label={t("approvalDialog.reset")} onClick={() => approval(task.id, a.name, "RESET")}>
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
          task={task}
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
    <Button type="button" variant="ghost" size="icon-sm" className={cn("size-6 [&_svg]:size-3.5", className)} onClick={onClick} disabled={disabled} aria-label={label} title={label}>
      {children}
    </Button>
  );
}
