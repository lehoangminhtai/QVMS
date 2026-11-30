import { useEffect, useRef } from "react";
import type { ValidationTask } from "@/types";

/**
 * Mutation results broadcast to whatever is on screen, so views patch their own data instead of
 * re-querying: `upsert` = the server's copy of a changed task, `remove` = deleted ids,
 * `reload` = something broad changed (create, import, master-data cascade) → views re-query once;
 * `created` = the new task after a create (the Gantt scrolls to it).
 */
export type TaskEvent =
  | { type: "upsert"; task: ValidationTask }
  | { type: "remove"; ids: string[] }
  | { type: "reload"; created?: ValidationTask };

const listeners = new Set<(e: TaskEvent) => void>();

export function emitTaskEvent(e: TaskEvent) {
  listeners.forEach((l) => l(e));
}

export function useTaskEvents(handler: (e: TaskEvent) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const l = (e: TaskEvent) => ref.current(e);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
}
