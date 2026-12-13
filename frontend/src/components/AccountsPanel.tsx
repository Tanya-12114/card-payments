import { CSSProperties, useState } from "react";
import { Account, ApiError, api } from "../api";
import { formatMoney, hueOf, parseMoney, shortId } from "../format";
import { Field, Modal } from "./ui";

const CURRENCIES = ["USD", "EUR", "GBP", "INR", "JPY"];

export function AccountsPanel(props: {
  accounts: Account[]; selected: string | null; onSelect: (id: string | null) => void;
  setCreating: (v: boolean) => void;
}) {
  return (
    <aside className="panel accounts-panel">
      <div className="panel-head">
        <h2>Accounts</h2>
        <button className="small" onClick={() => props.setCreating(true)}>New account</button>
      </div>
      <ul className="accounts">
        {props.accounts.map((a) => {
          const pct = (n: number) => `${Math.min(100, (n / a.credit_limit) * 100)}%`;
          const active = props.selected === a.id;
          return (
            <li key={a.id}>
              <button className={`account ${active ? "active" : ""}`} aria-pressed={active}
                      onClick={() => props.onSelect(active ? null : a.id)}>
                <span className="cardglyph" style={{ "--h": hueOf(a.id) } as CSSProperties}><i /></span>
                <span className="acc-main">
                  <strong>acct_{shortId(a.id)}</strong>
                  <small className="muted">{a.currency} · limit {formatMoney(a.credit_limit, a.currency)}</small>
                </span>
                <span className="acc-avail">{formatMoney(a.available, a.currency)}<small className="muted">available</small></span>
                <span className="seg thin"><i className="posted" style={{ width: pct(a.posted_balance) }} /><i className="hold" style={{ width: pct(a.held) }} /></span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

export function NewAccount({ onClose, onCreated }: { onClose: () => void; onCreated: (a: Account) => void }) {
  const [currency, setCurrency] = useState("USD");
  const [limit, setLimit] = useState("5000.00");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const minor = parseMoney(limit, currency);
    if (minor === null) return setErr("Enter a valid credit limit");
    setBusy(true);
    try { onCreated(await api.createAccount(minor, currency)); }
    catch (x) { setErr(x instanceof ApiError ? x.message : String(x)); setBusy(false); }
  };
  return (
    <Modal title="New account" onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Currency">
          <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Credit limit"><input value={limit} onChange={(e) => setLimit(e.target.value)} inputMode="decimal" autoFocus /></Field>
        {err && <p className="error">{err}</p>}
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>Create account</button></div>
      </form>
    </Modal>
  );
}
