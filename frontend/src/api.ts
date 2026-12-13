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
  id: string; currency: string; credit_limit: number; posted_balance: number; held: number; available: number;
}
export interface CurrencyStats {
  currency: string; accounts: number; credit_limit: number; posted_balance: number; held: number;
  available: number; captured_total: number; refunded_total: number;
}
export interface Stats { by_currency: CurrencyStats[]; payments_by_status: Record<string, number> }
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

export const api = {
  stats: (accountId?: string) =>
    request<Stats>("GET", `/stats${accountId ? `?account_id=${encodeURIComponent(accountId)}` : ""}`),
  accounts: () => request<Page<Account>>("GET", "/accounts?limit=100"),
  createAccount: (credit_limit: number, currency: string) =>
    request<Account>("POST", "/accounts", { credit_limit, currency }),
  payments: (q: { accountId?: string | null; status?: string; limit: number; offset: number }) => {
    const p = new URLSearchParams({ limit: String(q.limit), offset: String(q.offset) });
    if (q.accountId) p.set("account_id", q.accountId);
    if (q.status && q.status !== "all") p.set("status", q.status);
    return request<Page<Payment>>("GET", `/payments?${p}`);
  },
  payment: (id: string) => request<Payment>("GET", `/payments/${id}`),
  authorize: (b: AuthorizeBody, idem: string) => request<Payment>("POST", "/payments/authorize", b, idem),
  capture: (id: string, amount: number | undefined, idem: string) =>
    request<Payment>("POST", `/payments/${id}/capture`, amount === undefined ? {} : { amount }, idem),
  void: (id: string) => request<Payment>("POST", `/payments/${id}/void`, {}),
  refund: (id: string, amount: number | undefined, idem: string) =>
    request<Payment>("POST", `/payments/${id}/refunds`, amount === undefined ? {} : { amount }, idem),
};

/** Creates one account with payments in every interesting state. */
export async function seedDemo(): Promise<Account> {
  const acct = await api.createAccount(500_000, "USD");
  const auth = (amount: number, merchant: string, token = "tok_visa") =>
    api.authorize({ account_id: acct.id, amount, currency: "USD", merchant, card_token: token }, uuid());
  const p1 = await auth(12_999, "Northwind Coffee");
  await api.capture(p1.id, undefined, uuid());
  const p2 = await auth(45_000, "Globex Travel");
  await api.capture(p2.id, 40_000, uuid());
  await api.refund(p2.id, 15_000, uuid());
  const p3 = await auth(8_900, "Initech SaaS");
  await api.void(p3.id);
  await auth(25_000, "Umbrella Pharma");
  await auth(7_500, "Hooli Cloud");
  await auth(1_000, "Soylent Foods", "tok_declined");
  await auth(9_000_000, "Big Purchase Ltd");
  return acct;
}
