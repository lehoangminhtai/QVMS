import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from "recharts";
import { AlertTriangle, CheckCircle2, Clock, Layers, PlayCircle } from "lucide-react";
import { TASK_STATUSES, type TaskFilters, type TaskStatus, type ValidationTask } from "@/types";
import { useAppData } from "@/app/providers/AppDataProvider";
import { useTaskUI } from "@/features/validation-tasks/TaskUIProvider";
import { FilterBar } from "@/components/common/FilterBar";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ApprovalIndicator } from "@/components/common/ApprovalIndicator";
import { STATUS_META } from "@/lib/statusMeta";
import { applyFilters, approvalSummary, displayStatus, emptyFilters, filtersToQuery } from "@/lib/taskLogic";
import { daysBetween, fmtDate, fmtDateTime, shiftIso, todayIso } from "@/lib/dates";
import { cn } from "@/lib/utils";

const UPCOMING_DAYS = 14;

export function DashboardPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { tasks } = useAppData();
  const ui = useTaskUI();
  const navigate = useNavigate();
  const [filters, setFilters] = useState<TaskFilters>(emptyFilters);
  const today = todayIso();

  const data = useMemo(() => {
    const list = applyFilters(tasks, filters, today).map((task) => ({ task, status: displayStatus(task, today) }));
    const count = (s: TaskStatus) => list.filter((x) => x.status === s).length;
    const byStatus = TASK_STATUSES.map((s) => ({ status: s, value: count(s) })).filter((x) => x.value > 0);
    const groupBy = (key: "family" | "process") => {
      const groups = [...new Set(list.map((x) => x.task[key]))];
      return groups.map((g) => {
        const row: Record<string, string | number> = { name: g };
        for (const s of TASK_STATUSES) row[s] = list.filter((x) => x.task[key] === g && x.status === s).length;
        row.total = list.filter((x) => x.task[key] === g).length;
        return row;
      });
    };
    const stages = [...new Set(list.map((x) => x.task.items))].map((name) => {
      const xs = list.filter((x) => x.task.items === name);
      return { name, total: xs.length, done: xs.filter((x) => x.status === "COMPLETED").length };
    });
    const horizon = shiftIso(today, UPCOMING_DAYS);
    const sortBy = (k: "mustCompleted") => (a: ValidationTask, b: ValidationTask) => (a[k] ?? "").localeCompare(b[k] ?? "");
    return {
      list,
      total: list.length,
      kpi: {
        COMPLETED: count("COMPLETED"),
        IN_PROGRESS: count("IN_PROGRESS"),
        PENDING_APPROVAL: count("PENDING_APPROVAL"),
        OVERDUE: count("OVERDUE"),
      },
      byStatus,
      byFamily: groupBy("family"),
      byProcess: groupBy("process"),
      stages,
      upcoming: list
        .filter((x) => x.status !== "COMPLETED" && x.task.mustCompleted && x.task.mustCompleted >= today && x.task.mustCompleted <= horizon)
        .map((x) => x.task)
        .sort(sortBy("mustCompleted")),
      overdue: list.filter((x) => x.status === "OVERDUE").map((x) => x.task).sort(sortBy("mustCompleted")),
      pendingApprovals: list
        .filter((x) => x.status === "PENDING_APPROVAL" || ["NEEDS_REVIEW", "IN_REVIEW"].includes(approvalSummary(x.task)))
        .map((x) => x.task),
      recent: [...list].sort((a, b) => b.task.updatedAt.localeCompare(a.task.updatedAt)).slice(0, 8).map((x) => x.task),
    };
  }, [tasks, filters, today]);

  const drill = (extra: Partial<TaskFilters>) => navigate(`/tasks${filtersToQuery({ ...filters, ...extra })}`);
  const open = (list: ValidationTask[]) => (id: string) => ui.openTask(id, list.map((x) => x.id));
  const completion = data.total ? Math.round((data.kpi.COMPLETED / data.total) * 100) : 0;

  return (
    <div className="space-y-4">
      <PageHeader title={t("dashboard:title")} subtitle={t("dashboard:subtitle", { date: fmtDate(today, lang) })} />
      <FilterBar value={filters} onChange={setFilters} fields={["family", "lines", "process", "status", "dateRange"]} search={false} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi icon={Layers} label={t("dashboard:kpi.total")} value={data.total} hint={t("dashboard:kpi.completion", { pct: completion })} onClick={() => drill({})} />
        <Kpi icon={CheckCircle2} label={t("status.COMPLETED")} value={data.kpi.COMPLETED} tone="text-emerald-600" onClick={() => drill({ status: ["COMPLETED"] })} />
        <Kpi icon={PlayCircle} label={t("status.IN_PROGRESS")} value={data.kpi.IN_PROGRESS} tone="text-blue-600" onClick={() => drill({ status: ["IN_PROGRESS"] })} />
        <Kpi icon={Clock} label={t("status.PENDING_APPROVAL")} value={data.kpi.PENDING_APPROVAL} tone="text-amber-600" onClick={() => drill({ status: ["PENDING_APPROVAL"] })} />
        <Kpi icon={AlertTriangle} label={t("status.OVERDUE")} value={data.kpi.OVERDUE} tone="text-red-600" onClick={() => drill({ status: ["OVERDUE"] })} />
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-4">
        <Panel title={t("dashboard:charts.status")}>
          {data.byStatus.length ? (
            <div className="flex items-center gap-4">
              <div className="h-44 w-44 shrink-0">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={data.byStatus} dataKey="value" nameKey="status" innerRadius={48} outerRadius={78} paddingAngle={1} stroke="#fff"
                      onClick={(d: unknown) => { const st = (d as { status?: TaskStatus }).status; if (st) drill({ status: [st] }); }} className="cursor-pointer">
                      {data.byStatus.map((s) => <Cell key={s.status} fill={STATUS_META[s.status].color} />)}
                    </Pie>
                    <Tooltip formatter={(v, _n, p) => [v, t(`status.${(p.payload as { status: string }).status}`)]} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
                {data.byStatus.map((s) => (
                  <li key={s.status}>
                    <button className="flex w-full items-center gap-2 rounded px-1 py-0.5 hover:bg-accent" onClick={() => drill({ status: [s.status] })}>
                      <span className="size-2.5 rounded-sm" style={{ background: STATUS_META[s.status].color }} />
                      <span className="flex-1 truncate text-left">{t(`status.${s.status}`)}</span>
                      <span className="font-medium tabular-nums">{s.value}</span>
                      <span className="w-9 text-right text-muted-foreground tabular-nums">{Math.round((s.value / data.total) * 100)}%</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : <NoData />}
        </Panel>

        <Panel title={t("dashboard:charts.family")} hint={t("dashboard:charts.clickHint")}>
          <StackedBars rows={data.byFamily} onClick={(name) => drill({ family: [name] })} />
        </Panel>

        <Panel title={t("dashboard:charts.process")} hint={t("dashboard:charts.clickHint")}>
          <StackedBars rows={data.byProcess} onClick={(name) => drill({ process: [name] })} />
        </Panel>

        <Panel title={t("dashboard:charts.progress")}>
          {data.stages.length ? (
            <ul className="space-y-2">
              {data.stages.map((s) => (
                <li key={s.name}>
                  <button className="w-full text-left" onClick={() => drill({ items: [s.name] })}>
                    <div className="mb-0.5 flex justify-between text-xs">
                      <span className="font-medium">{s.name}</span>
                      <span className="text-muted-foreground tabular-nums">{s.done}/{s.total}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(s.done / s.total) * 100}%` }} />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          ) : <NoData />}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <TaskList title={t("dashboard:lists.overdue")} count={data.overdue.length} tasks={data.overdue} onOpen={open(data.overdue)}
          extra={(x) => <span className="font-medium text-red-700 tabular-nums">{t("dashboard:lists.daysOverdue", { count: daysBetween(x.mustCompleted!, today) })}</span>} />
        <TaskList title={t("dashboard:lists.upcoming", { days: UPCOMING_DAYS })} count={data.upcoming.length} tasks={data.upcoming} onOpen={open(data.upcoming)}
          extra={(x) => <span className="text-muted-foreground tabular-nums">{t("dashboard:lists.dueIn", { count: daysBetween(today, x.mustCompleted!) })}</span>} />
        <TaskList title={t("dashboard:lists.pendingApprovals")} count={data.pendingApprovals.length} tasks={data.pendingApprovals} onOpen={open(data.pendingApprovals)}
          extra={(x) => <ApprovalIndicator task={x} />} hideDue />
        <TaskList title={t("dashboard:lists.recent")} count={data.recent.length} tasks={data.recent} onOpen={open(data.recent)}
          extra={(x) => <span className="text-muted-foreground">{fmtDateTime(x.updatedAt, lang)}</span>} hideDue />
      </div>
    </div>
  );
}

function Kpi({ icon: Icon, label, value, hint, tone, onClick }: { icon: typeof Layers; label: string; value: number; hint?: string; tone?: string; onClick(): void }) {
  return (
    <button onClick={onClick} className="group rounded-lg border bg-card px-4 py-3 text-left transition-colors hover:border-primary/40 hover:bg-accent/40">
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon className={cn("size-4", tone)} />
        {label}
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums text-navy">{value}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
    </button>
  );
}

function Panel({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-navy">{title}</h2>
        {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function StackedBars({ rows, onClick }: { rows: Record<string, string | number>[]; onClick(name: string): void }) {
  const { t } = useTranslation();
  if (!rows.length) return <NoData />;
  return (
    <div className="h-44">
      <ResponsiveContainer>
        <BarChart data={rows} layout="vertical" margin={{ left: 0, right: 8, top: 0, bottom: 0 }} barSize={18}>
          <CartesianGrid horizontal={false} stroke="#eef0f3" />
          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#5b6270" }} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="name" width={72} tick={{ fontSize: 12, fill: "#1a1c1f" }} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: "#f1f3f6" }} formatter={(v, k) => [v, t(`status.${String(k)}`)]} />
          {TASK_STATUSES.map((s) => (
            <Bar key={s} dataKey={s} stackId="a" fill={STATUS_META[s].color} className="cursor-pointer"
              onClick={(d: unknown) => { const n = (d as { name?: string }).name; if (n) onClick(n); }} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function TaskList({ title, count, tasks, onOpen, extra, hideDue }: {
  title: string; count: number; tasks: ValidationTask[]; onOpen(id: string): void; extra(t: ValidationTask): ReactNode; hideDue?: boolean;
}) {
  const { t, i18n } = useTranslation();
  return (
    <Panel title={`${title} · ${count}`}>
      {tasks.length ? (
        <ul className="-mx-2 max-h-72 divide-y overflow-y-auto">
          {tasks.map((x) => (
            <li key={x.id}>
              <button onClick={() => onOpen(x.id)} className="flex w-full items-center gap-3 rounded px-2 py-1.5 text-left text-[13px] hover:bg-accent">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-navy">{x.items}</p>
                  <p className="truncate text-xs text-muted-foreground whitespace-pre">{x.family} · {x.lines} · {x.process}{x.documentOwner ? ` · ${x.documentOwner}` : ""}</p>
                </div>
                {!hideDue && <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">{fmtDate(x.mustCompleted, i18n.language)}</span>}
                <span className="text-xs">{extra(x)}</span>
                <StatusBadge status={displayStatus(x)} className="hidden md:inline-flex" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-xs text-muted-foreground">{t("empty.nothingHere")}</p>
      )}
    </Panel>
  );
}

function NoData() {
  const { t } = useTranslation();
  return <p className="py-10 text-center text-xs text-muted-foreground">{t("empty.noData")}</p>;
}
