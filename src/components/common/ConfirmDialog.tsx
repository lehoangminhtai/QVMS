import { useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface Props {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  /** Return a promise to keep the dialog open with a spinner until it settles (the caller closes it). */
  onConfirm(): void | Promise<unknown>;
  /** Optional extra action shown before the confirm button (e.g. "View tasks"). */
  secondary?: { label: string; onClick(): void };
}

export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel, destructive, onConfirm, secondary }: Props) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <AlertDialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base">{title}</AlertDialogTitle>
          {description && <AlertDialogDescription asChild><div className="text-sm">{description}</div></AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel size="sm" disabled={busy}>{t("actions.cancel")}</AlertDialogCancel>
          {secondary && (
            <Button variant="outline" size="sm" onClick={secondary.onClick}>
              {secondary.label}
            </Button>
          )}
          <AlertDialogAction
            size="sm"
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={(e) => {
              const r = onConfirm();
              if (r instanceof Promise) {
                e.preventDefault(); // stay open, show progress
                setBusy(true);
                r.finally(() => setBusy(false));
              }
            }}
          >
            {busy && <Loader2 className="animate-spin" />}
            {confirmLabel ?? t("actions.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
