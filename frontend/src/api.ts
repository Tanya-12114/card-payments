export type Status =
  | "authorized" | "declined" | "captured" | "partially_refunded" | "refunded" | "voided" | "expired";

export const STATUSES: Status[] = [
  "authorized", "captured", "partially_refunded", "refunded", "voided", "expired", "declined",
];

export interface PaymentEvent { type: string; amount: number | null; at: string }
export interface Refund { id: string; amount: number; created_at: string }
export interface Payment {
  id: string; account_id: string; merchant: string; currency: string; status: Status;
  authorized_amount: number; captured_amount: number; refunded_amount: number;
  decline_reason: string | null; created_at: string; expires_at: string | null;
  refunds: Refund[]; events: PaymentEvent[];
}
export interface Account {
  id: string; name: string | null; frozen: boolean; currency: string; credit_limit: number; posted_balance: number; held: number; available: number;
}
export interface CurrencyStats {
  currency: string; accounts: number; credit_limit: number; posted_balance: number; held: number;
  available: number; captured_total: number; refunded_total: number;
}
export interface Stats { by_currency: CurrencyStats[]; payments_by_status: Record<string, number> }
export interface FeedEvent {
  id: number; type: string; amount: number | null; at: string;
  payment_id: string; merchant: string; account_id: string; currency: string;
}
export interface Page<T> { items: T[]; total: number }
export interface AuthorizeBody {
  account_id: string; amount: number; currency: string; merchant: string; card_token: string;
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const KEY = "cp_api_key";
export const getApiKey = (): string => {
  try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; }
};
export const setApiKey = (k: string): void => {
  try { k ? localStorage.setItem(KEY, k) : localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
};

/** UUID that also works on plain-http origins, where crypto.randomUUID is unavailable. */
export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function messageFrom(data: any, fallback: string): string {
  if (data?.error?.message) return data.error.message;
  const d = data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((e) => `${(e.loc ?? []).slice(1).join(".")}: ${e.msg}`).join("; ");
  return fallback;
}

async function request<T>(method: string, path: string, body?: unknown, idem?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const key = getApiKey();
  if (key) headers["X-API-Key"] = key;
  if (idem) headers["Idempotency-Key"] = idem;
  let res: Response;
  try {
    res = await fetch(`/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "network", "Cannot reach the API");
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON error page, e.g. a proxy 502 */ }
  if (!res.ok) {
    throw new ApiError(res.status, data?.error?.code ?? (res.status === 401 ? "unauthorized" : "http_error"),
      messageFrom(data, `${res.status} ${res.statusText}`));
  }
  return data as T;
}

function filterParams(q: { accountId?: string | null; status?: string; q?: string }, base: Record<string, string> = {}): URLSearchParams {
  const p = new URLSearchParams(base);
  if (q.accountId) p.set("account_id", q.accountId);
  if (q.status && q.status !== "all") p.set("status", q.status);
  if (q.q?.trim()) p.set("q", q.q.trim());
  return p;
}

export const api = {
  stats: (accountId?: string) =>
    request<Stats>("GET", `/stats${accountId ? `?account_id=${encodeURIComponent(accountId)}` : ""}`),
  accounts: () => request<Page<Account>>("GET", "/accounts?limit=100"),
  createAccount: (credit_limit: number, currency: string, name?: string) =>
    request<Account>("POST", "/accounts", { credit_limit, currency, ...(name?.trim() ? { name: name.trim() } : {}) }),
  renameAccount: (id: string, name: string) => request<Account>("PATCH", `/accounts/${id}`, { name }),
  setFrozen: (id: string, frozen: boolean) => request<Account>("POST", `/accounts/${id}/${frozen ? "freeze" : "unfreeze"}`, {}),
  payments: (q: { accountId?: string | null; status?: string; q?: string; limit: number; offset: number }) =>
    request<Page<Payment>>("GET", `/payments?${filterParams(q, { limit: String(q.limit), offset: String(q.offset) })}`),
  events: (accountId?: string | null, limit = 14) =>
    request<{ items: FeedEvent[] }>("GET", `/events?limit=${limit}${accountId ? `&account_id=${encodeURIComponent(accountId)}` : ""}`),
  simulation: () => request<{ enabled: boolean }>("GET", "/simulation"),
  skipTime: (seconds: number) => request<{ skipped_seconds: number; expired: number }>("POST", "/simulation/skip", { seconds }),
  exportCsv: async (q: { accountId?: string | null; status?: string; q?: string }): Promise<Blob> => {
    const headers: Record<string, string> = {};
    const key = getApiKey();
    if (key) headers["X-API-Key"] = key;
    let res: Response;
    try { res = await fetch(`/v1/payments/export?${filterParams(q)}`, { headers }); }
    catch { throw new ApiError(0, "network", "Cannot reach the API"); }
    if (!res.ok) throw new ApiError(res.status, "http_error", `Export failed (${res.status})`);
    return res.blob();
  },
  payment: (id: string) => request<Payment>("GET", `/payments/${id}`),
  authorize: (b: AuthorizeBody, idem: string) => request<Payment>("POST", "/payments/authorize", b, idem),
  capture: (id: string, amount: number | undefined, idem: string) =>
    request<Payment>("POST", `/payments/${id}/capture`, amount === undefined ? {} : { amount }, idem),
  void: (id: string) => request<Payment>("POST", `/payments/${id}/void`, {}),
  refund: (id: string, amount: number | undefined, idem: string) =>
    request<Payment>("POST", `/payments/${id}/refunds`, amount === undefined ? {} : { amount }, idem),
};
