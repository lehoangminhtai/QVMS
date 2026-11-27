// Backend QVMS (Laravel, C&M routing): every call is `{base}?c=Controller&m=method`.
const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "./backend/";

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

async function request<T>(c: string, m: string, body?: unknown, query: Record<string, string> = {}): Promise<T> {
  const url = `${BASE}?${new URLSearchParams({ c, m, ...query })}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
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
  if (!res.ok || !json.success) {
    const first = json.errors ? Object.values(json.errors)[0]?.[0] : undefined;
    throw new ApiError(json.code ?? json.error ?? "error", first ?? json.message ?? json.error ?? `HTTP ${res.status}`, res.status);
  }
  return json.data as T;
}

export const api = {
  get: <T>(c: string, m: string, query?: Record<string, string>) => request<T>(c, m, undefined, query),
  post: <T>(c: string, m: string, body: unknown = {}) => request<T>(c, m, body),
};
