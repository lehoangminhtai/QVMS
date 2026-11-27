// Single place that touches localStorage. Swap for an API client later without touching the UI.
const PREFIX = "qvms:v1:";

export const storageService = {
  get<T>(key: string): T | undefined {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw ? (JSON.parse(raw) as T) : undefined;
    } catch {
      return undefined;
    }
  },
  set<T>(key: string, value: T) {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  },
  remove(key: string) {
    localStorage.removeItem(PREFIX + key);
  },
};
