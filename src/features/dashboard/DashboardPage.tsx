import { LoadingOverlay } from "@/components/common/LoadingOverlay";
import { useCallback, useState, type ReactNode } from "react";
import { RefreshButton } from "@/components/common/RefreshButton";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from "recharts";
import { CheckCircle2, Circle, Clock, Layers } from "lucide-react";
import { TASK_STATUSES, type TaskFilters, type TaskStatus, type ValidationTask } from "@/types";
import { useTaskEvents } from "@/services/data/taskEvents";
import { useTaskUI } from "@/features/validation-tasks/TaskUIProvider";
import { FilterBar } from "@/components/common/FilterBar";
import { PageHeader } from "@/components/common/PageHeader";
import { TaskStatusBadge } from "@/components/common/StatusBadge";
import { ApprovalIndicator } from "@/components/common/ApprovalIndicator";
import { STATUS_META } from "@/lib/statusMeta";
import { emptyFilters, filtersToQuery } from "@/lib/taskLogic";
import { fmtDate, fmtDateTime, todayIso } from "@/lib/dates";
import { taskService, type DashboardData } from "@/services/data/taskService";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/utils";

const EMPTY: DashboardData = {
  total: 0,
  kpi: { NOT_STARTED: 0, PENDING_APPROVAL: 0, COMPLETED: 0 },
  byStatus: [],
  byFamily: [],
  byProcess: [],
  stages: [],
  pendingApprovals: [],
  recent: [],
};

export function DashboardPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  // Re-query (one call) when a task changes anywhere — e.g. an approval signed in the drawer opened from here.
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);
  useTaskEvents(() => setTick((n) => n + 1));
  const ui = useTaskUI();
  const navigate = useNavigate();
  const [filters, setFilters] = useState<TaskFilters>(emptyFilters);
  const today = todayIso();

  // Every number, chart and list below is computed by the server (Task@dashboard) for the selected filters.
  const { data: res, refreshing, loading } = useServerQuery(JSON.stringify(filters), () => taskService.dashboard(filters), tick);
  const data: DashboardData = res ?? EMPTY;

  const drill = (extra: Partial<TaskFilters>) => navigate(`/tasks${filtersToQuery({ ...filters, ...extra })}`);
  // % over Doc tasks only (the KPI counts) — Run tasks have no status
  const docTotal = data.kpi.NOT_STARTED + data.kpi.PENDING_APPROVAL + data.kpi.COMPLETED;
  const completion = docTotal ? Math.round((data.kpi.COMPLETED / docTotal) * 100) : 0;

  return (
    <div className="relative space-y-4">
      {loading && <LoadingOverlay />}
      <PageHeader title={t("dashboard:title")} subtitle={t("dashboard:subtitle", { date: fmtDate(today, lang) })}>
        <RefreshButton onRefresh={refresh} loading={refreshing} seconds={5} />
      </PageHeader>
      <FilterBar value={filters} onChange={setFilters} fields={["family", "lines", "process", "status", "dateRange"]} search={false} />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi icon={Layers} label={t("dashboard:kpi.total")} value={data.total} hint={t("dashboard:kpi.completion", { pct: completion })} onClick={() => drill({})} />
        <Kpi icon={Circle} label={t("status.NOT_STARTED")} value={data.kpi.NOT_STARTED} tone="text-slate-500" onClick={() => drill({ status: ["NOT_STARTED"] })} />
        <Kpi icon={Clock} label={t("status.PENDING_APPROVAL")} value={data.kpi.PENDING_APPROVAL} tone="text-amber-600" onClick={() => drill({ status: ["PENDING_APPROVAL"] })} />
        <Kpi icon={CheckCircle2} label={t("status.COMPLETED")} value={data.kpi.COMPLETED} tone="text-emerald-600" onClick={() => drill({ status: ["COMPLETED"] })} />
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
        <TaskList title={t("dashboard:lists.pendingApprovals")} count={data.pendingApprovals.length} tasks={data.pendingApprovals} onOpen={ui.openTask}
          extra={(x) => <ApprovalIndicator task={x} />} />
        <TaskList title={t("dashboard:lists.recent")} count={data.recent.length} tasks={data.recent} onOpen={ui.openTask}
          extra={(x) => <span className="text-muted-foreground">{fmtDateTime(x.updatedAt, lang)}</span>} />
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

function TaskList({ title, count, tasks, onOpen, extra }: {
  title: string; count: number; tasks: ValidationTask[]; onOpen(task: ValidationTask): void; extra(t: ValidationTask): ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Panel title={`${title} · ${count}`}>
      {tasks.length ? (
        <ul className="-mx-2 max-h-72 divide-y overflow-y-auto">
          {tasks.map((x) => (
            <li key={x.id}>
              <button onClick={() => onOpen(x)} className="flex w-full items-center gap-3 rounded px-2 py-1.5 text-left text-[13px] hover:bg-accent">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-navy">{x.items}</p>
                  <p className="truncate text-xs text-muted-foreground whitespace-pre">{x.family} · {x.lines} · {x.process}{x.documentOwner ? ` · ${x.documentOwner}` : ""}</p>
                </div>
                <span className="text-xs">{extra(x)}</span>
                <TaskStatusBadge task={x} className="hidden md:inline-flex" />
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
