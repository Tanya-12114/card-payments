import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, Payment, api, uuid } from "../api";
import { formatCountdown, formatMoney, formatTime, label, parseMoney, shortId, toInput } from "../format";
import { useNow } from "../hooks";
import { StatusBadge } from "./ui";

export function PaymentDrawer({ id, onClose, onChanged, notify }: {
  id: string; onClose: () => void; onChanged: () => void;
  notify: (kind: "ok" | "warn" | "err", text: string) => void;
}) {
  const [p, setP] = useState<Payment | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const now = useNow();

  const load = useCallback(async () => {
    try { setP(await api.payment(id)); setLoadErr(""); }
    catch (e) { setLoadErr(e instanceof ApiError ? e.message : String(e)); }
  }, [id]);
  useEffect(() => { setP(null); load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const changed = (updated: Payment, msg: string) => { setP(updated); notify("ok", msg); onChanged(); };
  const failed = (e: unknown) => { notify("err", e instanceof ApiError ? e.message : String(e)); load(); onChanged(); };

  return (
    <aside className="drawer" aria-label="Payment details">
      <header>
        <div><h2>{p ? p.merchant : "Payment"}</h2><span className="muted small-text">pay_{shortId(id)}</span></div>
        <button className="icon" onClick={onClose} aria-label="Close">×</button>
      </header>
      {loadErr && <p className="error">{loadErr}</p>}
      {!p && !loadErr && <p className="muted pad">Loading…</p>}
      {p && (<>
        <div className="drawer-status">
          <StatusBadge status={p.status} />
          {p.status === "authorized" && p.expires_at && (
            <span className="countdown">hold expires in {formatCountdown(new Date(p.expires_at).getTime() - now)}</span>)}
          {p.decline_reason && <span className="muted">{label(p.decline_reason)}</span>}
        </div>
        <dl className="amounts">
          <div><dt>Authorized</dt><dd>{formatMoney(p.authorized_amount, p.currency)}</dd></div>
          <div><dt>Captured</dt><dd>{formatMoney(p.captured_amount, p.currency)}</dd></div>
          <div><dt>Refunded</dt><dd>{formatMoney(p.refunded_amount, p.currency)}</dd></div>
          <div><dt>Account</dt><dd>acct_{shortId(p.account_id)}</dd></div>
        </dl>

        {p.status === "authorized" && <CaptureVoid p={p} onDone={changed} onFail={failed} />}
        {(p.status === "captured" || p.status === "partially_refunded") && <RefundForm p={p} onDone={changed} onFail={failed} />}

        <h3>Timeline</h3>
        <ol className="timeline">
          {p.events.map((e, i) => (
            <li key={i} className={`ev-${e.type}`}>
              <strong>{label(e.type)}</strong>{e.amount != null && <> · {formatMoney(e.amount, p.currency)}</>}
              <div className="muted small-text">{formatTime(e.at)}</div>
            </li>
          ))}
        </ol>
      </>)}
    </aside>
  );
}

type Handlers = { p: Payment; onDone: (p: Payment, msg: string) => void; onFail: (e: unknown) => void };

function CaptureVoid({ p, onDone, onFail }: Handlers) {
  const [amount, setAmount] = useState(toInput(p.authorized_amount, p.currency));
  const [busy, setBusy] = useState(false);
  const idem = useRef(uuid());
  const capture = async () => {
    const minor = parseMoney(amount, p.currency);
    if (minor === null) return onFail(new ApiError(0, "invalid", "Enter a valid capture amount"));
    setBusy(true);
    try { onDone(await api.capture(p.id, minor, idem.current), `Captured ${formatMoney(minor, p.currency)}`); idem.current = uuid(); }
    catch (e) { onFail(e); } finally { setBusy(false); }
  };
  const voidIt = async () => {
    if (!window.confirm("Void this authorization and release the hold?")) return;
    setBusy(true);
    try { onDone(await api.void(p.id), "Authorization voided"); } catch (e) { onFail(e); } finally { setBusy(false); }
  };
  return (
    <section className="actionbox">
      <h3>Capture</h3>
      <div className="inline">
        <input value={amount} onChange={(e) => { idem.current = uuid(); setAmount(e.target.value); }} inputMode="decimal" aria-label="Capture amount" />
        <button className="primary" disabled={busy} onClick={capture}>Capture</button>
      </div>
      <small className="muted">Capturing less than {formatMoney(p.authorized_amount, p.currency)} releases the remainder of the hold.</small>
      <div className="inline"><button className="danger" disabled={busy} onClick={voidIt}>Void authorization</button></div>
    </section>
  );
}

function RefundForm({ p, onDone, onFail }: Handlers) {
  const remaining = p.captured_amount - p.refunded_amount;
  const [amount, setAmount] = useState(toInput(remaining, p.currency));
  const [busy, setBusy] = useState(false);
  const idem = useRef(uuid());
  useEffect(() => { setAmount(toInput(remaining, p.currency)); }, [remaining, p.currency]);
  const refund = async () => {
    const minor = parseMoney(amount, p.currency);
    if (minor === null) return onFail(new ApiError(0, "invalid", "Enter a valid refund amount"));
    setBusy(true);
    try { onDone(await api.refund(p.id, minor, idem.current), `Refunded ${formatMoney(minor, p.currency)}`); idem.current = uuid(); }
    catch (e) { onFail(e); } finally { setBusy(false); }
  };
  return (
    <section className="actionbox">
      <h3>Refund</h3>
      <div className="inline">
        <input value={amount} onChange={(e) => { idem.current = uuid(); setAmount(e.target.value); }} inputMode="decimal" aria-label="Refund amount" />
        <button className="primary" disabled={busy} onClick={refund}>Refund</button>
      </div>
      <small className="muted">{formatMoney(remaining, p.currency)} still refundable.</small>
    </section>
  );
}
