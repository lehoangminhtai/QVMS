import type { ReactNode } from "react";
import { NavLink, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { CalendarRange, Database, LayoutDashboard, ListChecks, Loader2 } from "lucide-react";
import logo from "../../../asset/logo.png";
import { useAppData } from "@/app/providers/AppDataProvider";
import { useAuth } from "@/app/providers/AuthProvider";
import { cn } from "@/lib/utils";
import { LanguageMenu } from "@/components/common/LanguageMenu";
import { UserMenu } from "@/features/auth/UserMenu";

const NAV = [
  { to: "/", key: "dashboard", icon: LayoutDashboard },
  { to: "/tasks", key: "tasks", icon: ListChecks },
  { to: "/gantt", key: "gantt", icon: CalendarRange },
  { to: "/master-data", key: "masterData", icon: Database, adminOnly: true },
] as const;

export function AppLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { loading, error } = useAppData();
  const location = useLocation();
  const { can } = useAuth();
  const nav = NAV.filter((n) => !("adminOnly" in n) || can.manageMaster);

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      {/* Top navbar instead of a sidebar: content gets the full width. */}
      <header className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 border-b bg-card px-4">
        <div className="flex shrink-0 items-center gap-2">
          {/* fixed height, width from the image's own ratio — never stretched */}
          <img src={logo} alt="ACUMEN" className="h-8 w-auto object-contain" />
          <p className="hidden text-4xl font-black leading-none tracking-tight text-navy sm:block">QVMS</p>
        </div>
        <nav className="flex min-w-0 items-center justify-center gap-0.5 self-stretch overflow-x-auto" aria-label={t("app.navigation")}>
          {nav.map((n) => (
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
        <div className="flex items-center gap-1 justify-self-end">
          <LanguageMenu />
          <UserMenu />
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
            {children}
          </motion.div>
        )}
      </main>
    </div>
  );
}
