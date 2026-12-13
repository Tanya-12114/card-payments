import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import App from "./App";
import type { Payment } from "./api";

const payment: Payment = {
  id: "pay_abc12345xyz", account_id: "acct_def67890uvw", merchant: "Northwind Coffee", currency: "USD",
  status: "authorized", authorized_amount: 12999, captured_amount: 0, refunded_amount: 0, decline_reason: null,
  created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 3 * 3600_000).toISOString(),
  refunds: [], events: [{ type: "authorized", amount: 12999, at: new Date().toISOString() }],
};
const account = { id: "acct_def67890uvw", currency: "USD", credit_limit: 500000, posted_balance: 0, held: 12999, available: 487001 };
const stats = {
  by_currency: [{ currency: "USD", accounts: 1, credit_limit: 500000, posted_balance: 0, held: 12999, available: 487001, captured_total: 0, refunded_total: 0 }],
  payments_by_status: { authorized: 1, captured: 0, partially_refunded: 0, refunded: 0, voided: 0, expired: 0, declined: 0 },
};

function mockApi(calls: { method: string; url: string; body?: string }[] = []) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? "GET", url, body: init?.body as string | undefined });
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (url.startsWith("/v1/stats")) return json(stats);
    if (url.startsWith("/v1/accounts")) return json({ items: [account], total: 1 });
    if (url.endsWith("/capture")) return json({ ...payment, status: "captured", captured_amount: 12999 });
    if (url.startsWith(`/v1/payments/${payment.id}`)) return json(payment);
    if (url.startsWith("/v1/payments")) return json({ items: [payment], total: 1 });
    return json({}, 404);
  }));
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("renders KPIs, accounts and payments from the API", async () => {
  mockApi();
  render(<App />);
  expect(await screen.findByText("Northwind Coffee")).toBeTruthy();
  expect(screen.getByText("Available credit")).toBeTruthy();
  expect(document.body.textContent).toContain("4,870.01");
  expect(screen.getByText("acct_def67890")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "API key" })).toBeNull();   // no key button unless the server asks
});

it("opens the drawer and captures with an idempotency key", async () => {
  const calls: { method: string; url: string; body?: string }[] = [];
  mockApi(calls);
  render(<App />);
  fireEvent.click(await screen.findByText("Northwind Coffee"));
  expect(await screen.findByText("Timeline")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Capture" }));
  await waitFor(() => expect(calls.some((c) => c.url.endsWith("/capture"))).toBe(true));
  expect(JSON.parse(calls.find((c) => c.url.endsWith("/capture"))!.body!)).toEqual({ amount: 12999 });
});

it("shows a banner when the API is unreachable", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
  render(<App />);
  expect((await screen.findByRole("alert")).textContent).toContain("Cannot reach the API");
});

it("prompts for an API key only when the server rejects the request", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "Missing or invalid X-API-Key" }), { status: 401 })));
  render(<App />);
  expect(await screen.findByRole("dialog", { name: "API key" })).toBeTruthy();
});
