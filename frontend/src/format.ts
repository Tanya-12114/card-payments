export function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

export function formatMoney(minor: number, currency: string): string {
  const d = minorDigits(currency);
  return new Intl.NumberFormat(undefined, { style: "currency", currency, minimumFractionDigits: d, maximumFractionDigits: d })
    .format(minor / 10 ** d);
}

/** "25.50" -> 2550 (minor units). Returns null for anything that isn't a positive amount. */
export function parseMoney(input: string, currency: string): number | null {
  const d = minorDigits(currency);
  const s = input.trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  if (frac.length > d) return null;
  const minor = Number(whole) * 10 ** d + Number(frac.padEnd(d, "0") || 0);
  return minor > 0 && Number.isSafeInteger(minor) ? minor : null;
}

/** 2550 -> "25.50" (for pre-filling inputs) */
export function toInput(minor: number, currency: string): string {
  const d = minorDigits(currency);
  return (minor / 10 ** d).toFixed(d);
}

export function formatCountdown(msLeft: number): string {
  if (msLeft <= 0) return "expired";
  const s = Math.floor(msLeft / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m ${String(sec).padStart(2, "0")}s`;
}

export const formatTime = (iso: string): string => new Date(iso).toLocaleString();

export function timeAgo(iso: string | number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export const shortId = (id: string): string => id.replace(/^[a-z]+_/, "").slice(0, 8);
export const label = (s: string): string => s.replace(/_/g, " ");

/** Curated hues (no muddy olives or browns); a string always maps to the same one. */
const HUES = [172, 190, 210, 232, 258, 290, 324, 348];
export function hueOf(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

/** Fraction (0-1) of a hold's lifetime still remaining. */
export function holdRemaining(createdIso: string, expiresIso: string, now: number): number {
  const start = new Date(createdIso).getTime(), end = new Date(expiresIso).getTime();
  return end <= start ? 0 : Math.min(1, Math.max(0, (end - now) / (end - start)));
}

export const accountLabel = (a: { id: string; name: string | null }): string => a.name || `acct_${shortId(a.id)}`;

export function eventText(type: string): string {
  return ({ authorized: "authorized", captured: "captured", refunded: "refunded", voided: "voided",
    expired: "hold expired", declined: "declined", hold_released: "released unused hold of" } as Record<string, string>)[type] ?? label(type);
}

/** 3600 -> "1 hour", 86400 -> "1 day" */
export function durationText(seconds: number): string {
  const [n, unit] = seconds % 86400 === 0 ? [seconds / 86400, "day"] : seconds % 3600 === 0 ? [seconds / 3600, "hour"] : [Math.round(seconds / 60), "minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}
