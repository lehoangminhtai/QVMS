import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, FileSpreadsheet, History, Pencil, Send, Trash2, X } from "lucide-react";
import type { ValidationTask } from "@/types";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { TaskStatusBadge } from "@/components/common/StatusBadge";
import { SUMMARY_META } from "@/lib/statusMeta";
import { approvalSummary } from "@/lib/taskLogic";
import { daysBetween, fmtDate, isIsoDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { TaskApprovals } from "@/features/approvals/TaskApprovals";
import { useAuth } from "@/app/providers/AuthProvider";
import { useAppData } from "@/app/providers/AppDataProvider";
import { ActivityList } from "./ActivityList";
import { WORKFLOW } from "@/lib/workflow";

interface Props {
  task?: ValidationTask;
  open: boolean;
  onClose(): void;
  onEdit(): void;
  onDelete(): void;
  onPrev?: () => void;
  onNext?: () => void;
  position?: string;
}

export function TaskDetailDrawer({ task, open, onClose, onEdit, onDelete, onPrev, onNext, position }: Props) {
  const { t, i18n } = useTranslation();
  const { can } = useAuth();
  const { submitTask } = useAppData();
  const lang = i18n.language;

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" showCloseButton={false} className="w-full gap-0 p-0 sm:max-w-[600px]">
        {task ? (
          <>
            <div className="border-b px-5 pt-4 pb-3">
              <div className="flex items-center gap-1">
                <p className="truncate text-xs text-muted-foreground whitespace-pre">
                  {task.family} › {task.lines} › {task.process}
                </p>
                <div className="ml-auto flex items-center">
                  {position && <span className="mr-1 text-xs text-muted-foreground tabular-nums">{position}</span>}
                  <Button variant="ghost" size="icon-sm" onClick={onPrev} disabled={!onPrev} aria-label={t("actions.previous")}>
                    <ChevronLeft />
                  </Button>
                  <Button variant="ghost" size="icon-sm" onClick={onNext} disabled={!onNext} aria-label={t("actions.next")}>
                    <ChevronRight />
                  </Button>
                  <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t("actions.close")}>
                    <X />
                  </Button>
                </div>
              </div>
              <SheetTitle className="mt-1 text-lg font-semibold text-navy">{task.items}</SheetTitle>
              <SheetDescription className="sr-only">{t("tasks:drawer.description")}</SheetDescription>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <TaskStatusBadge task={task} />
                <span className="rounded-[4px] border bg-muted px-1.5 py-0.5 text-xs font-medium">{task.type}</span>
                <span className={cn("text-xs font-medium", SUMMARY_META[approvalSummary(task)])}>
                  {t(`approvalSummary.${approvalSummary(task)}`)}
                </span>
                <div className="ml-auto flex gap-1.5">
                  {can.editTask(task) && (
                    <>
                      <Button size="sm" variant="outline" onClick={onEdit}>
                        <Pencil /> {t("actions.edit")}
                      </Button>
                      {WORKFLOW && task.type === "Doc" && task.status === "NOT_STARTED" && (
                        // Doc needs its Documents filled before it can go to the approvers (server checks too); Run is never submitted
                        <Button
                          size="sm"
                          onClick={() => submitTask(task.id)}
                          disabled={!task.documents?.trim()}
                          title={!task.documents?.trim() ? t("tasks:drawer.submitNeedsDocuments") : undefined}
                        >
                          <Send /> {t("actions.submit")}
                        </Button>
                      )}
                    </>
                  )}
                  {can.deleteTask(task) && (
                    <Button size="sm" variant="outline" onClick={onDelete} aria-label={t("actions.delete")} title={t("actions.delete")} className="text-destructive hover:text-destructive">
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              <Block title={t("tasks:sections.general")}>
                <Row label={t("fields.family")}>{task.family}</Row>
                <Row label={t("fields.lines")}><span className="whitespace-pre">{task.lines}</span></Row>
                <Row label={t("fields.process")}>{task.process}</Row>
                <Row label={t("fields.items")}>{task.items}</Row>
                <Row label={t("fields.type")}>{task.type}</Row>
                <Row label={t("fields.status")}>
                  <TaskStatusBadge task={task} className="w-fit" />
                </Row>
              </Block>

              <Block title={t("tasks:sections.schedule")}>
                <DateRow label={t("fields.mustStart")} task={task} field="mustStart" lang={lang} />
                <DateRow label={t("fields.mustCompleted")} task={task} field="mustCompleted" lang={lang} />
                <Row label={t("tasks:drawer.duration")}>
                  {isIsoDate(task.mustStart) && isIsoDate(task.mustCompleted)
                    ? t("tasks:drawer.days", { count: daysBetween(task.mustStart, task.mustCompleted) + 1 })
                    : <Empty />}
                </Row>
                <DateRow label={t("fields.documentSubmission")} task={task} field="documentSubmission" lang={lang} />
              </Block>

              <Block title={t("tasks:sections.document")}>
                <Row label={t("fields.documents")}>{task.documents ? <span className="font-mono text-xs whitespace-pre">{task.documents}</span> : <Empty />}</Row>
                <Row label={t("fields.documentOwner")}>{task.documentOwner || <Empty />}</Row>
                <Row label={t("fields.documentSubmission")}>{fmtDate(task.documentSubmission, lang) || <Empty label={t("tasks:drawer.notSubmitted")} />}</Row>
              </Block>

              <Block title={t("tasks:sections.approvals")}>
                {task.type === "Run" ? (
                  <p className="text-xs text-muted-foreground">{t("tasks:table.approvalNotRequired")}</p>
                ) : (
                  <TaskApprovals task={task} />
                )}
              </Block>

              <Block title={t("tasks:sections.activity")} icon={<History className="size-3.5" />}>
                <ActivityList history={task.history} />
              </Block>

              {task.source && (
                <Block title={t("tasks:sections.source")} icon={<FileSpreadsheet className="size-3.5" />}>
                  <p className="mb-2 text-[11px] text-muted-foreground">{t("tasks:drawer.sourceNote")}</p>
                  <Row label={t("tasks:drawer.sourceLocation")}>
                    <span className="font-mono text-xs">{task.source.sheet}!{task.source.row}</span>
                  </Row>
                  <Row label={t("tasks:drawer.sourceStatus")}>
                    <span className="font-mono text-xs">{task.source.status.trim() ? task.source.status : JSON.stringify(task.source.status)}</span>
                  </Row>
                  <Row label={t("tasks:drawer.sourceApprovers")}>
                    <span className="font-mono text-xs">
                      {Object.keys(task.source.approvers).length
                        ? Object.entries(task.source.approvers).map(([k, v]) => `${k}=${v}`).join("  ")
                        : t("tasks:drawer.blank")}
                    </span>
                  </Row>
                  {Object.entries(task.source.cells).map(([k, c]) => (
                    <Row key={k} label={t(`fields.${k}`)}>
                      <span className="font-mono text-xs">
                        {c.formula}
                        {c.text && `"${c.text}"`}
                        {c.unresolved && ` (${t("tasks:drawer.unresolved")})`}
                      </span>
                    </Row>
                  ))}
                </Block>
              )}
            </div>
          </>
        ) : (
          <div className="p-6 text-sm text-muted-foreground">
            <SheetTitle className="sr-only">{t("tasks:drawer.description")}</SheetTitle>
            {t("empty.taskNotFound")}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function DateRow({ label, task, field, lang }: { label: string; task: ValidationTask; field: "mustStart" | "mustCompleted" | "documentSubmission"; lang: string }) {
  const { t } = useTranslation();
  const src = task.source?.cells[field];
  return (
    <Row label={label}>
      <span className="flex flex-wrap items-center gap-1.5">
        {fmtDate(task[field], lang) || (src?.text ? <span className="italic">“{src.text}”</span> : <Empty />)}
        {src?.formula && <span className="rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground" title={t("tasks:drawer.formula")}>{src.formula}</span>}
        {src?.text && <span className="text-[11px] text-amber-700">{t("tasks:drawer.sourceText")}</span>}
      </span>
    </Row>
  );
}

function Block({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        {icon}
        {title}
      </h3>
      <div>{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[150px_1fr] gap-3 border-b border-dashed py-1.5 text-sm last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}

function Empty({ label }: { label?: string }) {
  const { t } = useTranslation();
  return <span className="text-muted-foreground/70">{label ?? t("common.empty")}</span>;
}
