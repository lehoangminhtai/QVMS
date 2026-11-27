import { useEffect, useMemo, useState } from "react";
import { Navigate, NavLink, useNavigate, useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Pencil, Plus, Search, Trash2, type LucideIcon } from "lucide-react";
import type { MasterKey, TaskType } from "@/types";
import { filtersToQuery } from "@/lib/taskLogic";
import { FIELD_ICONS } from "@/features/validation-tasks/components/TaskFormDialog";
import { useAppData } from "@/app/providers/AppDataProvider";
import { masterDataService } from "@/services/data/masterDataService";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { SimpleSelect } from "@/components/common/SimpleSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** URL slug per list: #/master-data/family, #/master-data/line, … */
const SLUGS: Record<MasterKey, string> = {
  families: "family",
  lines: "line",
  processes: "process",
  items: "item",
  owners: "owner",
  approvers: "approver",
};
const KEYS = Object.keys(SLUGS) as MasterKey[];
const ICONS: Record<MasterKey, LucideIcon> = {
  families: FIELD_ICONS.family,
  lines: FIELD_ICONS.lines,
  processes: FIELD_ICONS.process,
  items: FIELD_ICONS.items,
  owners: FIELD_ICONS.documentOwner,
  approvers: FIELD_ICONS.approver,
};
/** Task-list filter for "show the tasks that use this value" (approvers have no such filter). */
const TASK_FILTER: Partial<Record<MasterKey, "family" | "lines" | "process" | "items" | "owner">> = {
  families: "family",
  lines: "lines",
  processes: "process",
  items: "items",
  owners: "owner",
};
const keyOfSlug = (slug?: string) => KEYS.find((k) => SLUGS[k] === slug);

