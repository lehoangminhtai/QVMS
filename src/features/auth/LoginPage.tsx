import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { AlertCircle, Eye, EyeOff, Loader2, LogIn, ShieldCheck } from "lucide-react";
import { useAuth } from "@/app/providers/AuthProvider";
import { ApiError } from "@/services/data/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LanguageMenu } from "@/components/common/LanguageMenu";

export function LoginPage() {
  const { t, i18n } = useTranslation();
  const { session, login } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  if (session) return <Navigate to={from} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return setError(t("auth.errors.required"));
    setBusy(true);
    setError(undefined);
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      const key = `auth.errors.${err instanceof ApiError ? err.code : ""}`;
      setError(i18n.exists(key) ? t(key) : err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full flex-col bg-background">
      <div className="flex justify-end p-3">
        <LanguageMenu />
      </div>
      <div className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-3 flex size-11 items-center justify-center rounded-lg bg-navy text-white">
              <ShieldCheck className="size-6" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-navy">QVMS</h1>
            <p className="text-sm text-muted-foreground">{t("app.tagline")}</p>
          </div>
          <form onSubmit={submit} noValidate className="space-y-4 rounded-lg border bg-card p-6 shadow-sm">
            <div>
              <h2 className="text-base font-semibold">{t("auth.title")}</h2>
              <p className="text-xs text-muted-foreground">{t("auth.subtitle")}</p>
            </div>
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                <AlertCircle className="mt-0.5 size-4 shrink-0" /> {error}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="login-email" className="text-xs">{t("auth.email")}</Label>
              <Input id="login-email" type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="login-password" className="text-xs">{t("auth.password")}</Label>
              <div className="relative">
                <Input
                  id="login-password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  aria-label={show ? t("auth.hidePassword") : t("auth.showPassword")}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <LogIn />} {t("auth.signIn")}
            </Button>
            <p className="text-center text-[11px] text-muted-foreground">{t("auth.noAccount")}</p>
          </form>
        </div>
      </div>
    </div>
  );
}
