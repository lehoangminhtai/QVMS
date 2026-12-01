import { useTranslation } from "react-i18next";
import { CheckCircle2, FileText, UserCheck } from "lucide-react";
import type { ValidationTask } from "@/types";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ProcessBadge, TypeBadge } from "@/components/common/TaskBadges";

interface Props {
  open: boolean;
  approver: string;
  task: ValidationTask;
  onClose(): void;
  onSubmit(): void;
}

/** Approve: a confirmation showing what is being signed. */
export function ApprovalActionDialog({ open, approver, task, onClose, onSubmit }: Props) {
  const { t } = useTranslation();
  return (
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-lg">
          <div className="flex items-start gap-3 border-b bg-muted/40 px-6 py-4 pr-12">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm">
              <CheckCircle2 className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <DialogTitle className="text-lg font-semibold text-navy">{t("approvalDialog.title_APPROVE", { name: approver })}</DialogTitle>
              <DialogDescription className="text-xs">{t("approvalDialog.intro_APPROVE")}</DialogDescription>
            </div>
          </div>

          <div className="space-y-4 px-6 py-5">
            {/* what is being signed: the task, in big type */}
            <div className="rounded-lg border bg-card px-4 py-3">
              <p className="truncate text-xs whitespace-pre text-muted-foreground">
                {task.family} › {task.lines}
              </p>
              <p className="mt-0.5 flex items-center gap-2 text-lg font-semibold text-navy">
                <span className="truncate">{task.items}</span>
                <TypeBadge type={task.type} />
                <ProcessBadge process={task.process} />
              </p>
            </div>

            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <FileText className="size-3.5" aria-hidden /> {t("fields.documents")}
              </p>
              <p className="rounded-lg border-2 border-emerald-500/60 bg-emerald-50 px-4 py-3 font-mono text-xl font-bold tracking-wide break-all text-emerald-900">
                {task.documents?.trim() || <span className="font-sans text-sm font-normal text-muted-foreground italic">{t("common.empty")}</span>}
              </p>
            </div>

            <div className="flex items-center gap-3 rounded-lg border bg-muted/40 px-4 py-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <UserCheck className="size-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] text-muted-foreground">{t("approvalDialog.signer")}</p>
                <p className="truncate text-sm font-bold text-foreground">{approver}</p>
              </div>
            </div>
          </div>

          <DialogFooter className="border-t bg-card px-6 py-3">
            <Button variant="outline" size="sm" onClick={onClose}>
              {t("actions.cancel")}
            </Button>
            <Button size="sm" autoFocus className="bg-emerald-600 hover:bg-emerald-700" onClick={onSubmit}>
              <CheckCircle2 /> {t("approvalDialog.submit_APPROVE")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
}
