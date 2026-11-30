import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Activity,
  Boxes,
  CalendarCheck,
  CalendarPlus,
  Check,
  CheckCircle2,
  Loader2,
  Mail,
  Users,
  ClipboardList,
  Factory,
  FileText,
  History,
  Pencil,
  Send,
  Tag,
  Trash2,
  UserCheck,
  UserRound,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { APPROVAL_STATUSES, TASK_STATUSES, type DateField, type TaskInput, type ValidationTask } from "@/types";
import { useAuth } from "@/app/providers/AuthProvider";
import { useAppData } from "@/app/providers/AppDataProvider";
import { fmtDate, isIsoDate, shiftIso } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { WORKFLOW } from "@/lib/workflow";
import { Checkbox } from "@/components/ui/checkbox";
import { masterDataService } from "@/services/data/masterDataService";
import { useServerQuery } from "@/hooks/useServerQuery";
import { documentsLocked, runDone } from "@/lib/taskLogic";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AsyncSelect } from "@/components/common/AsyncSelect";
import { SuggestInput } from "@/components/common/SuggestInput";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { DonePill, TaskStatusBadge } from "@/components/common/StatusBadge";
import { ProcessBadge, TypeBadge } from "@/components/common/TaskBadges";
import { TaskApprovals } from "@/features/approvals/TaskApprovals";
import { ApprovalActionDialog } from "@/features/approvals/ApprovalActionDialog";
import { ActivityList } from "./ActivityList";

const dateStr = z.string().refine((v) => !v || isIsoDate(v), "invalidDate");
const schema = z
  .object({
    family: z.string().trim().min(1, "required"),
    lines: z.string().trim().min(1, "required"),
    process: z.string().trim().min(1, "required"),
    items: z.string().min(1, "required"),
    type: z.enum(["Doc", "Run"], { message: "required" }),
    documents: z.string(),
    mustStart: dateStr,
    mustCompleted: dateStr,
    // manual mode only (WORKFLOW off) — with the workflow on these come from Submit / the creator
    status: z.enum(TASK_STATUSES),
    documentOwner: z.string(),
    documentSubmission: dateStr,
    approvers: z.array(
      z.object({ name: z.string(), status: z.enum(APPROVAL_STATUSES), comment: z.string().optional(), approvedAt: z.string().optional() }),
    ),
  })
  .refine((v) => !v.mustStart || !v.mustCompleted || v.mustStart < v.mustCompleted, { // Must Completed AFTER Must Start (server too)
    path: ["mustCompleted"],
    message: "dateOrder",
  });

type FormValues = z.infer<typeof schema>;

const toForm = (t: TaskInput): FormValues => ({
  family: t.family,
  lines: t.lines,
  process: t.process,
  items: t.items,
  type: t.type,
  documents: t.documents ?? "",
  mustStart: t.mustStart ?? "",
  mustCompleted: t.mustCompleted ?? "",
  status: t.status,
  documentOwner: t.documentOwner ?? "",
  documentSubmission: t.documentSubmission ?? "",
  approvers: t.approvers.map((a) => ({ ...a })),
});

const opt = (v: string) => v || undefined;

export const FIELD_ICONS: Record<string, LucideIcon> = {
  family: Boxes,
  lines: Factory,
  process: Workflow,
  items: ClipboardList,
  type: Tag,
  status: Activity,
  mustStart: CalendarPlus,
  mustCompleted: CalendarCheck,
  documents: FileText,
  documentOwner: UserRound,
  documentSubmission: Send,
  approver: UserCheck,
};

export type TaskDialogMode = "view" | "create" | "edit";

interface Props {
  open: boolean;
  mode: TaskDialogMode;
  initial: TaskInput;
  task?: ValidationTask; // live record (view / edit)
  onClose(): void;
  onSubmit(input: TaskInput): Promise<boolean>; // false → keep the dialog open (error already shown)
  onDelete?: () => void;
}

