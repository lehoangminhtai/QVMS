import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Refresh button that also auto-refreshes every `seconds`; shows the countdown. Pauses while loading or tab hidden. */
export function RefreshButton({ onRefresh, loading, seconds }: { onRefresh(): void; loading: boolean; seconds: number }) {
  const { t } = useTranslation();
  const [left, setLeft] = useState(seconds);

  useEffect(() => {
    if (loading) return;
    setLeft(seconds); // fetch finished (or manual refresh) → restart countdown
    const id = setInterval(() => !document.hidden && setLeft((l) => l - 1), 1000);
    return () => clearInterval(id);
  }, [loading, seconds]);

  useEffect(() => {
    if (left <= 0) {
      setLeft(seconds);
      onRefresh();
    }
  }, [left, seconds, onRefresh]);

  return (
    <Button variant="outline" size="sm" onClick={onRefresh} disabled={loading} title={t("actions.refresh")} aria-label={t("actions.refresh")}>
      <RefreshCw className={loading ? "animate-spin" : ""} />
      {!loading && <span className="w-5 text-right tabular-nums text-muted-foreground">{left}s</span>}
    </Button>
  );
}
