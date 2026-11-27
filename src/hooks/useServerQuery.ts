import { useEffect, useState } from "react";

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
 */
export function useServerQuery<T>(key: string, run: () => Promise<T>): { data?: T; loading: boolean; error?: string } {
  const [state, setState] = useState<{ data?: T; loading: boolean; error?: string }>({ loading: true });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    run()
      .then((data) => live && setState({ data, loading: false }))
      .catch((e) => live && setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : String(e) })));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` captures every input of `run`
  }, [key]);
  return state;
}
