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
  ChevronLeft,
  ChevronRight,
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
import { useAppData } from "@/app/providers/AppDataProvider";
import { fmtDate, isIsoDate } from "@/lib/dates";
import { approvalSummary, displayStatus, isScheduleDerived, typeForItem } from "@/lib/taskLogic";
import { SUMMARY_META } from "@/lib/statusMeta";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/common/SimpleSelect";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { StatusBadge } from "@/components/common/StatusBadge";
import { TaskApprovals } from "@/features/approvals/TaskApprovals";
import { ActivityList } from "./ActivityList";

const dateStr = z.string().refine((v) => !v || isIsoDate(v), "invalidDate");
const schema = z
  .object({
    family: z.string().min(1, "required"),
    lines: z.string().min(1, "required"),
    process: z.string().min(1, "required"),
    items: z.string().min(1, "required"),
    type: z.enum(["Doc", "Run"], { message: "required" }),
    documents: z.string(),
    mustStart: dateStr,
    mustCompleted: dateStr,
    documentOwner: z.string(),
    documentSubmission: dateStr,
    approvers: z.array(
      z.object({ name: z.string(), status: z.enum(APPROVAL_STATUSES), comment: z.string().optional(), approvedAt: z.string().optional() }),
    ),
    status: z.enum(TASK_STATUSES),
  })
  .refine((v) => !v.mustStart || !v.mustCompleted || v.mustStart <= v.mustCompleted, {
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
  documentOwner: t.documentOwner ?? "",
  documentSubmission: t.documentSubmission ?? "",
  approvers: t.approvers.map((a) => ({ ...a })),
  status: t.status,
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

export type TaskDialogMode = "view" | "create" | "edit" | "duplicate";

interface Props {
  open: boolean;
  mode: TaskDialogMode;
  initial: TaskInput;
  task?: ValidationTask; // live record (view / edit)
  onClose(): void;
  onSubmit(input: TaskInput): Promise<boolean>; // false → keep the dialog open (error already shown)
  onDelete?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  position?: string;
}

export function TaskFormDialog({ open, mode, initial, task, onClose, onSubmit, onDelete, onPrev, onNext, position }: Props) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { master } = useAppData();
  const [editing, setEditing] = useState(mode !== "view");
  const [pending, setPending] = useState<() => void>(); // action waiting for "discard changes?" confirmation

  // View → Edit happens in place; opening another task (prev/next) returns to view.
  useEffect(() => setEditing(mode !== "view"), [mode, task?.id]);

  // Approvers: everyone in master data plus anyone already on the task.
  const initialValues = useMemo(() => {
    const names = [...initial.approvers.map((a) => a.name)];
    for (const n of master.approvers) if (!names.includes(n)) names.push(n);
    return toForm({
      ...initial,
      approvers: names.map((n) => initial.approvers.find((a) => a.name === n) ?? { name: n, status: "PENDING" }),
    });
  }, [initial, master.approvers]);

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: initialValues });
  const { register, control, handleSubmit, formState, reset, setValue, watch } = form;
  const { fields } = useFieldArray({ control, name: "approvers" });

  useEffect(() => {
    if (open) reset(initialValues);
  }, [open, initialValues, reset]);

  const items = watch("items");
  const mappedType = typeForItem(items, master.items);
  useEffect(() => {
    if (editing && mappedType) setValue("type", mappedType, { shouldDirty: true, shouldValidate: formState.isSubmitted });
  }, [editing, mappedType, setValue, formState.isSubmitted]);

  const toOpts = (vals: string[]) => vals.map((v) => ({ value: v, label: v }));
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
    const now = new Date().toISOString();
    const ok = await onSubmit({
      family: v.family,
      lines: v.lines,
      process: v.process,
      items: v.items,
      type: v.type,
      documents: opt(v.documents),
      mustStart: opt(v.mustStart),
      mustCompleted: opt(v.mustCompleted),
      documentOwner: opt(v.documentOwner),
      documentSubmission: opt(v.documentSubmission),
      approvers: v.approvers.map((a) => {
        const before = initial.approvers.find((b) => b.name === a.name);
        const changed = before?.status !== a.status;
        return { ...a, approvedAt: changed ? (a.status === "PENDING" ? undefined : now) : a.approvedAt };
      }),
      status: v.status,
    });
    if (!ok) return;
    if (mode === "view") setEditing(false);
    else onClose();
  });

  const v = !editing ? task : undefined; // narrowed task while viewing
  const viewing = !!v;
  const title = viewing ? t("tasks:form.title_view") : t(`tasks:form.title_${mode === "view" ? "edit" : mode}`);

  // read-only value for view mode
  const text = (v?: string) => (v ? <span className="whitespace-pre">{v}</span> : undefined);
  const date = (f: DateField) => (task ? fmtDate(task[f], lang) || (task.source?.cells[f]?.text && <span className="italic">“{task.source.cells[f]!.text}”</span>) || undefined : undefined);

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && close()}>
        <DialogContent className="gap-0 p-0 sm:max-w-3xl">
          <DialogHeader className="border-b px-5 py-4 pr-12">
            <div className="flex items-center gap-2">
              <DialogTitle className="text-base">{title}</DialogTitle>
              {v && (
                <div className="ml-auto flex items-center">
                  {position && <span className="mr-1 text-xs text-muted-foreground tabular-nums">{position}</span>}
                  <Button variant="ghost" size="icon-sm" onClick={onPrev} disabled={!onPrev} aria-label={t("actions.previous")}>
                    <ChevronLeft />
                  </Button>
                  <Button variant="ghost" size="icon-sm" onClick={onNext} disabled={!onNext} aria-label={t("actions.next")}>
                    <ChevronRight />
                  </Button>
                </div>
              )}
            </div>
            <DialogDescription className="text-xs whitespace-pre">
              {v ? `${v.family} › ${v.lines} › ${v.process} › ${v.items}` : t("tasks:form.subtitle")}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="contents" noValidate>
            <div className="max-h-[68vh] space-y-5 overflow-y-auto px-5 py-4">
              <Section title={t("tasks:sections.general")}>
                <Field icon="family" label={t("fields.family")} required={editing} error={err("family")}>
                  {v ? <ReadValue>{text(v.family)}</ReadValue> : (
                    <Controller control={control} name="family" render={({ field }) => (
                      <SimpleSelect value={field.value} onChange={field.onChange} options={toOpts(master.families)} invalid={!!formState.errors.family} />
                    )} />
                  )}
                </Field>
                <Field icon="lines" label={t("fields.lines")} required={editing} error={err("lines")}>
                  {v ? <ReadValue>{text(v.lines)}</ReadValue> : (
                    <Controller control={control} name="lines" render={({ field }) => (
                      <SimpleSelect value={field.value} onChange={field.onChange} options={toOpts(master.lines)} invalid={!!formState.errors.lines} />
                    )} />
                  )}
                </Field>
                <Field icon="process" label={t("fields.process")} required={editing} error={err("process")}>
                  {v ? <ReadValue>{text(v.process)}</ReadValue> : (
                    <Controller control={control} name="process" render={({ field }) => (
                      <SimpleSelect value={field.value} onChange={field.onChange} options={toOpts(master.processes)} invalid={!!formState.errors.process} />
                    )} />
                  )}
                </Field>
                <Field icon="items" label={t("fields.items")} required={editing} error={err("items")}>
                  {v ? <ReadValue>{text(v.items)}</ReadValue> : (
                    <Controller control={control} name="items" render={({ field }) => (
                      <SimpleSelect value={field.value} onChange={field.onChange} options={toOpts(master.items.map((i) => i.name))} invalid={!!formState.errors.items} />
                    )} />
                  )}
                </Field>
                <Field icon="type" label={t("fields.type")} required={editing} error={err("type")} hint={editing && mappedType ? t("tasks:form.typeDerived") : undefined}>
                  {v ? <ReadValue>{text(v.type)}</ReadValue> : (
                    <Controller control={control} name="type" render={({ field }) => (
                      <SimpleSelect value={field.value ?? ""} onChange={field.onChange} options={toOpts(["Doc", "Run"])} disabled={!!mappedType} invalid={!!formState.errors.type} />
                    )} />
                  )}
                </Field>
                <Field icon="status" label={t("fields.status")} required={editing}
                  hint={v && isScheduleDerived(v) ? t("tasks:drawer.displayedAs", { status: t(`status.${displayStatus(v)}`) }) : undefined}>
                  {v ? (
                    <ReadValue><StatusBadge status={v.status} /></ReadValue>
                  ) : (
                    <Controller control={control} name="status" render={({ field }) => (
                      <SimpleSelect value={field.value} onChange={field.onChange} options={TASK_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) }))} />
                    )} />
                  )}
                </Field>
              </Section>

              <Section title={t("tasks:sections.schedule")}>
                <Field icon="mustStart" label={t("fields.mustStart")} error={err("mustStart")}>
                  {v ? <ReadValue>{date("mustStart")}</ReadValue> : (
                    <Input type="date" className="h-8" {...register("mustStart")} aria-invalid={!!formState.errors.mustStart || undefined} />
                  )}
                </Field>
                <Field icon="mustCompleted" label={t("fields.mustCompleted")} error={err("mustCompleted")}>
                  {v ? <ReadValue>{date("mustCompleted")}</ReadValue> : (
                    <Input type="date" className="h-8" {...register("mustCompleted")} aria-invalid={!!formState.errors.mustCompleted || undefined} />
                  )}
                </Field>
              </Section>

              <Section title={t("tasks:sections.document")}>
                <Field icon="documents" label={t("fields.documents")}>
                  {v ? <ReadValue>{v.documents && <span className="font-mono text-xs whitespace-pre">{v.documents}</span>}</ReadValue> : (
                    <Input className="h-8" placeholder="VAL-VN-…" {...register("documents")} />
                  )}
                </Field>
                <Field icon="documentOwner" label={t("fields.documentOwner")}>
                  {v ? <ReadValue>{text(v.documentOwner)}</ReadValue> : (
                    <Controller control={control} name="documentOwner" render={({ field }) => (
                      <SimpleSelect value={field.value} onChange={field.onChange} options={toOpts(master.owners)} allowEmpty />
                    )} />
                  )}
                </Field>
                <Field icon="documentSubmission" label={t("fields.documentSubmission")} error={err("documentSubmission")}>
                  {v ? <ReadValue empty={t("tasks:drawer.notSubmitted")}>{date("documentSubmission")}</ReadValue> : (
                    <Input type="date" className="h-8" {...register("documentSubmission")} />
                  )}
                </Field>
              </Section>

              {v ? (
                <>
                  <Section title={t("tasks:sections.approvals")} cols="" aside={
                    <span className={cn("text-xs font-medium normal-case", SUMMARY_META[approvalSummary(v)])}>{t(`approvalSummary.${approvalSummary(v)}`)}</span>
                  }>
                    <TaskApprovals task={v} />
                  </Section>
                  <Section title={t("tasks:sections.activity")} cols="" icon={<History className="size-3.5" />}>
                    <div><ActivityList history={v.history} /></div>
                  </Section>
                </>
              ) : (
                <>
                  <Section title={t("tasks:sections.approvals")} cols="sm:grid-cols-5">
                    {fields.map((f, i) => (
                      <Field key={f.id} icon="approver" label={f.name}>
                        <Controller control={control} name={`approvers.${i}.status`} render={({ field }) => (
                          <SimpleSelect value={field.value} onChange={field.onChange} options={APPROVAL_STATUSES.map((s) => ({ value: s, label: t(`approval.${s}`) }))} />
                        )} />
                      </Field>
                    ))}
                  </Section>
                  <p className="text-xs text-muted-foreground">{t("tasks:form.approvalNote")}</p>
                </>
              )}
            </div>

            <DialogFooter className="border-t px-5 py-3">
              {v ? (
                <>
                  {onDelete && (
                    <Button type="button" variant="ghost" size="sm" className="mr-auto text-destructive hover:text-destructive" onClick={onDelete}>
                      <Trash2 /> {t("actions.delete")}
                    </Button>
                  )}
                  <Button type="button" variant="outline" size="sm" onClick={onClose}>
                    {t("actions.close")}
                  </Button>
                  <Button type="button" size="sm" onClick={() => setEditing(true)}>
                    <Pencil /> {t("actions.edit")}
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={cancelEdit}>
                    {t("actions.cancel")}
                  </Button>
                  <Button type="submit" size="sm" disabled={formState.isSubmitting}>
                    {mode === "edit" || mode === "view" ? t("actions.saveChanges") : t("actions.create")}
                  </Button>
                </>
              )}
            </DialogFooter>
          </form>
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

function Section({ title, children, cols = "sm:grid-cols-3", icon, aside }: { title: string; children: ReactNode; cols?: string; icon?: ReactNode; aside?: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-2 flex w-full items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        {icon}
        {title}
        {aside && <span className="ml-auto">{aside}</span>}
      </legend>
      <div className={`grid grid-cols-1 gap-3 ${cols}`}>{children}</div>
    </fieldset>
  );
}

function Field({ icon, label, required, error, hint, children }: {
  icon: keyof typeof FIELD_ICONS; label: string; required?: boolean; error?: ReactNode; hint?: string; children: ReactNode;
}) {
  const Icon = FIELD_ICONS[icon];
  return (
    <div className="min-w-0 space-y-1">
      <Label className="gap-1.5 text-xs font-medium text-foreground/80">
        <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="truncate">{label}</span>
        {required && <span className="-ml-1 text-destructive">*</span>}
      </Label>
      {children}
      {error}
      {hint && !error && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ReadValue({ children, empty }: { children?: ReactNode; empty?: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-8 items-center rounded-md border border-transparent bg-muted/60 px-2.5 py-1 text-sm break-words">
      {children ?? <span className="text-muted-foreground/70">{empty ?? t("common.empty")}</span>}
    </div>
  );
}
