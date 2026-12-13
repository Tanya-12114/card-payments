import { useRef, useState } from "react";
import { Account, ApiError, Payment, api, uuid } from "../api";
import { accountLabel, formatMoney, parseMoney } from "../format";
import { Field, Modal } from "./ui";

export function AuthorizeForm({ accounts, defaultAccount, onClose, onDone }: {
  accounts: Account[]; defaultAccount: string | null; onClose: () => void; onDone: (p: Payment) => void;
}) {
  const [accountId, setAccountId] = useState(defaultAccount ?? accounts[0]?.id ?? "");
  const [amount, setAmount] = useState("25.00");
  const [merchant, setMerchant] = useState("Acme Store");
  const [decline, setDecline] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const idem = useRef(uuid());                       // same key on retry => never a double authorization
  const account = accounts.find((a) => a.id === accountId);
  const touch = <T,>(set: (v: T) => void) => (v: T) => { idem.current = uuid(); set(v); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) return setErr("Create an account first");
    const minor = parseMoney(amount, account.currency);
    if (minor === null) return setErr("Enter a valid amount");
    if (!merchant.trim()) return setErr("Merchant is required");
    setBusy(true); setErr("");
    try {
      onDone(await api.authorize({ account_id: account.id, amount: minor, currency: account.currency,
        merchant: merchant.trim(), card_token: decline ? "tok_declined" : "tok_visa" }, idem.current));
    } catch (x) { setErr(x instanceof ApiError ? x.message : String(x)); setBusy(false); }
  };

  return (
    <Modal title="New authorization" onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Account">
          <select value={accountId} onChange={(e) => touch(setAccountId)(e.target.value)}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{accountLabel(a)} · {a.currency}{a.frozen ? " · frozen" : ""}</option>)}
          </select>
        </Field>
        <Field label={`Amount${account ? ` (${account.currency})` : ""}`}>
          <input value={amount} onChange={(e) => touch(setAmount)(e.target.value)} inputMode="decimal" autoFocus />
          {account && <small className="muted">Available credit: {formatMoney(account.available, account.currency)}</small>}
        </Field>
        {account?.frozen && <p className="notice">This account is frozen, so a new authorization will be declined.</p>}
        <Field label="Merchant"><input value={merchant} onChange={(e) => touch(setMerchant)(e.target.value)} /></Field>
        <label className="check">
          <input type="checkbox" checked={decline} onChange={(e) => touch(setDecline)(e.target.checked)} />
          Simulate an issuer decline (<code>tok_declined</code>)
        </label>
        {err && <p className="error">{err}</p>}
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy || !account}>Authorize</button></div>
      </form>
    </Modal>
  );
}
