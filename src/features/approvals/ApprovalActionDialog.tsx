import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

export type ApprovalDialogAction = "APPROVE" | "REJECT" | "COMMENT";

interface Props {
  open: boolean;
  action: ApprovalDialogAction;
  approver: string;
  taskLabel: string;
  onClose(): void;
  onSubmit(comment: string): void;
}

export function ApprovalActionDialog({ open, action, approver, taskLabel, onClose, onSubmit }: Props) {
  const { t } = useTranslation();
  const [comment, setComment] = useState("");
  const [touched, setTouched] = useState(false);
  const required = action !== "APPROVE";
  const invalid = required && !comment.trim();

  useEffect(() => {
    if (open) {
      setComment("");
      setTouched(false);
    }
  }, [open]);

  const submit = () => {
    setTouched(true);
    if (!invalid) onSubmit(comment.trim());
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{t(`approvalDialog.title_${action}`, { name: approver })}</DialogTitle>
          <DialogDescription className="text-xs">{taskLabel}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="approval-comment" className="text-xs">
            {t("approvalDialog.comment")}
            {required ? <span className="text-destructive">*</span> : <span className="text-muted-foreground"> ({t("common.optional")})</span>}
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
          <Button size="sm" variant={action === "REJECT" ? "destructive" : "default"} onClick={submit}>
            {t(`approvalDialog.submit_${action}`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
