import { useSyncExternalStore } from "react";
import { storageService } from "@/services/data/storageService";

/**
 * First day of the week for this user (0 = Sunday … 6 = Saturday): VN plants start on Monday, some sites
 * (China, …) on Saturday. Default = the computer's locale (vi-VN → Monday, en-US → Sunday…); the language
 * menu overrides it, remembered in this browser. The Gantt's week columns, week numbers and timeline start follow it.
 */
export type WeekStart = 0 | 1 | 6;
export const WEEK_STARTS: WeekStart[] = [6, 0, 1]; // Saturday, Sunday, Monday
const KEY = "weekStart";

/** The browser locale's first weekday (Intl weekInfo: 1 = Mon … 7 = Sun); Monday where the API is missing (Firefox). */
function localeWeekStart(): WeekStart {
  try {
    const loc = new Intl.Locale(navigator.language) as Intl.Locale & {
      getWeekInfo?(): { firstDay: number };
      weekInfo?: { firstDay: number }; // older Chrome / Safari
    };
    const first = (loc.getWeekInfo?.() ?? loc.weekInfo)?.firstDay;
    return first === 7 ? 0 : first === 6 ? 6 : 1;
  } catch {
    return 1;
  }
}

const listeners = new Set<() => void>();
let current: WeekStart = ((): WeekStart => {
  const v = storageService.get<number>(KEY);
  return v === 0 || v === 1 || v === 6 ? v : localeWeekStart();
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
