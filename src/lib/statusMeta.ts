import { AlertTriangle, CheckCircle2, Circle, Clock, PlayCircle, XCircle, HelpCircle, MinusCircle, type LucideIcon } from "lucide-react";
import type { ApprovalStatus, ApprovalSummary, TaskStatus } from "@/types";

interface Meta {
  icon: LucideIcon;
  badge: string; // badge classes
  bar: string; // gantt bar classes
  color: string; // chart color
}

export const STATUS_META: Record<TaskStatus, Meta> = {
  NOT_STARTED: { icon: Circle, badge: "bg-slate-100 text-slate-700 border-slate-200", bar: "bg-slate-300 border-slate-400 text-slate-800", color: "#94a3b8" },
  IN_PROGRESS: { icon: PlayCircle, badge: "bg-blue-50 text-blue-700 border-blue-200", bar: "bg-blue-500 border-blue-600 text-white", color: "#3b82f6" },
  PENDING_APPROVAL: { icon: Clock, badge: "bg-amber-50 text-amber-800 border-amber-200", bar: "bg-amber-400 border-amber-500 text-amber-950", color: "#f59e0b" },
  COMPLETED: { icon: CheckCircle2, badge: "bg-emerald-50 text-emerald-700 border-emerald-200", bar: "bg-emerald-500 border-emerald-600 text-white", color: "#10b981" },
  OVERDUE: { icon: AlertTriangle, badge: "bg-red-50 text-red-700 border-red-200", bar: "bg-red-500 border-red-700 text-white", color: "#ef4444" },
  REJECTED: { icon: XCircle, badge: "bg-purple-50 text-purple-700 border-purple-200", bar: "bg-purple-500 border-purple-700 text-white", color: "#a855f7" },
};

export const APPROVAL_META: Record<ApprovalStatus, { icon: LucideIcon; cls: string }> = {
  PENDING: { icon: MinusCircle, cls: "bg-slate-100 text-slate-500 border-slate-300" },
  NEEDS_REVIEW: { icon: HelpCircle, cls: "bg-amber-100 text-amber-800 border-amber-300" },
  APPROVED: { icon: CheckCircle2, cls: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  REJECTED: { icon: XCircle, cls: "bg-red-100 text-red-700 border-red-300" },
};

export const SUMMARY_META: Record<ApprovalSummary, string> = {
  NONE: "text-slate-500",
  IN_REVIEW: "text-blue-700",
  NEEDS_REVIEW: "text-amber-700",
  APPROVED: "text-emerald-700",
  REJECTED: "text-red-700",
};
