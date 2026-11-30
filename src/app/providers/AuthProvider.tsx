import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import i18n from "@/i18n";
import type { AuthSession, Role, User, ValidationTask } from "@/types";
import { authService } from "@/services/data/authService";
import { AUTH_STORAGE_KEY, TOKEN_REFRESH_EVENT, UNAUTHORIZED_EVENT } from "@/services/data/apiClient";
import { storageService } from "@/services/data/storageService";
import { WORKFLOW } from "@/lib/workflow";

const KEY = AUTH_STORAGE_KEY;

/** What the signed-in user may do. Mirrors `api.role_routes` on the server (the server is the real gate). */
export interface Permissions {
  edit: boolean; // create tasks, Gantt row order — WORKER, ADMIN
  /** Edit / submit THIS task (incl. Gantt dates). Manual mode (WORKFLOW off): any WORKER / ADMIN. Workflow: its owner (Document Owner = creator) until submitted, or ADMIN. Server enforces it too. */
  editTask(task: Pick<ValidationTask, "documentOwner" | "status"> & { type?: ValidationTask["type"] }): boolean;
  /** Delete THIS task — same rule as editTask (owner before submit, or ADMIN). */
  deleteTask(task: Pick<ValidationTask, "documentOwner" | "status"> & { type?: ValidationTask["type"] }): boolean;
  import: boolean; // ADMIN
  manageMaster: boolean; // ADMIN
  manageUsers: boolean; // ADMIN
  /** Sign (approve / comment) — ADMIN: any row, even before Submit; APPROVER: own row (workflow) / any row (manual). */
  sign(approver: string): boolean;
  /** Reset a signature — ADMIN any; APPROVER: your own (workflow) / any (manual). */
  reset(approver: string): boolean;
}

interface Auth {
  session?: AuthSession;
  /** Throws ApiError (invalid_credentials, too_many_attempts, account_disabled…) for the login form. */
  login(email: string, password: string): Promise<void>;
  logout(): void;
  changePassword(current: string, next: string): Promise<void>;
  /** Replace the session with a fresh one from the server (e.g. after changing your own password in Users). */
  applySession(s: AuthSession): void;
  applyUser(user: User): void;
  hasRole(...roles: Role[]): boolean;
  can: Permissions;
}

const Ctx = createContext<Auth | null>(null);

function restore(): AuthSession | undefined {
  const s = storageService.get<AuthSession>(KEY);
  if (!s || new Date(s.expiresAt).getTime() <= Date.now()) return undefined;
  return s;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | undefined>(restore);

  const save = useCallback((s: AuthSession | undefined) => {
    if (s) storageService.set(KEY, s); // apiClient reads the token from here on every call
    else storageService.remove(KEY);
    setSession(s);
  }, []);

  const logout = useCallback(() => save(undefined), [save]);

  // Server says the session is gone — tell the user why (expired, revoked by a password change, disabled…).
  useEffect(() => {
    const onUnauthorized = (e: Event) => {
      if (!storageService.get(KEY)) return;
      save(undefined);
      const key = `auth.sessionEnded.${(e as CustomEvent<string>).detail}`;
      toast.error(i18n.exists(key) ? i18n.t(key) : i18n.t("auth.sessionExpired"));
    };
    // Sliding session: the server sent a fresh token while you were working.
    const onRefresh = (e: Event) => {
      const { token: t, expiresAt } = (e as CustomEvent<{ token: string; expiresAt: string | null }>).detail;
      const cur = storageService.get<AuthSession>(KEY);
      if (!cur) return;
      const next = { ...cur, token: t, expiresAt: expiresAt ?? cur.expiresAt };
      storageService.set(KEY, next);
      setSession(next);
    };
    // Another tab signed in / out → follow it.
    const onStorage = (e: StorageEvent) => {
      if (e.key === `qvms:v1:${KEY}`) setSession(restore());
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    window.addEventListener(TOKEN_REFRESH_EVENT, onRefresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
      window.removeEventListener(TOKEN_REFRESH_EVENT, onRefresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [save]);

  /** Fresh name / roles from the server (App@bootstrap) — an admin may have changed them. */
  const applyUser = useCallback((user: User) => {
    setSession((s) => {
      if (!s) return s;
      const next = { ...s, user };
      storageService.set(KEY, next);
      return next;
    });
  }, []);

  const value = useMemo<Auth>(() => {
    const roles = session?.user.roles ?? [];
    const hasRole = (...r: Role[]) => r.some((x) => roles.includes(x));
    const admin = hasRole("ADMIN");
    const name = session?.user.name;
    const editTask = (task: Pick<ValidationTask, "documentOwner" | "status"> & { type?: ValidationTask["type"] }) =>
      admin ||
      (hasRole("WORKER") &&
        (!WORKFLOW || (!!name && task.documentOwner === name && (task.status === "NOT_STARTED" || task.type === "Run")))); // workflow: owner until submitted (Run: never submitted → always)
    return {
      session,
      async login(email, password) {
        save(await authService.login(email, password));
      },
      logout,
      async changePassword(current, next) {
        save(await authService.changePassword(current, next));
      },
      applySession: save,
      applyUser,
      hasRole,
      can: {
        edit: admin || hasRole("WORKER"),
        editTask,
        deleteTask: editTask,
        import: admin,
        manageMaster: admin,
        manageUsers: admin,
        sign: (approver) => admin || (hasRole("APPROVER") && (!WORKFLOW || approver === name)), // admin / manual: any approver row
        reset: (approver) => admin || (hasRole("APPROVER") && (!WORKFLOW || approver === name)),
      },
    };
  }, [session, save, logout, applyUser]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