/** Master data screen (navbar "Master Data"). Language lives in the navbar switcher. */
export function MasterDataPage() {
  const { t } = useTranslation();
  const { master, tasks, addMaster, renameMaster, deleteMaster, setItemType } = useAppData();
  const { kind } = useParams();
  const key = keyOfSlug(kind) ?? "families";
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<{ from?: string; value: string; type: TaskType }>();
  const [del, setDel] = useState<string>();
  const navigate = useNavigate();

  const values = key === "items" ? master.items.map((i) => i.name) : master[key];
  const shown = values.filter((v) => v.toLowerCase().includes(q.toLowerCase()));
  const usage = useMemo(() => new Map(values.map((v) => [v, masterDataService.usage(tasks, key, v)])), [values, tasks, key]);
  const delUsage = del ? (usage.get(del) ?? 0) : 0;
  const editUsage = edit?.from ? (usage.get(edit.from) ?? 0) : 0;

  useEffect(() => setQ(""), [key]);

  const save = async () => {
    if (!edit) return;
    // Item type is edited inline in the table; the dialog only sets it on create.
    const ok = edit.from === undefined ? await addMaster(key, edit.value, edit.type) : edit.from === edit.value || (await renameMaster(key, edit.from, edit.value));
    if (ok) setEdit(undefined);
  };

  if (!keyOfSlug(kind)) return <Navigate to={`/master-data/${SLUGS.families}`} replace />;

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-3 md:grid-cols-[220px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]">
      <nav className="h-fit max-h-full self-start overflow-y-auto rounded-lg border bg-card p-1" aria-label={t("settings:tabs.master")}>
        {KEYS.map((k) => (
          <NavLink
            key={k}
            to={`/master-data/${SLUGS[k]}`}
            className={cn("flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm", key === k ? "bg-accent font-medium text-accent-foreground" : "hover:bg-muted")}
          >
            <span className="flex min-w-0 items-center gap-2">
              {(() => {
                const Icon = ICONS[k];
                return <Icon className={cn("size-4 shrink-0", key === k ? "text-primary" : "text-muted-foreground")} aria-hidden />;
              })()}
              <span className="truncate">{t(`settings:master.${k}`)}</span>
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">{(k === "items" ? master.items : master[k]).length}</span>
          </NavLink>
        ))}
      </nav>

      <section className="flex min-h-0 flex-col rounded-lg border bg-card">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-navy">{t(`settings:master.${key}`)}</h2>
            <p className="text-xs text-muted-foreground">{t(`settings:master.hint_${key}`)}</p>
          </div>
          <div className="relative ml-auto">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("actions.search")} className="h-8 w-52 pl-8" />
          </div>
          <Button size="sm" onClick={() => setEdit({ value: "", type: "Doc" })}>
            <Plus /> {t("actions.add")}
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
        <table className="w-full text-[13px]">
          <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 text-left font-medium">{t("settings:master.value")}</th>
              {key === "items" && <th className="px-4 py-2 text-left font-medium">{t("fields.type")}</th>}
              <th className="px-4 py-2 text-left font-medium">{t("settings:master.usage")}</th>
              <th className="w-24 px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {shown.map((v) => {
              const used = usage.get(v) ?? 0;
              const item = master.items.find((i) => i.name === v);
              return (
                <tr key={v} className="border-t hover:bg-accent/40">
                  <td className="px-4 py-1.5 font-medium whitespace-pre">{v}</td>
                  {key === "items" && (
                    <td className="px-4 py-1.5">
                      <SimpleSelect className="h-7 w-24" value={item?.type ?? "Doc"} onChange={(x) => setItemType(v, x as TaskType)} options={[{ value: "Doc", label: "Doc" }, { value: "Run", label: "Run" }]} />
                    </td>
                  )}
                  <td className="px-4 py-1.5">
                    {used ? (
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 text-xs text-blue-700">{t("settings:master.inUse", { count: used })}</span>
                    ) : (
                      <span className="text-xs text-muted-foreground">{t("settings:master.unused")}</span>
                    )}
                  </td>
                  <td className="px-4 py-1.5 text-right">
                    <Button variant="ghost" size="icon-sm" className="size-7" aria-label={t("actions.edit")} title={t("actions.edit")} onClick={() => setEdit({ from: v, value: v, type: item?.type ?? "Doc" })}>
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="size-7 text-destructive hover:text-destructive"
                      aria-label={t("actions.delete")}
                      title={used ? t("settings:master.cannotDelete", { count: used }) : t("actions.delete")}
                      onClick={() => setDel(v)}
                    >
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-xs text-muted-foreground">{t("empty.nothingHere")}</td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
      </section>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(undefined)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">
              {t(edit?.from !== undefined ? "settings:master.editTitle" : "settings:master.addTitle", { list: t(`settings:master.${key}`) })}
            </DialogTitle>
            <DialogDescription className="text-xs">{t("settings:master.dialogHint")}</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="md-value" className="text-xs">{t("settings:master.value")}<span className="text-destructive">*</span></Label>
              <Input id="md-value" autoFocus value={edit?.value ?? ""} onChange={(e) => edit && setEdit({ ...edit, value: e.target.value })} />
              {edit && !edit.value.trim() && <p className="text-xs text-muted-foreground">{t("validation.required")}</p>}
            </div>
            {key === "items" && edit && edit.from === undefined && (
              <div className="space-y-1">
                <Label className="text-xs">{t("fields.type")}</Label>
                <SimpleSelect value={edit.type} onChange={(x) => setEdit({ ...edit, type: x as TaskType })} options={[{ value: "Doc", label: "Doc" }, { value: "Run", label: "Run" }]} />
              </div>
            )}
            {editUsage > 0 && edit?.value !== edit?.from && (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("settings:master.renameWarning", { count: editUsage })}</p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setEdit(undefined)}>{t("actions.cancel")}</Button>
              <Button type="submit" size="sm" disabled={!edit?.value.trim()}>{t("actions.save")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!del && delUsage > 0}
        onOpenChange={(o) => !o && setDel(undefined)}
        title={t("settings:master.inUseTitle")}
        description={t(key === "approvers" ? "settings:master.inUseBodyApprover" : "settings:master.inUseBody", { value: del ?? "", count: delUsage })}
        secondary={
          TASK_FILTER[key]
            ? {
                label: t("settings:master.viewTasks"),
                onClick: () => {
                  const f = TASK_FILTER[key];
                  if (f && del) navigate(`/tasks${filtersToQuery({ [f]: [del] })}`);
                  setDel(undefined);
                },
              }
            : undefined
        }
        confirmLabel={t(key === "approvers" ? "settings:master.deleteRemove" : "settings:master.deleteCascade", { count: delUsage })}
        destructive
        onConfirm={async () => {
          if (del) await deleteMaster(key, del, true);
          setDel(undefined);
        }}
      />
      <ConfirmDialog
        open={!!del && delUsage === 0}
        onOpenChange={(o) => !o && setDel(undefined)}
        title={t("settings:master.deleteTitle")}
        description={t("settings:master.deleteBody", { value: del ?? "" })}
        confirmLabel={t("actions.delete")}
        destructive
        onConfirm={async () => {
          if (del) await deleteMaster(key, del);
          setDel(undefined);
        }}
      />
    </div>
  );
}
