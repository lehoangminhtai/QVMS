import { useSyncExternalStore } from "react";
import { storageService } from "@/services/data/storageService";

/**
 * First day of the week for this user (0 = Sunday … 6 = Saturday): VN plants start on Monday, some sites
 * (China, …) on Saturday. Chosen in the language menu, remembered in this browser; the Gantt's week columns,
 * week numbers and timeline start follow it.
 */
export type WeekStart = 0 | 1 | 6;
export const WEEK_STARTS: WeekStart[] = [6, 0, 1]; // Saturday, Sunday, Monday
const KEY = "weekStart";

const listeners = new Set<() => void>();
let current: WeekStart = ((): WeekStart => {
  const v = storageService.get<number>(KEY);
  return v === 0 || v === 6 ? v : 1;
})();

export function setWeekStart(v: WeekStart) {
  current = v;
  storageService.set(KEY, v);
  listeners.forEach((l) => l());
}

export function useWeekStart(): WeekStart {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
