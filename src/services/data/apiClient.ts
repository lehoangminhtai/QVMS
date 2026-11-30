// Backend QVMS (Laravel, C&M routing): every call is `{base}?c=Controller&m=method`.
const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "./backend/";

import { storageService } from "./storageService";
import { todayIso } from "@/lib/dates";

/** Session key in storage (written by AuthProvider). Read on EVERY call — survives reloads, dev hot-reload and other tabs. */
export const AUTH_STORAGE_KEY = "auth";
const currentToken = () => storageService.get<{ token?: string }>(AUTH_STORAGE_KEY)?.token ?? null;

/** Fired (detail = reason code) when the server rejects the session: token_expired, session_revoked, account_disabled… */
export const UNAUTHORIZED_EVENT = "qvms:unauthorized";
/** Fired (detail = {token, expiresAt}) when the server sends a refreshed token (sliding session). */
export const TOKEN_REFRESH_EVENT = "qvms:token-refresh";

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

interface Envelope<T> {
  success: boolean;
  data?: T;
  code?: string;
  error?: string;
  message?: string;
  errors?: Record<string, string[]>;
}

export type Query = Record<string, string | string[] | undefined>;

async function request<T>(c: string, m: string, body?: unknown, query: Query = {}): Promise<T> {
  const token = currentToken();
  const params = new URLSearchParams({ c, m });
  for (const [k, v] of Object.entries(query)) {
    if (Array.isArray(v)) v.forEach((x) => params.append(`${k}[]`, x));
    else if (v) params.set(k, v);
  }
  const url = `${BASE}?${params}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        // the user's own calendar day (their timezone): submission dates / "today" follow it, not the server's
        "X-Client-Date": todayIso(),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("network", `Cannot reach the QVMS API (${BASE})`, 0);
  }
  let json: Envelope<T>;
  try {
    json = (await res.json()) as Envelope<T>;
  } catch {
    throw new ApiError("bad_response", `Unexpected response from ${c}@${m} (HTTP ${res.status})`, res.status);
  }
  const fresh = res.headers.get("X-QVMS-Token");
  if (fresh) {
    window.dispatchEvent(new CustomEvent(TOKEN_REFRESH_EVENT, { detail: { token: fresh, expiresAt: res.headers.get("X-QVMS-Token-Expires") } }));
  }
  // Only a 401 ends the session; 503 auth_unavailable (DB hiccup) is a normal, retryable error.
  if (res.status === 401 && token) window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: json.code ?? "session_revoked" }));
  if (!res.ok || !json.success) {
    const first = json.errors ? Object.values(json.errors)[0]?.[0] : undefined;
    throw new ApiError(json.code ?? json.error ?? "error", first ?? json.message ?? json.error ?? `HTTP ${res.status}`, res.status);
  }
  return json.data as T;
}

/**
 * Identical GETs already in flight share one request (StrictMode double effects, two widgets asking the
 * same thing at once) — one network call per distinct query.
 */
const inflight = new Map<string, Promise<unknown>>();
function dedupedGet<T>(c: string, m: string, query: Query = {}): Promise<T> {
  const key = JSON.stringify([c, m, query]);
  const hit = inflight.get(key);
  if (hit) return hit as Promise<T>;
  const p = request<T>(c, m, undefined, query).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export const api = {
  get: <T>(c: string, m: string, query?: Query) => dedupedGet<T>(c, m, query),
  post: <T>(c: string, m: string, body: unknown = {}) => request<T>(c, m, body),
};
