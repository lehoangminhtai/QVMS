import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { KeyRound, LogOut } from "lucide-react";
import { useAuth } from "@/app/providers/AuthProvider";
import { ApiError } from "@/services/data/apiClient";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RoleBadges } from "@/features/master-data/UsersPanel";

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

export function UserMenu() {
  const { t } = useTranslation();
  const { session, logout } = useAuth();
  const [pwOpen, setPwOpen] = useState(false);
  if (!session) return null;
  const u = session.user;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-8 gap-2 px-1.5" aria-label={t("auth.account")}>
            <span className="flex size-6 items-center justify-center rounded-full bg-navy text-[10px] font-semibold text-white">{initials(u.name)}</span>
            <span className="hidden max-w-32 truncate text-[13px] lg:inline">{u.name}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="space-y-1">
            <p className="truncate text-sm font-semibold">{u.name}</p>
            <p className="truncate text-xs font-normal text-muted-foreground">{u.email}</p>
            <RoleBadges roles={u.roles} />
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setPwOpen(true)}>
            <KeyRound /> {t("auth.changePassword")}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={logout}>
            <LogOut /> {t("auth.signOut")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ChangePasswordDialog open={pwOpen} onClose={() => setPwOpen(false)} />
    </>
  );
}

function ChangePasswordDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t, i18n } = useTranslation();
  const { changePassword } = useAuth();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setCur("");
      setNext("");
      setConfirm("");
      setError(undefined);
    }
  }, [open]);

  const submit = async () => {
    if (next.length < 8) return setError(t("auth.errors.passwordLength"));
    if (next !== confirm) return setError(t("auth.errors.passwordMismatch"));
    setBusy(true);
    try {
      await changePassword(cur, next);
      toast.success(t("auth.passwordChanged"));
      onClose();
    } catch (e) {
      const key = `auth.errors.${e instanceof ApiError ? e.code : ""}`;
      setError(i18n.exists(key) ? t(key) : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">{t("auth.changePassword")}</DialogTitle>
          <DialogDescription className="text-xs">{t("auth.changePasswordHint")}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}
          {(
            [
              ["pw-cur", "auth.currentPassword", cur, setCur, "current-password"],
              ["pw-new", "auth.newPassword", next, setNext, "new-password"],
              ["pw-confirm", "auth.confirmPassword", confirm, setConfirm, "new-password"],
            ] as const
          ).map(([id, label, value, set, ac]) => (
            <div key={id} className="space-y-1">
              <Label htmlFor={id} className="text-xs">{t(label)}</Label>
              <Input id={id} type="password" autoComplete={ac} value={value} onChange={(e) => set(e.target.value)} />
            </div>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>{t("actions.cancel")}</Button>
            <Button type="submit" size="sm" disabled={busy || !cur || !next}>{t("actions.save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
