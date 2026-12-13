import { Payment, STATUSES } from "../api";
import { formatCountdown, formatMoney, label, shortId, timeAgo } from "../format";
import { useNow } from "../hooks";
import { StatusBadge } from "./ui";

export function StatusFilter({ value, counts, onChange }: {
  value: string; counts: Record<string, number>; onChange: (s: string) => void;
}) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const chip = (key: string, text: string, n: number) => (
    <button key={key} className={`chip ${value === key ? "on" : ""}`} onClick={() => onChange(key)}>
      {text} <span>{n}</span>
    </button>
  );
  return <div className="chips">{chip("all", "All", total)}{STATUSES.map((s) => chip(s, label(s), counts[s] ?? 0))}</div>;
}

export function PaymentsTable({ items, total, page, pageSize, onPage, onOpen, selectedId, onSeed }: {
  items: Payment[]; total: number; page: number; pageSize: number; onPage: (p: number) => void;
  onOpen: (id: string) => void; selectedId: string | null; onSeed?: () => void;
}) {
  const now = useNow();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="tablewrap">
      <table>
        <thead><tr>
          <th>Payment</th><th>Status</th><th className="num">Authorized</th><th className="num">Captured</th>
          <th className="num">Refunded</th><th>Expires / created</th>
        </tr></thead>
        <tbody>
          {items.length === 0 && (
            <tr><td colSpan={6} className="empty">
              No payments match.{onSeed && <> <button className="small" onClick={onSeed}>Load demo data</button></>}
            </td></tr>
          )}
          {items.map((p) => (
            <tr key={p.id} className={p.id === selectedId ? "sel" : ""} onClick={() => onOpen(p.id)} tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && onOpen(p.id)}>
              <td><div>{p.merchant}</div><div className="muted small-text">pay_{shortId(p.id)} · acct_{shortId(p.account_id)}</div></td>
              <td><StatusBadge status={p.status} />{p.decline_reason && <div className="muted small-text">{label(p.decline_reason)}</div>}</td>
              <td className="num">{formatMoney(p.authorized_amount, p.currency)}</td>
              <td className="num">{p.captured_amount ? formatMoney(p.captured_amount, p.currency) : "–"}</td>
              <td className="num">{p.refunded_amount ? formatMoney(p.refunded_amount, p.currency) : "–"}</td>
              <td>{p.status === "authorized" && p.expires_at
                ? <span className="countdown">{formatCountdown(new Date(p.expires_at).getTime() - now)}</span>
                : <span className="muted">{timeAgo(p.created_at, now)}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="pager">
        <span className="muted">{total} payment{total === 1 ? "" : "s"}</span>
        <span>
          <button className="small ghost" disabled={page === 0} onClick={() => onPage(page - 1)}>Prev</button>
          <span className="muted pad"> {page + 1} / {pages} </span>
          <button className="small ghost" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>Next</button>
        </span>
      </div>
    </div>
  );
}
