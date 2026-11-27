import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ValidationTask } from "@/types";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAppData } from "@/app/providers/AppDataProvider";
import { exportTasks } from "@/services/data/excelService";
import { todayIso } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type Scope = "all" | "filtered" | "selected";

interface Props {
  open: boolean;
  onClose(): void;
  filtered: ValidationTask[];
  selected?: ValidationTask[];
}

export function ExportDialog({ open, onClose, filtered, selected = [] }: Props) {
  const { t } = useTranslation();
  const { tasks, master } = useAppData();
  const [scope, setScope] = useState<Scope>("filtered");
  const [name, setName] = useState("");

  useEffect(() => {
    if (open) {
      setScope(selected.length ? "selected" : filtered.length !== tasks.length ? "filtered" : "all");
      setName(`QVMS_ValidationMaster_${todayIso().replace(/-/g, "")}`);
    }
  }, [open, selected.length, filtered.length, tasks.length]);

  const sets: Record<Scope, ValidationTask[]> = { all: tasks, filtered, selected };

  const run = () => {
    const rows = sets[scope];
    exportTasks(rows, master.approvers, master.items, `${name.trim() || "QVMS_export"}.xlsx`);
    toast.success(t("toast.exported", { count: rows.length }));
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{t("tasks:export.title")}</DialogTitle>
          <DialogDescription className="text-xs">{t("tasks:export.subtitle")}</DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2">
          {(["all", "filtered", "selected"] as const).filter((s) => s !== "selected" || selected.length > 0).map((s) => (
            <label
              key={s}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm",
                scope === s && "border-primary bg-accent",
                !sets[s].length && "cursor-not-allowed opacity-50",
              )}
            >
              <input type="radio" name="export-scope" disabled={!sets[s].length} checked={scope === s} onChange={() => setScope(s)} />
              <span className="flex-1">{t(`tasks:export.scope_${s}`)}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{sets[s].length}</span>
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
          <Button variant="outline" size="sm" onClick={onClose}>{t("actions.cancel")}</Button>
          <Button size="sm" onClick={run} disabled={!sets[scope].length}>{t("actions.export")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