export function TaskFormDialog({ open, mode, initial, task, onClose, onSubmit, onDelete }: Props) {
  const { t, i18n } = useTranslation();
  const { hasRole, session } = useAuth();
  const isAdmin = hasRole("ADMIN"); // only admins edit approvals directly; others sign in the task details
  const [editing, setEditing] = useState(mode !== "view");
  const [pending, setPending] = useState<() => void>(); // action waiting for "discard changes?" confirmation

  // View → Edit happens in place; reopening (another task) starts in its mode again.
  useEffect(() => setEditing(mode !== "view"), [mode, task?.id]);

  // Approvers = the task's own approver rows (a new task gets them from the server on save).
  const me = session?.user.name;
  const initialValues = useMemo(
    () => ({ ...toForm(initial), documentOwner: initial.documentOwner ?? (mode === "create" ? me ?? "" : "") }), // manual: owner defaults to the creator
    [initial, mode, me],
  );

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: initialValues });
  const { register, control, handleSubmit, formState, reset, setValue, watch } = form;
  const { fields } = useFieldArray({ control, name: "approvers" });

  useEffect(() => {
    if (open) reset(initialValues);
  }, [open, initialValues, reset]);

  const creating = mode === "create";
  const isRun = watch("type") === "Run";
  const runIsDone = isRun && watch("status") === "COMPLETED";
  const mustStart = watch("mustStart");
  // Run has no document: clear it as soon as the Items makes the task a Run
  useEffect(() => {
    if (isRun && form.getValues("documents")) setValue("documents", "", { shouldDirty: true });
  }, [isRun, form, setValue]);
  // create (Doc): which approvers sign — every APPROVER user ticked by default
  const [picked, setPicked] = useState<string[]>([]);
  const [pickError, setPickError] = useState(false);
  // the approver users (Master@index.approvers) — only fetched for the create form
  const { data: master } = useServerQuery(creating ? "master" : "-", () => (creating ? masterDataService.get() : Promise.resolve(undefined)));
  useEffect(() => {
    if (master) setPicked(master.approvers);
  }, [master]);
  // a Doc needs ≥ 1 approver: the error shows as soon as the last one is unticked (and blocks Create)
  useEffect(() => {
    setPickError(!!master && !picked.length);
  }, [picked, master]);

  const err = (name: keyof FormValues) => {
    const m = formState.errors[name]?.message;
    return m ? <p className="text-xs text-destructive">{t(`validation.${m}`)}</p> : null;
  };

  const guard = (action: () => void) => (editing && formState.isDirty ? setPending(() => action) : action());
  const backToView = () => {
    reset(initialValues);
    setEditing(false);
  };
  const close = () => guard(onClose);
  const cancelEdit = () => guard(mode === "view" ? backToView : onClose);

  const submit = handleSubmit(async (v) => {
    // signed already → Documents may change (ADMIN) but not be cleared (server checks too)
    if (task && documentsLocked(task) && !v.documents.trim())
      return form.setError("documents", { message: "documentsLocked" }, { shouldFocus: true });
    const run = v.type === "Run";
    if (creating && !run && !picked.length) return setPickError(true); // a Doc needs ≥ 1 approver (server too)
    const now = new Date().toISOString();
    const ok = await onSubmit({
      family: v.family,
      lines: v.lines,
      process: v.process,
      items: v.items,
      type: v.type,
      documents: run ? undefined : opt(v.documents), // Run has no document
      mustStart: opt(v.mustStart),
      mustCompleted: opt(v.mustCompleted),
      // workflow: owner = whoever creates the task, submission date = set by Submit (both enforced by the server); manual: typed here
      documentOwner: WORKFLOW ? initial.documentOwner : opt(v.documentOwner),
      documentSubmission: WORKFLOW ? initial.documentSubmission : opt(v.documentSubmission),
      // create: the ticked approvers (Doc) — the server makes them Pending; others' cells are shaded
      approvers: creating ? (run ? [] : picked.map((name) => ({ name, status: "PENDING" as const }))) : v.approvers.map((a) => {
        const before = initial.approvers.find((b) => b.name === a.name);
        const changed = before?.status !== a.status;
        return { ...a, approvedAt: changed ? (a.status === "PENDING" ? undefined : now) : a.approvedAt };
      }),
      // Run: its "Completed" box; Doc: the workflow decides (manual mode: typed)
      status: run || !WORKFLOW ? v.status : initial.status,
    });
    if (!ok) return;
    if (mode === "view") setEditing(false);
    else onClose();
  });

  const viewTask = !editing ? task : undefined;
  const owner = creating ? session?.user.name : task?.documentOwner;

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && close()}>
        <DialogContent
          className={cn("flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0", viewTask ? "sm:max-w-6xl" : "sm:max-w-3xl lg:max-w-6xl")}
          {...(!viewTask && { "aria-describedby": undefined })} // the form has no description line (the view has its own)
        >
          {viewTask ? (
            <TaskView task={viewTask} onEdit={() => setEditing(true)} onDelete={onDelete} />
          ) : (
            <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
              <div className="border-b bg-muted/40 px-6 py-4 pr-12">
                <DialogTitle className="text-lg font-semibold text-navy">{t(`tasks:form.title_${creating ? "create" : "edit"}`)}</DialogTitle>
              </div>

              {/* wide screens: two columns (General + Schedule | Document + Approvals) so nothing needs scrolling;
                  narrow: one column, scrolls */}
              <div className="grid min-h-0 flex-1 grid-cols-1 content-start gap-4 overflow-y-auto px-6 py-5 lg:grid-cols-2">
                <div className="space-y-4">
                <Card title={t("tasks:sections.general")} icon={Boxes}>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field icon="family" label={t("fields.family")} required error={err("family")}>
                      <Controller control={control} name="family" render={({ field }) => (
                        <SuggestInput field="family" value={field.value} onChange={field.onChange} invalid={!!formState.errors.family} />
                      )} />
                    </Field>
                    <Field icon="lines" label={t("fields.lines")} required error={err("lines")}>
                      <Controller control={control} name="lines" render={({ field }) => (
                        <SuggestInput field="lines" value={field.value} onChange={field.onChange} invalid={!!formState.errors.lines} />
                      )} />
                    </Field>
                    <Field icon="process" label={t("fields.process")} required error={err("process")}>
                      <Controller control={control} name="process" render={({ field }) => (
                        <SuggestInput field="process" value={field.value} onChange={field.onChange} invalid={!!formState.errors.process} />
                      )} />
                    </Field>
                    <Field icon="items" label={t("fields.items")} required error={err("items")}
                      aside={watch("items") ? <TypeBadge type={watch("type")} /> : undefined}>
                      <Controller control={control} name="items" render={({ field }) => (
                        <AsyncSelect
                          field="items"
                          value={field.value}
                          onChange={(val, o) => {
                            field.onChange(val);
                            if (o?.type) setValue("type", o.type, { shouldDirty: true });
                          }}
                          invalid={!!formState.errors.items}
                        />
                      )} />
                    </Field>
                  </div>
                </Card>

                <Card title={t("tasks:sections.schedule")} icon={CalendarCheck}>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field icon="mustStart" label={t("fields.mustStart")} error={err("mustStart")}>
                      {/* a Run ticked Completed shows "Done" — what the lists will show (the date itself stays saved) */}
                      {runIsDone ? <DoneBox date={mustStart} /> : (
                        <Input type="date" className="h-9" {...register("mustStart")} aria-invalid={!!formState.errors.mustStart || undefined} />
                      )}
                    </Field>
                    <Field icon="mustCompleted" label={t("fields.mustCompleted")} error={err("mustCompleted")}>
                      {/* the picker starts the day after Must Start */}
                      {runIsDone ? <DoneBox date={watch("mustCompleted")} /> : (
                        <Input type="date" className="h-9" min={mustStart && isIsoDate(mustStart) ? shiftIso(mustStart, 1) : undefined} {...register("mustCompleted")} aria-invalid={!!formState.errors.mustCompleted || undefined} />
                      )}
                    </Field>
                    {isRun && (
                      // Run has no workflow: its worker just ticks it done
                      <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 sm:col-span-2">
                        <Controller control={control} name="status" render={({ field }) => (
                          <Checkbox checked={field.value === "COMPLETED"} onCheckedChange={(c) => field.onChange(c === true ? "COMPLETED" : "NOT_STARTED")} />
                        )} />
                        <span className="text-sm font-semibold text-emerald-800">{t("tasks:form.runCompleted")}</span>
                        <span className="text-xs text-emerald-700/80">{t("tasks:form.runCompletedHint")}</span>
                      </label>
                    )}
                  </div>
                </Card>

                </div>
                <div className="space-y-4">
                <Card title={t("tasks:sections.document")} icon={FileText}>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field icon="documents" label={t("fields.documents")} hint={isRun ? t("tasks:form.documentsRun") : undefined} error={err("documents")} className="sm:col-span-2">
                      {/* Run has no document (the server drops it too): no input at all — nothing to focus, no caret */}
                      {isRun ? (
                        <div aria-disabled className="flex h-9 cursor-not-allowed items-center rounded-md border bg-muted px-3 font-mono text-sm text-muted-foreground select-none">
                          —
                        </div>
                      ) : (
                        <Input className="h-9 font-mono" placeholder="VAL-VN-…" {...register("documents")} />
                      )}
                    </Field>
                    {WORKFLOW ? (
                      <>
                        <Field icon="documentOwner" label={t("fields.documentOwner")}>
                          <Locked>{owner ? <span className="font-medium">{owner}</span> : undefined}</Locked>
                        </Field>
                        <Field icon="documentSubmission" label={t("fields.documentSubmission")}>
                          <Locked>{fmtDate(initial.documentSubmission, i18n.language) || undefined}</Locked>
                        </Field>
                      </>
                    ) : (
                      <>
                        <Field icon="documentOwner" label={t("fields.documentOwner")}>
                          <Controller control={control} name="documentOwner" render={({ field }) => (
                            <AsyncSelect field="owner" value={field.value} onChange={field.onChange} allowEmpty />
                          )} />
                        </Field>
                        <Field icon="documentSubmission" label={t("fields.documentSubmission")} error={err("documentSubmission")}>
                          <Input type="date" className="h-9" {...register("documentSubmission")} aria-invalid={!!formState.errors.documentSubmission || undefined} />
                        </Field>
                        {watch("type") === "Doc" && ( // Run tasks have no status
                          <Field icon="status" label={t("fields.status")}>
                            <Controller control={control} name="status" render={({ field }) => (
                              <AsyncSelect field="status" value={field.value} onChange={field.onChange} />
                            )} />
                          </Field>
                        )}
                      </>
                    )}
                  </div>
                </Card>

                <Card title={t("tasks:sections.approvals")} icon={UserCheck}>
                  {creating && !isRun ? (
                    <ApproverPicker all={master?.approvers} picked={picked} onChange={setPicked} error={pickError} />
                  ) : isRun ? (
                    <p className="text-sm text-muted-foreground">{t("tasks:table.approvalNotRequired")}</p>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {fields.map((f, i) => (
                          <div key={f.id} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                            <span className="truncate text-sm font-medium">{f.name}</span>
                            <Controller control={control} name={`approvers.${i}.status`} render={({ field }) => (
                              <Segmented disabled={!isAdmin} value={field.value} onChange={field.onChange}
                                options={APPROVAL_STATUSES.map((s) => ({ value: s, label: t(`approval.${s}`) }))} />
                            )} />
                          </div>
                        ))}
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">{t(isAdmin ? "tasks:form.approvalNote" : "tasks:form.approvalNoteSign")}</p>
                    </>
                  )}
                </Card>
                </div>
              </div>

              <DialogFooter className="border-t bg-card px-6 py-3">
                <Button type="button" variant="outline" size="sm" onClick={cancelEdit} disabled={formState.isSubmitting}>
                  {t("actions.cancel")}
                </Button>
                <Button type="submit" size="sm" disabled={formState.isSubmitting || (creating && !isRun && pickError)}>
                  {formState.isSubmitting && <Loader2 className="animate-spin" />}
                  {creating ? t("actions.create") : t("actions.saveChanges")}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(undefined)}
        title={t("tasks:form.discardTitle")}
        description={t("tasks:form.discardBody")}
        confirmLabel={t("actions.discard")}
        destructive
        onConfirm={() => {
          const action = pending;
          setPending(undefined);
          action?.();
        }}
      />
    </>
  );
}

