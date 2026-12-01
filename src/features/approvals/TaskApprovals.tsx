import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check, RotateCcw, UserCheck, UserRound } from "lucide-react";
import type { ValidationTask } from "@/types";
import { Button } from "@/components/ui/button";
import { ApprovalBar } from "@/components/common/ApprovalIndicator";
import { useAppData } from "@/app/providers/AppDataProvider";
import { useAuth } from "@/app/providers/AuthProvider";
import { approvalCounts } from "@/lib/taskLogic";
import { fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { WORKFLOW } from "@/lib/workflow";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { ApprovalActionDialog } from "./ApprovalActionDialog";

/** Per-approver status with Approve / Reset actions (no reject: an approver either signs or has not yet). */
export function TaskApprovals({ task }: { task: ValidationTask }) {
  const { t, i18n } = useTranslation();
  const { approval } = useAppData();
  const { can, session, hasRole } = useAuth();
  const admin = hasRole("ADMIN"); // admins may sign any row before Submit — but only once Documents is filled in
  const [signing, setSigning] = useState<string>(); // approver whose Approve confirmation is open
  const [resetting, setResetting] = useState<string>(); // approver whose Reset confirmation is open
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
          // workflow: signing opens once the worker has submitted the task; manual: any time — and always needs Documents
          const blocked = !task.documents?.trim()
            ? t("toast.api_documents_required")
            : WORKFLOW && !admin && task.status !== "PENDING_APPROVAL"
              ? t("toast.api_not_submitted")
              : null;
          return (
            <li
              key={a.name}
              className={cn("rounded-lg border px-2.5 py-2", signed ? "border-emerald-200 bg-emerald-50/70" : "bg-card")}
            >
              <div className="flex items-center gap-2.5">
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", signed ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-500")}>
                <Avatar className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1 truncate text-sm font-semibold text-foreground">
                  <span className="truncate">{a.name}</span>
                  {a.name === session?.user.name && <span className="shrink-0 text-[10px] font-medium text-primary">({t("users.you")})</span>}
                </p>
                <p className={cn("truncate text-[11px]", signed ? "text-emerald-700" : "text-muted-foreground")}>
                  {signed && a.approvedAt ? fmtDateTime(a.approvedAt, i18n.language) : t(`approval.${a.status}`)}
                </p>
              </div>
              {can.reset(a.name) && signed && (
                <IconAction label={t("approvalDialog.reset")} onClick={() => setResetting(a.name)}>
                  <RotateCcw />
                </IconAction>
              )}
              </div>
              {/* a real button under the name: obvious that this is where the approver signs */}
              {can.sign(a.name) && !signed && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    className="mt-2 h-8 w-full bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"
                    onClick={() => setSigning(a.name)}
                    disabled={!!blocked}
                  >
                    <Check /> {t("approvalDialog.submit_APPROVE")}
                  </Button>
                  {blocked && <p className="mt-1 text-[11px] text-muted-foreground">{blocked}</p>}
                </>
              )}
            </li>
          );
        })}
      </ul>
      {signing && (
        <ApprovalActionDialog
          open
          approver={signing}
          task={task}
          onClose={() => setSigning(undefined)}
          onSubmit={async () => {
            await approval(task.id, signing, "APPROVE");
            setSigning(undefined);
          }}
        />
      )}
      {/* spinner on the confirm button while saving (ConfirmDialog keeps itself open until the promise settles) */}
      <ConfirmDialog
        open={!!resetting}
        onOpenChange={(o) => !o && setResetting(undefined)}
        title={t("approvalDialog.resetTitle", { name: resetting ?? "" })}
        description={
          <>
            <p className="font-medium text-foreground">{task.family} › {task.lines} › {task.items}</p>
            <p className="mt-1">{t("approvalDialog.resetHint")}</p>
          </>
        }
        confirmLabel={t("approvalDialog.reset")}
        destructive
        onConfirm={async () => {
          if (resetting) await approval(task.id, resetting, "RESET"); // toast on success / failure comes from the data layer
          setResetting(undefined);
        }}
      />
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
