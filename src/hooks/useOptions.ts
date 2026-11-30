import { useEffect, useState } from "react";
import type { OptionField, SelectOption } from "@/types";
import { taskService } from "@/services/data/taskService";
import { useDebounced } from "./useServerQuery";

/**
 * Choices of one dropdown, fetched from the server when it opens (`enabled`) and searched on the server as you type.
 * One call per open / per search — the FE never holds or filters the full master data.
 */
export function useOptions(field: OptionField, enabled: boolean, debounceMs = 250) {
  const [q, setQ] = useState("");
  const search = useDebounced(q, debounceMs);
  const [state, setState] = useState<{ options: SelectOption[]; loading: boolean }>({ options: [], loading: false });

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    taskService
      .options(field, search)
      .then((options) => live && setState({ options, loading: false }))
      .catch(() => live && setState((s) => ({ ...s, loading: false })));
    return () => {
      live = false;
    };
  }, [field, search, enabled]);

  return { ...state, q, setQ };
}
