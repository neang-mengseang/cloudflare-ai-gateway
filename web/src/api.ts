export type Stats = {
  requests: number; errors: number; rate_limited: number; prompt_tokens: number;
  completion_tokens: number; avg_latency_ms: number; avg_ttft_ms: number | null; neurons: number;
};
type Result<T> = { data: T | null; error: string | null };
export type Billing = {
  free: { limit: number; used: number; unestimated: number; resets_at: number };
  account:
    | { configured: false }
    | {
        configured: true;
        credits: Result<number>;
        spend: Result<{ total: number; models: { model: string; provider: string; requests: number; cost: number }[] }>;
      };
};
export type RequestRow = {
  created_at: number; key_name: string | null; key_id: string; model: string; endpoint: string;
  status: number; streamed: number; prompt_tokens: number | null; completion_tokens: number | null;
  latency_ms: number; ttft_ms: number | null; neurons: number | null; error: string | null;
};
export type Usage = {
  totals: Stats & { p95_latency_ms: number };
  bucket_ms: number;
  since: number;
  series: (Stats & { time: number })[];
  models: (Stats & { model: string })[];
  keys: (Stats & { key_id: string })[];
  statuses: { status: number; requests: number }[];
  recent: RequestRow[];
  flows: { key_id: string; model: string; requests: number }[];
};
export type ApiKey = {
  id: string; name: string; key_preview: string; rpm: number; allowed_models: string[];
  created_at: number; revoked_at: number | null; last_used_at: number | null; owner: string | null;
};
export type Role = "admin" | "member";
export type User = { id: string; username: string; role: Role; is_owner: number };
export type ManagedUser = User & { created_at: number; disabled_at: number | null; active_keys: number };
export type Model = { id: string; task: "chat" | "embedding"; supported: boolean };
export type Catalog = { models: Model[]; live: boolean; aliases: Record<string, string>; fetched_at: number };
export type Range = "24h" | "7d" | "30d";

const STORAGE = "session";
export const getToken = () => sessionStorage.getItem(STORAGE);
export const setToken = (token: string) => sessionStorage.setItem(STORAGE, token);
export const clearToken = () => sessionStorage.removeItem(STORAGE);

export class Unauthorized extends Error {}

async function send(path: string, init: RequestInit = {}) {
  const response = await fetch(`/admin/api${path}`, {
    ...init,
    headers: { ...(getToken() && { authorization: `Bearer ${getToken()}` }), "content-type": "application/json" },
  });
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as { error?: { message: string } } | null;
  const message = body?.error?.message ?? `Request failed (${response.status})`;
  throw response.status === 401 ? new Unauthorized(message) : new Error(message);
}

const json = <T,>(path: string, init?: RequestInit) => send(path, init).then((r) => r.json() as Promise<T>);
const params = (range: Range, key: string) => new URLSearchParams({ range, ...(key && { key }) });

const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export const api = {
  billing: () => json<Billing>("/billing"),
  status: () => json<{ needs_setup: boolean }>("/auth/status"),
  signIn: (mode: "setup" | "login", username: string, password: string) =>
    json<{ token: string }>(`/auth/${mode}`, post({ username, password })),
  me: () => json<{ user: User }>("/me").then((d) => d.user),
  logout: () => send("/logout", { method: "POST" }),
  changePassword: (current_password: string, new_password: string) =>
    json<{ token: string }>("/password", post({ current_password, new_password })),
  users: () => json<{ users: ManagedUser[] }>("/users").then((d) => d.users),
  createUser: (input: { username: string; password: string; role: Role }) => send("/users", post(input)),
  updateUser: (id: string, input: { role?: Role; disabled?: boolean; password?: string }) =>
    send(`/users/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  keys: () => json<{ keys: ApiKey[] }>("/keys").then((d) => d.keys),
  models: () => json<Catalog>("/models"),
  usage: (range: Range, key = "") => json<Usage>(`/usage?${params(range, key)}`),
  createKey: (input: { name: string; rpm?: number; allowed_models: string[] }) =>
    json<{ id: string; key: string }>("/keys", { method: "POST", body: JSON.stringify(input) }),
  revokeKey: (id: string) => send(`/keys/${id}`, { method: "DELETE" }),
  exportCsv: async (range: Range, key: string) => {
    const blob = await (await send(`/export?${params(range, key)}`)).blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "usage.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  },
};
