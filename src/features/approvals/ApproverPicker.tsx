import { useTranslation } from "react-i18next";
import { Loader2, Lock, UserCheck, UserRound } from "lucide-react";
import type { ValidationTask } from "@/types";
import { Checkbox } from "@/components/ui/checkbox";
import { useServerQuery } from "@/hooks/useServerQuery";
import { masterDataService } from "@/services/data/masterDataService";
import { fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

/**
 * Who signs a Doc task — create form, edit form, Submit modal. Tiles = the APPROVER users (+ anyone already on the
 * task, e.g. a since-deactivated signer), in column order. A signed approver stays ticked and can't be unticked
 * (the server refuses too); the others tick / untick freely. A Doc needs ≥ 1 (`error`).
 */
export function ApproverPicker({
  current = [],
  picked,
  onChange,
  error,
}: {
  /** the task's approver rows (edit / submit); empty on create */
  current?: ValidationTask["approvers"];
  picked: string[];
  onChange(names: string[]): void;
  error?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { data: master } = useServerQuery("master", () => masterDataService.get());
  const all = [...new Set([...(master?.approvers ?? []), ...current.map((a) => a.name)])];
  const signed = new Map(current.filter((a) => a.status === "APPROVED").map((a) => [a.name, a]));
  const toggle = (name: string, on: boolean) => onChange(all.filter((n) => (n === name ? on : picked.includes(n)))); // keeps column order
  const longest = Math.max(...all.map((n) => n.length), 4);
  // name (bold) + checkbox + icon + gaps + padding (+ the "🔒 Approved" tag when someone signed)
  const tileW = `calc(${Math.min(longest, 24)}ch + ${signed.size ? 9.5 : 5.25}rem)`;

  if (!master)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {t("app.loading")}
      </p>
    );
  return (
    <div className="space-y-2">
      {/* one width for every tile, sized to the longest name (≈ 1ch per letter + checkbox / icon / padding), capped */}
      <div className="flex flex-wrap gap-2">
        {all.map((name) => {
          const sign = signed.get(name);
          const on = !!sign || picked.includes(name);
          const Icon = sign ? UserCheck : UserRound;
          return (
            <label
              key={name}
              title={sign ? `${name} — ${t("approvalPicker.signedLocked")}` : name}
              style={{ width: tileW }}
              // unticked = a normal, clickable choice; ticked = blue tint, bold; signed = green, locked
              className={cn(
                "flex max-w-full items-center gap-2 rounded-md border bg-card px-2.5 py-2 text-sm text-foreground transition-colors",
                sign ? "cursor-not-allowed border-emerald-300 bg-emerald-50 font-semibold" : "cursor-pointer hover:border-primary/60 hover:bg-primary/5",
                on && !sign && "border-primary/50 bg-primary/5 font-semibold",
              )}
            >
              <Checkbox checked={on} disabled={!!sign} onCheckedChange={(c) => toggle(name, c === true)} />
              <Icon className={cn("size-4 shrink-0", sign ? "text-emerald-600" : on ? "text-primary" : "text-muted-foreground")} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {sign && (
                <span className="flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-emerald-700" title={sign.approvedAt ? fmtDateTime(sign.approvedAt, i18n.language) : undefined}>
                  <Lock className="size-3" aria-hidden /> {t("approval.APPROVED")}
                </span>
              )}
            </label>
          );
        })}
      </div>
      {error && <p className="text-xs font-medium text-destructive">{t("validation.approversRequired")}</p>}
    </div>
  );
}
