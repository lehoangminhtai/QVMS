import { NavLink, Outlet, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { CalendarRange, Globe, Database, LayoutDashboard, ListChecks, Loader2, ShieldCheck } from "lucide-react";
import { useAppData } from "@/app/providers/AppDataProvider";
import { LANGUAGES, setLanguage } from "@/i18n";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { Language } from "@/types";

const NAV = [
  { to: "/", key: "dashboard", icon: LayoutDashboard },
  { to: "/tasks", key: "tasks", icon: ListChecks },
  { to: "/gantt", key: "gantt", icon: CalendarRange },
  { to: "/master-data", key: "masterData", icon: Database },
] as const;

export function AppLayout() {
  const { t, i18n } = useTranslation();
  const { loading, error } = useAppData();
  const location = useLocation();
  const lang = LANGUAGES.find((l) => l.code === i18n.language) ?? LANGUAGES[2];

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      {/* Top navbar instead of a sidebar: content gets the full width. */}
      <header className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 border-b bg-card px-4">
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-md bg-navy text-white">
            <ShieldCheck className="size-4" />
          </div>
          <div className="hidden leading-tight sm:block">
            <p className="text-sm font-bold tracking-tight text-navy">QVMS</p>
            <p className="text-[10px] text-muted-foreground">{t("app.tagline")}</p>
          </div>
        </div>
        <nav className="flex min-w-0 items-center justify-center gap-0.5 self-stretch overflow-x-auto" aria-label={t("app.navigation")}>
          {NAV.map((n) => (
            <NavLink
              key={n.key}
              to={n.to}
              end={n.to === "/"}
              title={t(`nav.${n.key}`)}
              className={({ isActive }) =>
                cn(
                  "relative flex h-full shrink-0 items-center gap-2 px-3 text-[13px] font-medium whitespace-nowrap transition-colors",
                  "after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full",
                  isActive ? "text-navy after:bg-primary" : "text-muted-foreground hover:text-foreground",
                )
              }
            >
              <n.icon className="size-4 shrink-0" />
              <span className="hidden md:inline">{t(`nav.${n.key}`)}</span>
            </NavLink>
          ))}
        </nav>
        <div className="justify-self-end">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-8 gap-1.5" aria-label={t("app.language")}>
                <Globe /> {lang.short}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup value={i18n.language} onValueChange={(v) => setLanguage(v as Language)}>
                {LANGUAGES.map((l) => (
                  <DropdownMenuRadioItem key={l.code} value={l.code}>
                    {l.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-auto p-4">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> {t("app.loading")}
          </div>
        ) : error ? (
          <div role="alert" className="mx-auto mt-16 max-w-md rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p className="font-medium">{t("app.loadError")}</p>
            <p className="mt-1 text-xs">{error}</p>
          </div>
        ) : (
          <motion.div
            key={location.pathname.split("/")[1]}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.15 }}
            className="h-full"
          >
            <Outlet />
          </motion.div>
        )}
      </main>
    </div>
  );
}
