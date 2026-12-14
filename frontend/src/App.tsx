import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Account, ApiError, FeedEvent, Page, Payment, STATUSES, Stats, api, getApiKey, setApiKey } from "./api";
import { accountLabel, durationText, hueOf, label, shortId, timeAgo } from "./format";
import { useNow, useTheme } from "./hooks";
import { IconAlert, IconCheck, IconDownload, IconMonitor, IconMoon, IconRefresh, IconSearch, IconSun } from "./icons";
import { AccountsPanel, NewAccount } from "./components/AccountsPanel";
import { ActivityFeed } from "./components/ActivityFeed";
import { AuthorizeForm } from "./components/AuthorizeForm";
import { CommandPalette, PaletteAction } from "./components/CommandPalette";
import { ExpiryRadar } from "./components/ExpiryRadar";
import { Overview } from "./components/Overview";
import { PaymentDrawer } from "./components/PaymentDrawer";
import { PaymentsTable } from "./components/PaymentsTable";
import { Welcome } from "./components/Welcome";
import { Field, Modal, Rosette, RoughDefs } from "./components/ui";

const PAGE_SIZE = 25;
const REFRESH_MS = 5000;
type Notice = { kind: "ok" | "warn" | "err"; text: string };
const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
const MICROPRINT = "AUTHORIZE · CAPTURE · REFUND · VOID · EXPIRE · ".repeat(16);

