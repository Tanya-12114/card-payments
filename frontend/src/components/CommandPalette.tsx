import { useEffect, useMemo, useRef, useState } from "react";
import { Account, Payment, api } from "../api";
import { accountLabel, formatMoney, label } from "../format";

export interface PaletteAction { id: string; title: string; hint?: string; run: () => void }
interface Item { key: string; group: string; title: string; sub?: string; run: () => void }

export function CommandPalette({ accounts, actions, onClose, onOpenPayment, onSelectAccount }: {
  accounts: Account[]; actions: PaletteAction[]; onClose: () => void;
  onOpenPayment: (id: string) => void; onSelectAccount: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Payment[]>([]);
  const [idx, setIdx] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {                                     // debounced payment search
    const term = q.trim();
    if (term.length < 2) { setFound([]); return; }
    let live = true;
    const t = setTimeout(() => api.payments({ q: term, limit: 6, offset: 0 }).then((r) => live && setFound(r.items)).catch(() => {}), 200);
    return () => { live = false; clearTimeout(t); };
  }, [q]);

  const items = useMemo<Item[]>(() => {
    const term = q.trim().toLowerCase();
    const has = (s: string) => !term || s.toLowerCase().includes(term);
    const out: Item[] = [];
    actions.filter((a) => has(a.title)).forEach((a) => out.push({ key: `a-${a.id}`, group: "Actions", title: a.title, sub: a.hint, run: a.run }));
    accounts.filter((a) => term && (has(accountLabel(a)) || has(a.id))).forEach((a) =>
      out.push({ key: `c-${a.id}`, group: "Accounts", title: accountLabel(a), sub: `${a.currency} · ${a.frozen ? "frozen" : "active"}`, run: () => onSelectAccount(a.id) }));
    found.forEach((p) => out.push({ key: `p-${p.id}`, group: "Payments", title: p.merchant,
      sub: `${label(p.status)} · ${formatMoney(p.authorized_amount, p.currency)}`, run: () => onOpenPayment(p.id) }));
    return out;
  }, [q, actions, accounts, found, onOpenPayment, onSelectAccount]);

  useEffect(() => setIdx(0), [q, found.length]);
  useEffect(() => { listRef.current?.querySelector(".active")?.scrollIntoView?.({ block: "nearest" }); }, [idx]);

  const choose = (i: Item | undefined) => { if (i) { onClose(); i.run(); } };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(items.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); choose(items[idx]); }
    else if (e.key === "Escape") onClose();
  };

  let lastGroup = "";
  return (
    <div className="overlay palette-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-label="Command palette" onKeyDown={onKey}>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search payments and accounts, or run an action…"
               aria-label="Search" />
        <ul ref={listRef}>
          {items.length === 0 && <li className="palette-empty">{q.trim().length < 2 ? "Nothing matches." : "No matches. Payments are searched by merchant or ID."}</li>}
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? <li className="palette-group" key={`g-${it.group}`}>{it.group}</li> : null;
            lastGroup = it.group;
            return [head, (
              <li key={it.key}>
                <button className={i === idx ? "active" : ""} onMouseMove={() => setIdx(i)} onClick={() => choose(it)}>
                  <span>{it.title}</span>{it.sub && <small className="muted">{it.sub}</small>}
                </button>
              </li>)];
          })}
        </ul>
        <footer className="muted small-text"><span>↑↓ to move</span><span>Enter to select</span><span>Esc to close</span></footer>
      </div>
    </div>
  );
}
