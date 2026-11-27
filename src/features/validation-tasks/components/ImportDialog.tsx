import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, AlertTriangle, FileUp, Loader2 } from "lucide-react";
import type { ImportMode, ImportResult } from "@/types";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useAppData } from "@/app/providers/AppDataProvider";
import { ExcelImportError, parseWorkbook } from "@/services/data/excelService";
import { taskService } from "@/services/data/taskService";
import { useOptions } from "@/hooks/useOptions";
import { fmtDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

export function ImportDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t, i18n } = useTranslation();
  const { importTasks } = useAppData();
  // Items→Type mapping from the server (one call when the dialog opens) — used when a file has no `table` sheet
  const { options: itemOptions } = useOptions("items", open);
  const [matches, setMatches] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<ImportResult>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<ImportMode>("merge");

  const resetState = () => {
    setResult(undefined);
    setMatches(0);
    setError(undefined);
    setFileName("");
    setMode("merge");
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    resetState();
    setFileName(file.name);
    if (!/\.xlsx$/i.test(file.name)) return setError(t("tasks:import.errors.FILE_TYPE"));
    setBusy(true);
    try {
      const parsed = parseWorkbook(await file.arrayBuffer(), itemOptions.map((o) => ({ name: o.value, type: o.type ?? "Doc" })));
      setResult(parsed);
      // one call: how many parsed rows already exist (merge key), computed on the server
      const keys = parsed.tasks.map(({ family, lines, process, items }) => ({ family, lines, process, items }));
      setMatches(keys.length ? (await taskService.importCheck(keys)).matching : 0);
    } catch (e) {
      setError(e instanceof ExcelImportError ? t(`tasks:import.errors.${e.code}`, { detail: e.detail }) : String(e));
    } finally {
      setBusy(false);
    }
  };

  const errors = result?.issues.filter((i) => i.level === "error") ?? [];
  const warnings = result?.issues.filter((i) => i.level === "warning") ?? [];

  const close = () => {
    resetState();
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="gap-0 p-0 sm:max-w-4xl">
        <DialogHeader className="border-b px-5 py-4">
          <DialogTitle className="text-base">{t("tasks:import.title")}</DialogTitle>
          <DialogDescription className="text-xs">{t("tasks:import.subtitle")}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[70vh] space-y-4 overflow-y-auto px-5 py-4">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              onFile(e.dataTransfer.files[0]);
            }}
            className="flex w-full flex-col items-center gap-1 rounded-lg border border-dashed bg-muted/40 px-4 py-6 text-sm hover:bg-muted"
          >
            {busy ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : <FileUp className="size-5 text-muted-foreground" />}
            <span className="font-medium">{fileName || t("tasks:import.choose")}</span>
            <span className="text-xs text-muted-foreground">{t("tasks:import.hint")}</span>
          </button>
          <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              <AlertCircle className="mt-0.5 size-4 shrink-0" /> {error}
            </div>
          )}

          {result && (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <Stat label={t("tasks:import.sheet")} value={result.sheet} />
                <Stat label={t("tasks:import.valid")} value={result.tasks.length} />
                <Stat label={t("tasks:import.invalid")} value={result.invalidRows.length} tone={result.invalidRows.length ? "error" : undefined} />
                <Stat label={t("tasks:import.warnings")} value={warnings.length} tone={warnings.length ? "warn" : undefined} />
                <Stat label={t("tasks:import.matching")} value={matches} />
              </div>
              <p className="text-xs text-muted-foreground">
                {t("tasks:import.approversFound")}: <span className="font-medium text-foreground">{result.approverNames.join(", ") || "—"}</span>
              </p>

              {(errors.length > 0 || warnings.length > 0) && (
                <div className="max-h-40 overflow-y-auto rounded-md border text-xs">
                  {[...errors, ...warnings].map((i, k) => (
                    <div key={k} className={cn("flex items-start gap-2 border-b px-3 py-1.5 last:border-0", i.level === "error" ? "bg-red-50/60" : "")}>
                      {i.level === "error" ? <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-red-600" /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />}
                      <span className="w-16 shrink-0 font-mono">{t("tasks:import.row", { row: i.row })}</span>
                      <span>
                        {t(`tasks:import.issues.${i.code}`, { field: i.field ? t(`fields.${i.field}`, { defaultValue: i.field }) : "", value: i.value ?? "" })}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-xs">
                  <thead className="bg-muted text-muted-foreground">
                    <tr>
                      {["family", "lines", "process", "items", "type", "mustStart", "mustCompleted", "documentOwner", "status"].map((k) => (
                        <th key={k} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">{t(`fields.${k}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.tasks.slice(0, 8).map((x) => (
                      <tr key={x.id} className="border-t">
                        <td className="px-2 py-1">{x.family}</td>
                        <td className="px-2 py-1 whitespace-pre">{x.lines}</td>
                        <td className="px-2 py-1">{x.process}</td>
                        <td className="px-2 py-1">{x.items}</td>
                        <td className="px-2 py-1">{x.type}</td>
                        <td className="px-2 py-1">{fmtDate(x.mustStart, i18n.language) || x.source?.cells.mustStart?.text || "—"}</td>
                        <td className="px-2 py-1">{fmtDate(x.mustCompleted, i18n.language) || x.source?.cells.mustCompleted?.text || "—"}</td>
                        <td className="px-2 py-1">{x.documentOwner ?? "—"}</td>
                        <td className="px-2 py-1">{t(`status.${x.status}`)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {result.tasks.length > 8 && (
                  <p className="border-t px-2 py-1.5 text-xs text-muted-foreground">{t("tasks:import.more", { count: result.tasks.length - 8 })}</p>
                )}
              </div>

              <fieldset className="space-y-2">
                <legend className="mb-1 text-xs font-semibold">{t("tasks:import.mode")}</legend>
                {(["merge", "replace"] as const).map((m) => (
                  <label key={m} className={cn("flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm", mode === m && "border-primary bg-accent")}>
                    <input type="radio" name="import-mode" className="mt-1 accent-[var(--primary)]" checked={mode === m} onChange={() => setMode(m)} />
                    <span>
                      <span className="font-medium">{t(`tasks:import.mode_${m}`)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {t(`tasks:import.mode_${m}_hint`, { updated: matches, added: (result?.tasks.length ?? 0) - matches })}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
            </>
          )}
        </div>
        <DialogFooter className="border-t px-5 py-3">
          <Button variant="outline" size="sm" onClick={close}>{t("actions.cancel")}</Button>
          <Button
            size="sm"
            variant={mode === "replace" ? "destructive" : "default"}
            disabled={!result || !result.tasks.length}
            onClick={async () => {
              if (!result) return;
              if (await importTasks(result, mode)) close();
            }}
          >
            {t("tasks:import.apply", { count: result?.tasks.length ?? 0 })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: "error" | "warn" }) {
  return (
    <div className="rounded-md border px-3 py-2">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={cn("truncate text-sm font-semibold", tone === "error" && "text-red-700", tone === "warn" && "text-amber-700")}>{value}</p>
    </div>
  );
}
