import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";

/** Floating spinner over a panel while its data is (re)loading — content underneath stays visible but dimmed. */
export function LoadingOverlay() {
  const { t } = useTranslation();
  return (
    <div role="status" aria-live="polite" className="absolute inset-0 z-40 flex items-center justify-center bg-card/50 backdrop-blur-[1px]">
      <div className="flex items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm text-muted-foreground shadow-lg">
        <Loader2 className="size-4 animate-spin text-primary" /> {t("app.loading")}
      </div>
    </div>
  );
}
