import { useEffect, useRef, useState } from "react";
import { notifyError } from "@/app/providers/AppDataProvider";

/** Debounce a value (search boxes: one request after typing stops). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/**
 * Run a server query whenever `key` changes (JSON of the params) — searching / filtering happens on the API.
 * Stale responses are ignored; previous data stays visible while the next request is in flight.
 * `soft` re-runs the query WITHOUT changing the view (refresh button / polling): `loading` stays false (no overlay),
 * only `refreshing` is true until the new data replaces the old.
 */
export function useServerQuery<T>(
  key: string,
  run: () => Promise<T>,
  soft?: unknown,
): { data?: T; loading: boolean; refreshing: boolean; error?: string } {
  const [state, setState] = useState<{ data?: T; loading: boolean; refreshing: boolean; error?: string }>({ loading: true, refreshing: true });
  const lastKey = useRef<string | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const hard = lastKey.current !== key; // new params (or first load) → overlay; same params → silent refresh
    lastKey.current = key;
    setState((s) => ({ ...s, loading: s.loading || hard, refreshing: true }));
    run()
      .then((data) => live && setState({ data, loading: false, refreshing: false }))
      .catch((e) => {
        if (!live) return;
        notifyError(e, undefined, "server-query"); // never fail silently (the previous data stays on screen)
        setState((s) => ({ ...s, loading: false, refreshing: false, error: e instanceof Error ? e.message : String(e) }));
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` captures every input of `run`
  }, [key, soft]);
  return state;
}
