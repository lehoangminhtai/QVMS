import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { TaskFilters } from "@/types";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { notifyError } from "@/app/providers/AppDataProvider";
import { exportTasks } from "@/services/data/excelService";
import { taskService, type TaskSort } from "@/services/data/taskService";
import { emptyFilters } from "@/lib/taskLogic";
import { todayIso } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Scope = "all" | "filtered";

interface Props {
  open: boolean;
  onClose(): void;
  /** Current filters / sort of the table — "Filtered tasks" exports exactly that result. */
  filters: TaskFilters;
  sort?: TaskSort;
  filteredCount: number;
  totalCount: number;
}

/** Rows are fetched only when you press Export — one Task@index?all=1 call for the chosen scope. */
export function ExportDialog({ open, onClose, filters, sort, filteredCount, totalCount }: Props) {
  const { t } = useTranslation();
  const [scope, setScope] = useState<Scope>("filtered");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setScope(filteredCount !== totalCount ? "filtered" : "all");
      setName(`QVMS_ValidationMaster_${todayIso().replace(/-/g, "")}`);
    }
  }, [open, filteredCount, totalCount]);

  const counts: Record<Scope, number> = { all: totalCount, filtered: filteredCount };

  const run = async () => {
    setBusy(true);
    try {
      const { rows } = await taskService.listAll(scope === "all" ? emptyFilters() : filters, sort);
      // approver columns + Items→Type sheet come from the exported rows themselves (server data)
      const itemTypes = [...new Map(rows.map((r) => [r.items, { name: r.items, type: r.type }])).values()];
      exportTasks(rows, [], itemTypes, `${name.trim() || "QVMS_export"}.xlsx`);
      toast.success(t("toast.exported", { count: rows.length }));
      onClose();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{t("tasks:export.title")}</DialogTitle>
          <DialogDescription className="text-xs">{t("tasks:export.subtitle")}</DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2">
          {(["all", "filtered"] as const).map((s) => (
            <label
              key={s}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm",
                scope === s && "border-primary bg-accent",
                !counts[s] && "cursor-not-allowed opacity-50",
              )}
            >
              <input type="radio" name="export-scope" disabled={!counts[s]} checked={scope === s} onChange={() => setScope(s)} />
              <span className="flex-1">{t(`tasks:export.scope_${s}`)}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{counts[s]}</span>
            </label>
          ))}
        </fieldset>
        <div className="space-y-1">
          <Label htmlFor="export-name" className="text-xs">{t("tasks:export.fileName")}</Label>
          <div className="flex items-center gap-1">
            <Input id="export-name" className="h-8" value={name} onChange={(e) => setName(e.target.value)} />
            <span className="text-xs text-muted-foreground">.xlsx</span>
          </div>
          <p className="text-[11px] text-muted-foreground">{t("tasks:export.note")}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>{t("actions.cancel")}</Button>
          <Button size="sm" onClick={run} disabled={busy || !counts[scope]}>
            {busy && <Loader2 className="animate-spin" />} {t("actions.export")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
