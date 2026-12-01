import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { HistoryEvent } from "@/types";
import { fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

function historyText(h: HistoryEvent, t: TFunction) {
  const tr = (v?: string) => {
    if (!v) return "—";
    if (h.type === "STATUS_CHANGED") return t(`status.${v}`);
    if (["APPROVED", "APPROVAL_RESET"].includes(h.type)) return t(`approval.${v}`);
    return v;
  };
  return t(`history.${h.type}`, { approver: h.approver, from: tr(h.from), to: tr(h.to), detail: h.comment ?? "" });
}

export function ActivityList({ history, hideNote }: { history: HistoryEvent[]; hideNote?: boolean }) {
  const { t, i18n } = useTranslation();
  return (
    <>
      {!hideNote && <p className="mb-2 text-[11px] text-muted-foreground">{t("tasks:drawer.activityNote")}</p>}
      {/* fixed height, scrolls inside: a long history doesn't stretch the task popup (empty = just the note) */}
      <ol className={cn("space-y-2", history.length > 0 && "h-64 overflow-y-auto overscroll-contain pr-1")}>
        {history.map((h) => (
          <li key={h.id} className="flex gap-2 text-xs">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary/60" />
            <div className="min-w-0">
              <p className="text-foreground">{historyText(h, t)}</p>
              {h.comment && h.type !== "IMPORTED" && <p className="mt-0.5 rounded bg-muted px-2 py-1 text-muted-foreground">“{h.comment}”</p>}
              <p className="text-muted-foreground">
                {fmtDateTime(h.at, i18n.language)}
                {h.actorName && <> · {h.actorName}</>}
              </p>
            </div>
          </li>
        ))}
        {!history.length && <li className="text-xs text-muted-foreground">{t("empty.noActivity")}</li>}
      </ol>
    </>
  );
}
