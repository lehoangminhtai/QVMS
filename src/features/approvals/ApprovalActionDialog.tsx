import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, FileText, UserCheck } from "lucide-react";
import type { ValidationTask } from "@/types";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { ProcessBadge, TypeBadge } from "@/components/common/TaskBadges";

export type ApprovalDialogAction = "APPROVE" | "COMMENT";

interface Props {
  open: boolean;
  action: ApprovalDialogAction;
  approver: string;
  task: ValidationTask;
  onClose(): void;
  onSubmit(comment: string): void;
}

/** Approve = a confirmation showing what is being signed (no comment); Comment = a required text. */
export function ApprovalActionDialog({ open, action, approver, task, onClose, onSubmit }: Props) {
  const { t } = useTranslation();
  const [comment, setComment] = useState("");
  const [touched, setTouched] = useState(false);
  const approve = action === "APPROVE";
  const invalid = !approve && !comment.trim();

  useEffect(() => {
    if (open) {
      setComment("");
      setTouched(false);
    }
  }, [open]);

  const submit = () => {
    setTouched(true);
    if (!invalid) onSubmit(approve ? "" : comment.trim());
  };

  if (approve)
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
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase">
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
                <p className="text-[11px] text-muted-foreground uppercase">{t("approvalDialog.signer")}</p>
                <p className="truncate text-sm font-bold text-foreground">{approver}</p>
              </div>
            </div>
          </div>

          <DialogFooter className="border-t bg-card px-6 py-3">
            <Button variant="outline" size="sm" onClick={onClose}>
              {t("actions.cancel")}
            </Button>
            <Button size="sm" autoFocus className="bg-emerald-600 hover:bg-emerald-700" onClick={submit}>
              <CheckCircle2 /> {t("approvalDialog.submit_APPROVE")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{t(`approvalDialog.title_${action}`, { name: approver })}</DialogTitle>
          <DialogDescription className="text-xs">{`${task.family} · ${task.lines} · ${task.process} · ${task.items}`}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="approval-comment" className="text-xs">
            {t("approvalDialog.comment")}
            <span className="text-destructive">*</span>
          </Label>
          <Textarea
            id="approval-comment"
            autoFocus
            rows={4}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            aria-invalid={(touched && invalid) || undefined}
            placeholder={t(`approvalDialog.placeholder_${action}`)}
          />
          {touched && invalid && <p className="text-xs text-destructive">{t("validation.commentRequired")}</p>}
          <p className="text-[11px] text-muted-foreground">{t("approvalDialog.simulated", { name: approver })}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            {t("actions.cancel")}
          </Button>
          <Button size="sm" onClick={submit}>
            {t(`approvalDialog.submit_${action}`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
