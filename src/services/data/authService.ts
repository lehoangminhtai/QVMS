import type { AuthSession, User, UserInput } from "@/types";
import { api } from "./apiClient";

/** Sign-in (`?c=Auth`) and account management (`?c=User`, ADMIN only). */
export const authService = {
  login: (email: string, password: string) => api.post<AuthSession>("Auth", "login", { email, password }),
  me: () => api.get<User>("Auth", "me"),
  /** Returns a fresh session; other sessions of this user are signed out. */
  changePassword: (currentPassword: string, newPassword: string) =>
    api.post<AuthSession>("Auth", "changePassword", { currentPassword, newPassword }),
};

export const userService = {
  /** `q` searches name / email on the server. */
  list: (q = "") => api.get<User[]>("User", "index", { q }),
  create: (input: UserInput) => api.post<User>("User", "store", input),
  /** Changing your OWN password returns `session` (a fresh token for this tab; other sessions are signed out). */
  update: (id: string, input: UserInput) => api.post<User & { session?: AuthSession }>("User", "update", { id, ...input }),
  /** `cascade` also removes this person from the tasks they approve. */
  remove: (id: string, cascade = false) => api.post<{ affected: number }>("User", "destroy", { id, cascade }),
};

/** App start: the signed-in user (latest roles). Dropdown choices are fetched by each dropdown when it opens. */
export const appService = {
  bootstrap: () => api.get<{ user: User | null }>("App", "bootstrap"),
};
