import { useCallback, useEffect, useRef, useState } from "react";
import { Account, ApiError, Page, Payment, Stats, api, getApiKey, seedDemo, setApiKey } from "./api";
import { shortId, timeAgo } from "./format";
import { useNow } from "./hooks";
import { AccountsPanel } from "./components/AccountsPanel";
import { AuthorizeForm } from "./components/AuthorizeForm";
import { PaymentDrawer } from "./components/PaymentDrawer";
import { PaymentsTable, StatusFilter } from "./components/PaymentsTable";
import { StatsBar } from "./components/Stats";
import { Field, Modal } from "./components/ui";

const PAGE_SIZE = 25;
const REFRESH_MS = 5000;
type Notice = { kind: "ok" | "warn" | "err"; text: string };

export default function App() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [pay, setPay] = useState<Page<Payment>>({ items: [], total: 0 });
  const [selAccount, setSelAccount] = useState<string | null>(null);
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [auto, setAuto] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const now = useNow();
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;                       // ignore responses that arrive out of order
    try {
      const [s, a, p] = await Promise.all([
        api.stats(selAccount ?? undefined),
        api.accounts(),
        api.payments({ accountId: selAccount, status, limit: PAGE_SIZE, offset: page * PAGE_SIZE }),
      ]);
      if (mine !== seq.current) return;
      setStats(s); setAccounts(a.items); setPay(p);
      setError(null); setUpdatedAt(Date.now()); setLoaded(true);
    } catch (e) {
      if (mine !== seq.current) return;
      if (e instanceof ApiError && e.status === 401) setShowKey(true);
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }, [selAccount, status, page]);

  useEffect(() => {
    refresh();
    if (!auto) return;
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh, auto]);

  const notify = useCallback((kind: Notice["kind"], text: string) => setNotice({ kind, text }), []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(t);
  }, [notice]);

  const seed = async () => {
    try { await seedDemo(); notify("ok", "Demo data loaded"); refresh(); }
    catch (e) { notify("err", e instanceof ApiError ? e.message : String(e)); }
  };

  const scopeLabel = selAccount ? `Account acct_${shortId(selAccount)}` : "All accounts";
  const counts = stats?.payments_by_status ?? {};

  return (
    <div className="app">
      <header className="top">
        <h1>Card Payments</h1>
        <div className="top-right">
          <span className="status-line">
            <i className={`dot ${error ? "bad" : "good"}`} />
            {error ? "Disconnected" : updatedAt ? `Updated ${timeAgo(updatedAt, now)}` : "Connecting…"}
          </span>
          <label className="check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto-refresh</label>
          <button className="ghost" onClick={refresh}>Refresh</button>
          <button className="ghost" onClick={() => setShowKey(true)}>API key</button>
          <button className="primary" disabled={accounts.length === 0} onClick={() => setShowAuth(true)}>New authorization</button>
        </div>
      </header>

      {error && <div className="banner error" role="alert">{error}</div>}
      {notice && <div className={`toast ${notice.kind}`} role="status">{notice.text}</div>}

      <StatsBar stats={stats} scopeLabel={scopeLabel} />

      <div className="layout">
        <AccountsPanel accounts={accounts} selected={selAccount}
          onSelect={(id) => { setSelAccount(id); setPage(0); }}
          onCreated={(a) => { setSelAccount(a.id); setPage(0); notify("ok", `Created acct_${shortId(a.id)}`); }} />
        <main className="panel">
          <div className="section-head"><h2>Payments</h2></div>
          <StatusFilter value={status} counts={counts} onChange={(s) => { setStatus(s); setPage(0); }} />
          <PaymentsTable items={pay.items} total={pay.total} page={page} pageSize={PAGE_SIZE} onPage={setPage}
            onOpen={setOpenId} selectedId={openId} onSeed={loaded && accounts.length === 0 ? seed : undefined} />
        </main>
      </div>

      {openId && <PaymentDrawer key={openId} id={openId} onClose={() => setOpenId(null)} onChanged={refresh} notify={notify} />}
      {showAuth && (
        <AuthorizeForm accounts={accounts} defaultAccount={selAccount} onClose={() => setShowAuth(false)}
          onDone={(p) => {
            setShowAuth(false); setOpenId(p.id); refresh();
            p.status === "declined" ? notify("warn", `Declined: ${p.decline_reason?.replace(/_/g, " ")}`) : notify("ok", "Authorized");
          }} />
      )}
      {showKey && <ApiKeyDialog onClose={() => setShowKey(false)} onSaved={() => { setShowKey(false); refresh(); }} />}
    </div>
  );
}

function ApiKeyDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [key, setKey] = useState(getApiKey());
  return (
    <Modal title="API key" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); setApiKey(key.trim()); onSaved(); }}>
        <Field label="X-API-Key" hint="Only needed if the server sets API_KEYS. Stored in this browser only.">
          <input value={key} onChange={(e) => setKey(e.target.value)} type="password" autoFocus autoComplete="off" />
        </Field>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary">Save</button></div>
      </form>
    </Modal>
  );
}