export default function App() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [pay, setPay] = useState<Page<Payment>>({ items: [], total: 0 });
  const [holds, setHolds] = useState<Payment[]>([]);
  const [feed, setFeed] = useState<FeedEvent[]>([]);
  const [simEnabled, setSimEnabled] = useState(false);
  const [selAccount, setSelAccount] = useState<string | null>(null);
  const [status, setStatus] = useState("all");
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [creating, setCreating] = useState(false);
  const [palette, setPalette] = useState(false);
  const [auto, setAuto] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [theme, cycleTheme] = useTheme();
  const now = useNow();
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;                       // ignore responses that arrive out of order
    try {
      const [s, a, p, h, f] = await Promise.all([
        api.stats(selAccount ?? undefined),
        api.accounts(),
        api.payments({ accountId: selAccount, status, q, limit: PAGE_SIZE, offset: page * PAGE_SIZE }),
        api.payments({ accountId: selAccount, status: "authorized", limit: 100, offset: 0 }),
        api.events(selAccount),
      ]);
      if (mine !== seq.current) return;
      setStats(s); setAccounts(a.items); setPay(p); setHolds(h.items); setFeed(f.items);
      setError(null); setUpdatedAt(Date.now()); setLoaded(true);
    } catch (e) {
      if (mine !== seq.current) return;
      if (e instanceof ApiError && e.status === 401) setShowKey(true);
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }, [selAccount, status, q, page]);

  useEffect(() => {
    refresh();
    if (!auto) return;
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh, auto]);

  useEffect(() => { api.simulation().then((r) => setSimEnabled(r.enabled)).catch(() => {}); }, []);
  useEffect(() => {                                   // debounce the search box
    const t = setTimeout(() => { setQ(qInput); setPage(0); }, 300);
    return () => clearTimeout(t);
  }, [qInput]);
  useEffect(() => {                                   // Ctrl/Cmd+K opens the palette
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((v) => !v); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const notify = useCallback((kind: Notice["kind"], text: string) => setNotice({ kind, text }), []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(t);
  }, [notice]);

  const fail = (e: unknown) => notify("err", e instanceof ApiError ? e.message : String(e));
  const labels = useMemo(() => Object.fromEntries(accounts.map((a) => [a.id, accountLabel(a)])), [accounts]);
  const selected = accounts.find((a) => a.id === selAccount) ?? null;
  const empty = loaded && accounts.length === 0;
  const filtered = status !== "all" || q.trim() !== "";
  const clearFilters = () => { setStatus("all"); setQInput(""); setQ(""); setPage(0); };

  const skip = useCallback(async (seconds: number) => {
    try {
      const r = await api.skipTime(seconds);
      notify("ok", `Skipped ahead ${durationText(seconds)}${r.expired ? ` · ${r.expired} hold${r.expired === 1 ? "" : "s"} expired` : ""}`);
      refresh();
    } catch (e) { fail(e); }
  }, [refresh, notify]);  // eslint-disable-line react-hooks/exhaustive-deps

  const exportCsv = useCallback(async () => {
    try {
      const blob = await api.exportCsv({ accountId: selAccount, status, q });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "payments.csv";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify("ok", "Exported payments.csv");
    } catch (e) { fail(e); }
  }, [selAccount, status, q, notify]);  // eslint-disable-line react-hooks/exhaustive-deps

  const actions = useMemo<PaletteAction[]>(() => {
    const list: PaletteAction[] = [];
    if (accounts.length) list.push({ id: "auth", title: "New authorization", run: () => setShowAuth(true) });
    list.push({ id: "acct", title: "New account", run: () => setCreating(true) });
    list.push({ id: "csv", title: "Export payments as CSV", hint: "current filters", run: exportCsv });
    if (simEnabled) [3600, 86400, 7 * 86400].forEach((s) => list.push({ id: `skip${s}`, title: `Skip ahead ${durationText(s)}`, hint: "simulation", run: () => skip(s) }));
    STATUSES.forEach((s) => list.push({ id: `f-${s}`, title: `Show ${label(s)} payments`, hint: "filter", run: () => { setStatus(s); setPage(0); } }));
    if (filtered) list.push({ id: "clear", title: "Clear filters", run: clearFilters });
    list.push({ id: "theme", title: "Change theme", hint: `now ${theme}`, run: cycleTheme });
    list.push({ id: "refresh", title: "Refresh now", run: refresh });
    return list;
  }, [accounts.length, simEnabled, filtered, exportCsv, skip, refresh, theme, cycleTheme]);

  const ThemeIcon = theme === "light" ? IconSun : theme === "dark" ? IconMoon : IconMonitor;

  return (
    <div className="app">
      <Rosette size={680} className="watermark" />
      <RoughDefs />
      <header className="top">
        <div className="top-inner">
          <h1><Rosette mark size={32} className="logo" />Card Payments</h1>
          <div className="top-right">
            <button className="searchpill" onClick={() => setPalette(true)} aria-label="Open search and commands">
              <IconSearch width={16} height={16} /> Search or run a command <kbd>{MOD} K</kbd>
            </button>
            <span className="status-line">
              <i className={`dot ${error ? "bad" : "good"}`} />
              {error ? "Disconnected" : updatedAt ? `Updated ${timeAgo(updatedAt, now)}` : "Connecting…"}
            </span>
            <label className="switch"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto-refresh</label>
            <button className="iconbtn" onClick={refresh} aria-label="Refresh now" title="Refresh now"><IconRefresh /></button>
            <button className="iconbtn" onClick={cycleTheme} aria-label={`Theme: ${theme}. Click to change`} title={`Theme: ${theme}`}><ThemeIcon /></button>
            <button className="primary" disabled={accounts.length === 0} onClick={() => setShowAuth(true)}>New authorization</button>
          </div>
        </div>
        <div className="microprint" aria-hidden="true">{MICROPRINT}</div>
      </header>

      {error && <div className="banner error" role="alert">{error}</div>}
      {notice && (
        <div className={`toast ${notice.kind}`} role="status">
          {notice.kind === "ok" ? <IconCheck width={18} height={18} /> : <IconAlert width={18} height={18} />}{notice.text}
        </div>
      )}

      {empty ? (
        <Welcome onCreate={() => setCreating(true)} />
      ) : (<>
        <Overview stats={stats} status={status} frozen={selected?.frozen} hue={selected ? hueOf(selected.id) : undefined}
          scopeLabel={selected ? accountLabel(selected) : "All accounts"}
          onStatus={(s) => { setStatus(s); setPage(0); }} />
        <ExpiryRadar holds={holds} labels={labels} simEnabled={simEnabled} onOpen={setOpenId} onSkip={skip} />
        <div className="layout">
          <div className="side">
            <AccountsPanel accounts={accounts} selected={selAccount} setCreating={setCreating} onChanged={refresh} notify={notify}
              onSelect={(id) => { setSelAccount(id); setPage(0); }} />
            <ActivityFeed events={feed} onOpen={setOpenId} />
          </div>
          <main className="panel">
            <div className="panel-head">
              <h2>Payments</h2>
              <div className="panel-tools">
                <input className="search" type="search" placeholder="Search merchant or payment ID" value={qInput}
                       onChange={(e) => setQInput(e.target.value)} aria-label="Search payments" />
                <button className="small btn-i" onClick={exportCsv}><IconDownload width={15} height={15} />Export CSV</button>
              </div>
            </div>
            {filtered && (
              <p className="filterbar">
                Showing{status !== "all" && <> <b>{label(status)}</b></>} payments{q.trim() && <> matching “<b>{q.trim()}</b>”</>}
                <button className="link-btn" onClick={clearFilters}>Clear</button>
              </p>
            )}
            <PaymentsTable items={pay.items} total={pay.total} page={page} pageSize={PAGE_SIZE} onPage={setPage}
              onOpen={setOpenId} selectedId={openId} filtered={filtered} labels={labels} />
          </main>
        </div>
      </>)}

      {openId && <PaymentDrawer key={openId} id={openId} labels={labels} onClose={() => setOpenId(null)} onChanged={refresh} notify={notify} />}
      {showAuth && (
        <AuthorizeForm accounts={accounts} defaultAccount={selAccount} onClose={() => setShowAuth(false)}
          onDone={(p) => {
            setShowAuth(false); setOpenId(p.id); refresh();
            p.status === "declined" ? notify("warn", `Declined: ${p.decline_reason?.replace(/_/g, " ")}`) : notify("ok", "Authorized");
          }} />
      )}
      {creating && (
        <NewAccount onClose={() => setCreating(false)}
          onCreated={(a) => { setCreating(false); setSelAccount(a.id); setPage(0); notify("ok", `Created ${a.name || `acct_${shortId(a.id)}`}`); refresh(); }} />
      )}
      {palette && (
        <CommandPalette accounts={accounts} actions={actions} onClose={() => setPalette(false)}
          onOpenPayment={setOpenId} onSelectAccount={(id) => { setSelAccount(id); setPage(0); }} />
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
