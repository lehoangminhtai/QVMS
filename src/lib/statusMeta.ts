import { CheckCircle2, Circle, Clock, MinusCircle, type LucideIcon } from "lucide-react";
import type { ApprovalStatus, ApprovalSummary, TaskStatus } from "@/types";

interface Meta {
  icon: LucideIcon;
  badge: string; // badge classes
  bar: string; // gantt bar classes
  color: string; // chart color
}

export const STATUS_META: Record<TaskStatus, Meta> = {
  NOT_STARTED: { icon: Circle, badge: "bg-slate-100 text-slate-700 border-slate-200", bar: "bg-slate-300 border-slate-400 text-slate-800", color: "#94a3b8" },
  PENDING_APPROVAL: { icon: Clock, badge: "bg-amber-50 text-amber-800 border-amber-200", bar: "bg-amber-400 border-amber-500 text-amber-950", color: "#f59e0b" },
  COMPLETED: { icon: CheckCircle2, badge: "bg-emerald-50 text-emerald-700 border-emerald-200", bar: "bg-emerald-500 border-emerald-600 text-white", color: "#10b981" },
};

export const APPROVAL_META: Record<ApprovalStatus, { icon: LucideIcon; cls: string }> = {
  PENDING: { icon: MinusCircle, cls: "bg-slate-100 text-slate-500 border-slate-300" },
  APPROVED: { icon: CheckCircle2, cls: "bg-emerald-100 text-emerald-800 border-emerald-300" },
};

export const SUMMARY_META: Record<ApprovalSummary, string> = {
  NONE: "text-slate-500",
  IN_REVIEW: "text-blue-700",
  APPROVED: "text-emerald-700",
};
