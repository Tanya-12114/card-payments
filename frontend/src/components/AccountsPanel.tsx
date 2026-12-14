import { CSSProperties, useState } from "react";
import { Account, ApiError, api } from "../api";
import { accountLabel, formatMoney, hueOf, parseMoney, shortId } from "../format";
import { IconPencil, IconPlus, IconSnowflake } from "../icons";
import { Field, Modal } from "./ui";

const CURRENCIES = ["USD", "EUR", "GBP", "INR", "JPY"];

export function AccountsPanel(props: {
  accounts: Account[]; selected: string | null; onSelect: (id: string | null) => void;
  setCreating: (v: boolean) => void; onChanged: () => void; notify: (kind: "ok" | "warn" | "err", text: string) => void;
}) {
  const [renaming, setRenaming] = useState<Account | null>(null);
  const toggleFreeze = async (a: Account) => {
    try {
      await api.setFrozen(a.id, !a.frozen);
      props.notify(a.frozen ? "ok" : "warn", a.frozen ? `${accountLabel(a)} unfrozen` : `${accountLabel(a)} frozen — new authorizations will be declined`);
      props.onChanged();
    } catch (e) { props.notify("err", e instanceof ApiError ? e.message : String(e)); }
  };
  return (
    <aside className="panel accounts-panel">
      <div className="panel-head">
        <h2>Accounts</h2>
        <button className="small btn-i" onClick={() => props.setCreating(true)}><IconPlus width={14} height={14} />New account</button>
      </div>
      <ul className="accounts">
        {props.accounts.map((a) => {
          const pct = (n: number) => `${Math.min(100, (n / a.credit_limit) * 100)}%`;
          const active = props.selected === a.id;
          return (
            <li key={a.id}>
              <button className={`account ${active ? "active" : ""} ${a.frozen ? "frozen" : ""}`} aria-pressed={active}
                      title={a.id} onClick={() => props.onSelect(active ? null : a.id)}>
                <span className="cardglyph" style={{ "--h": hueOf(a.id) } as CSSProperties}><i /></span>
                <span className="acc-main">
                  <strong>{accountLabel(a)}{a.frozen && <span className="chip-frozen">Frozen</span>}</strong>
                  <small className="muted">{a.currency} · limit {formatMoney(a.credit_limit, a.currency)}</small>
                </span>
                <span className="acc-avail">{formatMoney(a.available, a.currency)}<small className="muted">available</small></span>
                <span className="seg thin"><i className="posted" style={{ width: pct(a.posted_balance) }} /><i className="hold" style={{ width: pct(a.held) }} /></span>
              </button>
              {active && (
                <div className="acc-actions">
                  <span className="muted small-text mono">acct_{shortId(a.id)}</span>
                  <button className="small ghost btn-i" onClick={() => setRenaming(a)}><IconPencil width={14} height={14} />Rename</button>
                  <button className="small ghost btn-i" onClick={() => toggleFreeze(a)}><IconSnowflake width={14} height={14} />{a.frozen ? "Unfreeze" : "Freeze"}</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {renaming && (
        <RenameAccount account={renaming} onClose={() => setRenaming(null)}
          onDone={() => { setRenaming(null); props.notify("ok", "Account renamed"); props.onChanged(); }} />
      )}
    </aside>
  );
}

function RenameAccount({ account, onClose, onDone }: { account: Account; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(account.name ?? "");
  const [err, setErr] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api.renameAccount(account.id, name); onDone(); } catch (x) { setErr(x instanceof ApiError ? x.message : String(x)); }
  };
  return (
    <Modal title="Rename account" onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Account name" hint="Leave empty to go back to the account ID.">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus placeholder={`acct_${shortId(account.id)}`} />
        </Field>
        {err && <p className="error">{err}</p>}
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Save</button></div>
      </form>
    </Modal>
  );
}

export function NewAccount({ onClose, onCreated }: { onClose: () => void; onCreated: (a: Account) => void }) {
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [limit, setLimit] = useState("5000.00");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const minor = parseMoney(limit, currency);
    if (minor === null) return setErr("Enter a valid credit limit");
    setBusy(true);
    try { onCreated(await api.createAccount(minor, currency, name)); }
    catch (x) { setErr(x instanceof ApiError ? x.message : String(x)); setBusy(false); }
  };
  return (
    <Modal title="New account" onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Name" hint="Optional. For example “Travel card”."><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus /></Field>
        <Field label="Currency">
          <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Credit limit"><input value={limit} onChange={(e) => setLimit(e.target.value)} inputMode="decimal" /></Field>
        {err && <p className="error">{err}</p>}
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>Create account</button></div>
      </form>
    </Modal>
  );
}