/** Read-only task popup: a header that stays put (title, badges, workflow actions) over a scrolling body. */
function TaskView({ task, onEdit, onDelete }: { task: ValidationTask; onEdit(): void; onDelete?: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { can, session } = useAuth();
  const { submitTask, approval } = useAppData();
  const [signing, setSigning] = useState(false);
  // Documents is typed right next to "Submit for approval"; the confirmation saves it and submits in one call
  const [docs, setDocs] = useState(task.documents ?? "");
  const [confirming, setConfirming] = useState(false);
  useEffect(() => setDocs(task.documents ?? ""), [task.id, task.documents]);

  const isDoc = task.type === "Doc";
  const mine = can.editTask(task); // only the creator (or an admin) edits / submits
  const canSubmit = WORKFLOW && mine && isDoc && task.status === "NOT_STARTED"; // Run tasks are never submitted; manual mode: no Submit
  const missingDocs = isDoc && !docs.trim();
  const recipients = task.approvers.filter((a) => a.status === "PENDING").map((a) => a.name); // who still has to sign
  // the signed-in approver's own row, while the task waits for signatures (manual mode: any time)
  const myRow =
    isDoc && (!WORKFLOW || task.status === "PENDING_APPROVAL")
      ? task.approvers.find((a) => a.name === session?.user.name && can.sign(a.name) && a.status === "PENDING")
      : undefined;

  const date = (f: DateField) =>
    fmtDate(task[f], lang) || (task.source?.cells[f]?.text ? <span className="italic text-muted-foreground">“{task.source.cells[f]!.text}”</span> : undefined);

  return (
    <>
      {/* header: outside the scroll area → always visible (title, badges, workflow actions, Documents + Submit) */}
      <div className="border-b bg-muted/40 px-6 pt-4 pb-4 pr-12">
        <p className="truncate text-xs whitespace-pre text-muted-foreground">{task.family} › {task.lines} › {task.process}</p>
        <DialogTitle className="mt-0.5 text-xl font-semibold text-navy">{task.items}</DialogTitle>
        <DialogDescription className="sr-only">{t("tasks:drawer.description")}</DialogDescription>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <TaskStatusBadge task={task} />
          <TypeBadge type={task.type} />
          <ProcessBadge process={task.process} />
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {myRow && (
              <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700" onClick={() => setSigning(true)}>
                <Check /> {t("approvalDialog.submit_APPROVE")}
              </Button>
            )}
            {mine && (
              <Button size="sm" variant="outline" onClick={onEdit}>
                <Pencil /> {t("actions.edit")}
              </Button>
            )}
            {onDelete && can.deleteTask(task) && (
              <Button size="sm" variant="outline" onClick={onDelete} aria-label={t("actions.delete")} title={t("actions.delete")} className="text-destructive hover:text-destructive">
                <Trash2 />
              </Button>
            )}
          </div>
        </div>

        {canSubmit && (
          <form
            className="mt-3 rounded-lg border border-primary/40 bg-card p-3 shadow-sm"
            onSubmit={(e) => {
              e.preventDefault();
              if (!missingDocs) setConfirming(true);
            }}
          >
            <Label htmlFor="submit-documents" className="mb-1.5 gap-1.5 text-xs font-semibold text-navy">
              <FileText className="size-3.5 text-primary" aria-hidden />
              {t("fields.documents")}
              {isDoc && <span className="-ml-1 text-destructive">*</span>}
            </Label>
            <div className="flex gap-2">
              <Input id="submit-documents" value={docs} onChange={(e) => setDocs(e.target.value)} maxLength={100} placeholder="VAL-VN-…"
                className="h-10 flex-1 font-mono text-[15px] font-semibold text-navy" />
              <Button type="submit" className="h-10 px-5" disabled={missingDocs}>
                <Send /> {t("actions.submit")}
              </Button>
            </div>
          </form>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-muted/20 px-6 py-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Card title={t("tasks:sections.general")} icon={Boxes}>
            <Rows>
              <Row icon="family" label={t("fields.family")}>{task.family}</Row>
              <Row icon="lines" label={t("fields.lines")}><span className="whitespace-pre">{task.lines}</span></Row>
              <Row icon="process" label={t("fields.process")}>{task.process}</Row>
              <Row icon="items" label={t("fields.items")}><span className="font-semibold text-navy">{task.items}</span></Row>
              <Row icon="type" label={t("fields.type")}><TypeBadge type={task.type} /></Row>
            </Rows>
          </Card>
          <Card title={t("tasks:sections.schedule")} icon={CalendarCheck}>
            <Rows>
              {/* a Run ticked Completed reads "Done" (the date is the pill's tooltip) */}
              <Row icon="mustStart" label={t("fields.mustStart")}>{runDone(task) ? <DonePill date={task.mustStart} /> : date("mustStart")}</Row>
              <Row icon="mustCompleted" label={t("fields.mustCompleted")}>{runDone(task) ? <DonePill date={task.mustCompleted} /> : date("mustCompleted")}</Row>
            </Rows>
          </Card>
          <Card title={t("tasks:sections.document")} icon={FileText}>
            <Rows>
              <Row icon="documents" label={t("fields.documents")}>{task.documents && <span className="font-mono text-[13px] font-semibold whitespace-pre text-navy">{task.documents}</span>}</Row>
              <Row icon="documentOwner" label={t("fields.documentOwner")}>{task.documentOwner}</Row>
              <Row icon="documentSubmission" label={t("fields.documentSubmission")} empty={t("tasks:drawer.notSubmitted")}>{date("documentSubmission")}</Row>
            </Rows>
          </Card>
        </div>

        <Card title={t("tasks:sections.approvals")} icon={UserCheck}>
          {isDoc ? <TaskApprovals task={task} /> : <p className="text-sm text-muted-foreground">{t("tasks:table.approvalNotRequired")}</p>}
        </Card>

        <Card title={t("tasks:sections.activity")} icon={History}>
          <ActivityList history={task.history} hideNote />
        </Card>
      </div>

      <SubmitDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        task={task}
        documents={docs.trim()}
        recipients={isDoc ? recipients : []}
        onConfirm={() => submitTask(task.id, docs.trim())}
      />

      {myRow && (
        <ApprovalActionDialog
          open={signing}
          action="APPROVE"
          approver={myRow.name}
          task={task}
          onClose={() => setSigning(false)}
          onSubmit={async (comment) => {
            await approval(task.id, myRow.name, "APPROVE", comment || undefined);
            setSigning(false);
          }}
        />
      )}
    </>
  );
}

/** "Submit for approval?" — shows what goes out (subject, Documents) and to whom, before the one-call submit. */
export function SubmitDialog({ open, onClose, task, documents, recipients, onConfirm }: {
  open: boolean; onClose(): void; task: ValidationTask; documents: string; recipients: string[]; onConfirm(): Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    const ok = await onConfirm();
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-xl">
        <div className="flex items-start gap-3 border-b bg-muted/40 px-6 py-4 pr-12">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-white shadow-sm">
            <Send className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <DialogTitle className="text-lg font-semibold text-navy">{t("tasks:submit.title")}</DialogTitle>
            <DialogDescription className="text-xs">{t("tasks:submit.intro")}</DialogDescription>
          </div>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div>
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <Mail className="size-3.5" aria-hidden /> {t("tasks:submit.subject")}
            </p>
            <p className="rounded-lg border bg-muted/40 px-3.5 py-2.5 text-sm font-semibold whitespace-pre-wrap text-foreground">
              {t("tasks:submit.subjectText", { items: task.items, family: task.family, lines: task.lines, process: task.process })}
            </p>
          </div>

          <div>
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <FileText className="size-3.5" aria-hidden /> {t("fields.documents")}
            </p>
            <div className="flex items-center gap-3 rounded-lg border-2 border-primary/50 bg-primary/5 px-4 py-3">
              <FileText className="size-6 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 font-mono text-lg font-bold break-all text-navy">{documents || "—"}</span>
            </div>
          </div>

          <div>
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <Users className="size-3.5" aria-hidden /> {t("tasks:submit.recipients", { count: recipients.length })}
            </p>
            {recipients.length ? (
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {recipients.map((n) => (
                  <li key={n} className="flex items-center gap-2.5 rounded-lg border bg-card px-3 py-2.5 shadow-xs">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <UserRound className="size-5" aria-hidden />
                    </span>
                    <span className="truncate text-sm font-semibold text-foreground">{n}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 rounded-lg border border-dashed px-3.5 py-3 text-sm text-muted-foreground">
                <CheckCircle2 className="size-4 text-emerald-600" aria-hidden /> {t("tasks:submit.noRecipients")}
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="border-t bg-muted/30 px-6 py-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t("actions.cancel")}
          </Button>
          <Button type="button" onClick={confirm} disabled={busy} className="px-5">
            {busy ? <Loader2 className="animate-spin" /> : <Send />} {t("actions.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Card({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <section className="rounded-lg border bg-card">
      <h3 className="flex items-center gap-2 border-b px-4 py-2.5 text-[13px] font-semibold text-navy">
        <Icon className="size-4 text-primary" aria-hidden />
        {title}
      </h3>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return <dl className="divide-y divide-slate-100">{children}</dl>;
}

function Row({ icon, label, empty, children }: { icon: keyof typeof FIELD_ICONS; label: string; empty?: string; children?: ReactNode }) {
  const { t } = useTranslation();
  const Icon = FIELD_ICONS[icon];
  return (
    <div className="flex items-start gap-3 py-2 first:pt-0 last:pb-0">
      <dt className="flex w-32 shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5 shrink-0" aria-hidden />
        {label}
      </dt>
      <dd className="min-w-0 flex-1 text-sm break-words">{children || <span className="text-muted-foreground/70">{empty ?? t("common.empty")}</span>}</dd>
    </div>
  );
}

function Field({ icon, label, required, error, hint, aside, className, children }: {
  icon: keyof typeof FIELD_ICONS; label: string; required?: boolean; error?: ReactNode; hint?: string; aside?: ReactNode; className?: string; children: ReactNode;
}) {
  const Icon = FIELD_ICONS[icon];
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <Label className="gap-1.5 text-xs font-semibold text-foreground/80">
        <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="truncate">{label}</span>
        {required && <span className="-ml-1 text-destructive">*</span>}
        {aside && <span className="ml-auto">{aside}</span>}
      </Label>
      {children}
      {error}
      {hint && !error && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** A value the user cannot change here (set by the server / the workflow). */
function Locked({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex h-9 items-center rounded-md border border-dashed bg-muted/50 px-3 text-sm">
      {children ?? <span className="text-muted-foreground/70">{t("common.empty")}</span>}
    </div>
  );
}

/**
 * Create (Doc): tick who has to sign. Unticked approvers aren't required on this task — their cells are shaded
 * like a Run's. All are ticked to start with.
 */
/** Must Start / Must Completed of a Run ticked Completed: a locked "Done" box (the date as a small note). */
function DoneBox({ date }: { date?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <div className="flex h-9 items-center gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 text-sm">
      <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
      <span className="font-semibold text-emerald-800">{t("tasks:table.done")}</span>
      {date && isIsoDate(date) && <span className="ml-auto text-xs text-emerald-700/70 tabular-nums">{fmtDate(date, i18n.language)}</span>}
    </div>
  );
}

function ApproverPicker({ all = [], picked, onChange, error }: { all?: string[]; picked: string[]; onChange(v: string[]): void; error: boolean }) {
  const { t } = useTranslation();
  const toggle = (name: string, on: boolean) => onChange(all.filter((n) => (n === name ? on : picked.includes(n)))); // keeps column order
  const longest = Math.max(...all.map((n) => n.length), 4);
  const tileW = `calc(${Math.min(longest, 24)}ch + 5.25rem)`; // name (bold) + checkbox + icon + gaps + padding
  if (!all.length) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {t("app.loading")}</p>;
  return (
    <div className="space-y-2">
      {/* one width for every tile, sized to the longest name (≈ 1ch per letter + checkbox / icon / padding), capped */}
      <div className="flex flex-wrap gap-2">
        {all.map((name) => {
          const on = picked.includes(name);
          return (
            <label
              key={name}
              title={name}
              style={{ width: tileW }}
              // unticked = a normal, clickable choice (white, regular text); ticked = blue tint, bold
              className={cn(
                "flex max-w-full cursor-pointer items-center gap-2 rounded-md border bg-card px-2.5 py-2 text-sm text-foreground transition-colors hover:border-primary/60 hover:bg-primary/5",
                on && "border-primary/50 bg-primary/5 font-semibold",
              )}
            >
              <Checkbox checked={on} onCheckedChange={(c) => toggle(name, c === true)} />
              <UserRound className={cn("size-4 shrink-0", on ? "text-primary" : "text-muted-foreground")} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{name}</span>
            </label>
          );
        })}
      </div>
      {error && <p className="text-xs font-medium text-destructive">{t("validation.approversRequired")}</p>}
    </div>
  );
}

/** Two-option toggle (approver: pending / signed) — same look as the Gantt Day/Week/Month switch. */
function Segmented({ value, onChange, options, disabled }: { value: string; onChange(v: string): void; options: { value: string; label: string }[]; disabled?: boolean }) {
  return (
    <div role="radiogroup" className={cn("inline-flex shrink-0 rounded-md border bg-card p-0.5", disabled && "opacity-60")}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded px-2.5 py-1 text-xs font-medium disabled:cursor-not-allowed",
            value === o.value ? (o.value === "APPROVED" ? "bg-emerald-600 text-white" : "bg-navy text-white") : "text-muted-foreground hover:bg-accent",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

