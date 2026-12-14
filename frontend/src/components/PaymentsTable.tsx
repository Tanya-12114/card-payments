import { CSSProperties } from "react";
import { Payment } from "../api";
import { formatCountdown, formatMoney, holdRemaining, label, shortId, timeAgo } from "../format";
import { useNow } from "../hooks";
import { Avatar, StatusBadge } from "./ui";

export function PaymentsTable({ items, total, page, pageSize, onPage, onOpen, selectedId, filtered, labels }: {
  labels: Record<string, string>; items: Payment[]; total: number; page: number; pageSize: number; onPage: (p: number) => void;
  onOpen: (id: string) => void; selectedId: string | null; filtered: boolean;
}) {
  const now = useNow();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="tablewrap">
      <table>
        <thead><tr>
          <th>Payment</th><th>Status</th><th className="num">Authorized</th><th className="num">Captured</th>
          <th className="num">Refunded</th><th>Hold</th>
        </tr></thead>
        <tbody>
          {items.length === 0 && (
            <tr><td colSpan={6} className="empty">
              {filtered ? "No payments match." : "No payments yet. Use New authorization to create one."}
            </td></tr>
          )}
          {items.map((p, i) => {
            const left = p.expires_at ? new Date(p.expires_at).getTime() - now : 0;
            const frac = p.expires_at ? holdRemaining(p.created_at, p.expires_at, now) : 0;
            return (
              <tr key={p.id} className={p.id === selectedId ? "sel" : ""} style={{ "--i": Math.min(i, 14) } as CSSProperties} onClick={() => onOpen(p.id)} tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && onOpen(p.id)}>
                <td><div className="merchant"><Avatar name={p.merchant} id={p.merchant} />
                  <div><div className="m-name">{p.merchant}</div>
                    <div className="muted small-text mono">pay_{shortId(p.id)} · {labels[p.account_id] ?? `acct_${shortId(p.account_id)}`}</div></div></div></td>
                <td><StatusBadge status={p.status} />{p.decline_reason && <div className="muted small-text">{label(p.decline_reason)}</div>}</td>
                <td className="num">{formatMoney(p.authorized_amount, p.currency)}</td>
                <td className="num">{p.captured_amount ? formatMoney(p.captured_amount, p.currency) : <span className="muted">–</span>}</td>
                <td className="num">{p.refunded_amount ? formatMoney(p.refunded_amount, p.currency) : <span className="muted">–</span>}</td>
                <td className="holdcell">{p.status === "authorized" && p.expires_at ? (
                  <><span className={`countdown ${frac < 0.1 ? "urgent" : ""}`}>{formatCountdown(left)}</span>
                    <span className="timebar"><i style={{ width: `${frac * 100}%` }} /></span></>
                ) : <span className="muted">{timeAgo(p.created_at, now)}</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="pager">
        <span className="muted">{total} payment{total === 1 ? "" : "s"}</span>
        <span>
          <button className="small ghost" disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</button>
          <span className="muted pad"> {page + 1} of {pages} </span>
          <button className="small ghost" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>Next</button>
        </span>
      </div>
    </div>
  );
}
