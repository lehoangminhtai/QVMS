import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { Globe } from "lucide-react";
import type { Language } from "@/types";
import { LANGUAGES, setLanguage } from "@/i18n";
import { dateLocale } from "@/lib/dates";
import { WEEK_STARTS, setWeekStart, useWeekStart, type WeekStart } from "@/lib/weekStart";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** A known week: 2024-01-06 is a Saturday, 07 a Sunday, 08 a Monday → the weekday's name in the UI language. */
const DAY_OF: Record<WeekStart, Date> = { 6: new Date(2024, 0, 6), 0: new Date(2024, 0, 7), 1: new Date(2024, 0, 8) };

/** Language + region: UI language, and the first day of the week (the Gantt's weeks follow it). */
export function LanguageMenu() {
  const { t, i18n } = useTranslation();
  const weekStart = useWeekStart();
  const lang = LANGUAGES.find((l) => l.code === i18n.language) ?? LANGUAGES[2];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5" aria-label={t("app.language")}>
          <Globe /> {lang.short}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuLabel className="text-xs text-muted-foreground">{t("app.language")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={i18n.language} onValueChange={(v) => setLanguage(v as Language)}>
          {LANGUAGES.map((l) => (
            <DropdownMenuRadioItem key={l.code} value={l.code}>
              {l.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">{t("app.weekStart")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={String(weekStart)} onValueChange={(v) => setWeekStart(Number(v) as WeekStart)}>
          {WEEK_STARTS.map((d) => (
            <DropdownMenuRadioItem key={d} value={String(d)}>
              {format(DAY_OF[d], "EEEE", { locale: dateLocale(i18n.language) })}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
