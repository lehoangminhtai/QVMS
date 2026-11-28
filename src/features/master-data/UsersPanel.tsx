import { useCallback, useEffect, useState } from "react";
import { RefreshButton } from "@/components/common/RefreshButton";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Check, Eye, EyeOff, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { ROLES, type Role, type User, type UserInput } from "@/types";
import { userService } from "@/services/data/authService";
import { ApiError } from "@/services/data/apiClient";
import { useAuth } from "@/app/providers/AuthProvider";
import { useAppData } from "@/app/providers/AppDataProvider";
import { fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { useDebounced } from "@/hooks/useServerQuery";
import i18n from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { TruncatedText } from "@/components/common/TruncatedText";

const ROLE_CLS: Record<Role, string> = {
  VIEWER: "bg-slate-100 text-slate-700 border-slate-200",
  WORKER: "bg-blue-50 text-blue-700 border-blue-200",
  APPROVER: "bg-emerald-50 text-emerald-700 border-emerald-200",
  ADMIN: "bg-purple-50 text-purple-700 border-purple-200",
};

export function RoleBadges({ roles }: { roles: Role[] }) {
  const { t } = useTranslation();
  return (
    <span className="flex flex-wrap gap-1">
      {roles.map((r) => (
        <span key={r} className={cn("rounded-[4px] border px-1.5 py-px text-[10px] font-medium", ROLE_CLS[r])}>
          {t(`auth.roles.${r}`)}
        </span>
      ))}
    </span>
  );
}

/** Account management (ADMIN). Approver columns on tasks = active users with the APPROVER role. */
export function UsersPanel() {
  const { t, i18n: { language } } = useTranslation();
  const { session } = useAuth();
  const { reload } = useAppData();
  const [users, setUsers] = useState<User[]>();
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<User | "new">();
  const [del, setDel] = useState<User>();

  // Search runs on the server (User@index?q=); `tick` re-queries after create / edit / delete.
  const search = useDebounced(q);
  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    setLoading(true);
    userService
      .list(search)
      .then((u) => live && setUsers(u))
      .catch((e) => toast.error(e instanceof Error ? e.message : String(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [search, tick]);

  /** Users drive approver columns → refresh tasks + master data too. */
  const afterChange = async () => {
    load();
    await reload();
  };

  const shown = users ?? [];

  const remove = async (u: User, cascade: boolean) => {
    try {
      await userService.remove(u.id, cascade);
      toast.success(t("users.deleted"));
      await afterChange();
    } catch (e) {
      toast.error(errorText(e));
    }
    setDel(undefined);
  };

  return (
    <section className="flex min-h-0 flex-col rounded-lg border bg-card">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-navy">{t("settings:master.users")}</h2>
        </div>
        <div className="relative ml-auto">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("actions.search")} className="h-8 w-52 pl-8" />
        </div>
        <RefreshButton onRefresh={load} loading={loading} seconds={10} />
        <Button size="sm" onClick={() => setEdit("new")}>
          <Plus /> {t("users.add")}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <table className="w-full table-fixed text-[13px]">
          <colgroup>
            <col className="w-[18%]" />
            <col className="w-[24%]" />
            <col className="w-[24%]" />
            <col className="w-[11%]" />
            <col className="w-[13%]" />
            <col className="w-[10%]" />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 text-left font-medium">{t("users.name")}</th>
              <th className="px-4 py-2 text-left font-medium">{t("auth.email")}</th>
              <th className="px-4 py-2 text-left font-medium">{t("users.roles")}</th>
              <th className="px-4 py-2 text-left font-medium">{t("users.status")}</th>
              <th className="px-4 py-2 text-left font-medium">{t("users.lastLogin")}</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {!users && (
              <tr>
                <td colSpan={6} className="py-10 text-center text-muted-foreground">
                  <Loader2 className="mx-auto size-4 animate-spin" />
                </td>
              </tr>
            )}
            {shown.map((u) => {
              const self = u.id === session?.user.id;
              return (
                <tr key={u.id} className="border-t hover:bg-accent/40">
                  <td className="px-4 py-1.5">
                    <span className="flex items-center gap-1.5 font-medium">
                      <TruncatedText text={u.name} />
                      {self && <span className="shrink-0 text-[10px] text-muted-foreground">({t("users.you")})</span>}
                    </span>
                  </td>
                  <td className="px-4 py-1.5">{u.email ? <TruncatedText text={u.email} /> : <span className="text-muted-foreground/70">—</span>}</td>
                  <td className="px-4 py-1.5"><RoleBadges roles={u.roles} /></td>
                  <td className="px-4 py-1.5 text-xs">
                    {!u.active ? (
                      <span className="text-red-700">{t("users.inactive")}</span>
                    ) : !u.email || !u.hasPassword ? (
                      <span className="text-amber-700" title={t("users.noLoginHint")}>{t("users.noLogin")}</span>
                    ) : (
                      <span className="text-emerald-700">{t("users.active")}</span>
                    )}
                  </td>
                  <td className="px-4 py-1.5 text-xs text-muted-foreground tabular-nums">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt, language) : "—"}</td>
                  <td className="px-4 py-1.5 text-right whitespace-nowrap">
                    <Button variant="ghost" size="icon-sm" className="size-7" aria-label={t("actions.edit")} title={t("actions.edit")} onClick={() => setEdit(u)}>
                      <Pencil />
                    </Button>
                    {!self && (
                      <Button variant="ghost" size="icon-sm" className="size-7 text-destructive hover:text-destructive" aria-label={t("actions.delete")} title={t("actions.delete")} onClick={() => setDel(u)}>
                        <Trash2 />
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
            {users && !shown.length && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-xs text-muted-foreground">{t("empty.nothingHere")}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {edit && (
        <UserDialog
          user={edit === "new" ? undefined : edit}
          isSelf={edit !== "new" && edit.id === session?.user.id}
          onClose={() => setEdit(undefined)}
          onSaved={async () => {
            setEdit(undefined);
            await afterChange();
          }}
        />
      )}

      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(undefined)}
        title={t("users.deleteTitle", { name: del?.name ?? "" })}
        description={
          del && (del.approvals || del.ownedTasks)
            ? t("users.deleteBodyUsed", { approvals: del.approvals ?? 0, owned: del.ownedTasks ?? 0 })
            : t("users.deleteBody")
        }
        confirmLabel={t("actions.delete")}
        destructive
        onConfirm={() => del && remove(del, !!(del.approvals || del.ownedTasks))}
      />
    </section>
  );
}

function errorText(e: unknown) {
  const key = `users.errors.${e instanceof ApiError ? e.code : ""}`;
  return i18n.exists(key) ? i18n.t(key) : e instanceof Error ? e.message : String(e);
}

function UserDialog({ user, isSelf, onClose, onSaved }: { user?: User; isSelf: boolean; onClose(): void; onSaved(): void }) {
  const { t } = useTranslation();
  const { applySession } = useAuth();
  const [form, setForm] = useState<UserInput>({
    name: user?.name ?? "",
    email: user?.email ?? "",
    password: "",
    roles: user?.roles ?? ["VIEWER"],
    active: user?.active ?? true,
  });
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof UserInput>(k: K, v: UserInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const toggleRole = (r: Role) => set("roles", form.roles.includes(r) ? form.roles.filter((x) => x !== r) : [...form.roles, r]);

  const validate = () => {
    if (!form.name.trim()) return t("validation.required");
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) return t("users.errors.email");
    if (form.password && form.password.length < 8) return t("auth.errors.passwordLength");
    if (form.password && !form.email) return t("users.errors.emailForPassword");
    if (!form.roles.length) return t("users.errors.roles");
    return undefined;
  };

  const submit = async () => {
    const v = validate();
    if (v) return setError(v);
    setBusy(true);
    setError(undefined);
    try {
      const payload = { ...form, name: form.name.trim(), email: form.email.trim(), password: form.password || undefined };
      if (user) {
        const saved = await userService.update(user.id, payload);
        if (saved.session) applySession(saved.session); // own password changed: keep this session
      } else await userService.create(payload);
      toast.success(t(user ? "users.updated" : "users.created"));
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">{t(user ? "users.editTitle" : "users.addTitle")}</DialogTitle>
          <DialogDescription className="text-xs">{t("users.dialogHint")}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="u-name" className="text-xs">{t("users.name")}<span className="text-destructive">*</span></Label>
              <Input id="u-name" autoFocus value={form.name} onChange={(e) => set("name", e.target.value)} />
              {user && form.name !== user.name && !!(user.approvals || user.ownedTasks) && (
                <p className="text-[11px] text-amber-700">{t("users.renameHint", { approvals: user.approvals ?? 0, owned: user.ownedTasks ?? 0 })}</p>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="u-email" className="text-xs">{t("auth.email")}</Label>
              <Input id="u-email" type="email" autoComplete="off" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="name@company.com" />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="u-password" className="text-xs">{t("auth.password")}</Label>
            <div className="relative">
              <Input
                id="u-password"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => set("password", e.target.value)}
                placeholder={user?.hasPassword ? t("users.passwordKeep") : t("users.passwordNew")}
                className="pr-9"
              />
              <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? t("auth.hidePassword") : t("auth.showPassword")} className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>
          <fieldset className="space-y-1.5">
            <legend className="mb-1 text-xs font-medium">{t("users.roles")}<span className="text-destructive">*</span> <span className="font-normal text-muted-foreground">({t("users.multiRole")})</span></legend>
            {ROLES.map((r) => {
              const on = form.roles.includes(r);
              const locked = isSelf && r === "ADMIN"; // cannot drop your own admin role
              return (
                <label key={r} className={cn("flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2", on && "border-primary/40 bg-accent", locked && "cursor-not-allowed opacity-70")}>
                  <Checkbox className="mt-0.5" checked={on} disabled={locked} onCheckedChange={() => toggleRole(r)} />
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {t(`auth.roles.${r}`)}
                      {on && <Check className="size-3.5 text-primary" />}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">{t(`auth.roleHints.${r}`)}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>
          <label className={cn("flex cursor-pointer items-center gap-2 text-sm", isSelf && "cursor-not-allowed opacity-70")}>
            <Checkbox checked={form.active} disabled={isSelf} onCheckedChange={(v) => set("active", !!v)} />
            {t("users.activeLabel")}
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>{t("actions.cancel")}</Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} {t("actions.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
