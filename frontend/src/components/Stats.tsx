import { useState } from "react";
import { Stats } from "../api";
import { formatMoney } from "../format";

export function StatsBar({ stats, scopeLabel }: { stats: Stats | null; scopeLabel: string }) {
  const [cur, setCur] = useState<string>("");
  if (!stats) return <section className="kpis"><div className="kpi skeleton" /></section>;
  const list = stats.by_currency;
  const c = list.find((x) => x.currency === cur) ?? list[0];
  const cards = c ? [
    { name: "Available credit", value: c.available, tone: "good", sub: `of ${formatMoney(c.credit_limit, c.currency)} limit` },
    { name: "On hold", value: c.held, tone: "warn", sub: "authorized, not yet captured" },
    { name: "Posted balance", value: c.posted_balance, tone: "", sub: "captured minus refunds" },
    { name: "Captured (total)", value: c.captured_total, tone: "", sub: "lifetime" },
    { name: "Refunded (total)", value: c.refunded_total, tone: "", sub: "lifetime" },
  ] : [];
  return (
    <section>
      <div className="section-head">
        <span className="muted">{scopeLabel}</span>
        {list.length > 1 && (
          <select value={c?.currency} onChange={(e) => setCur(e.target.value)} aria-label="Currency">
            {list.map((x) => <option key={x.currency}>{x.currency}</option>)}
          </select>
        )}
      </div>
      <div className="kpis">
        {cards.length === 0 && <div className="kpi"><div className="kpi-sub">No accounts yet</div></div>}
        {cards.map((k) => (
          <div key={k.name} className={`kpi ${k.tone}`}>
            <div className="kpi-name">{k.name}</div>
            <div className="kpi-value">{formatMoney(k.value, c.currency)}</div>
            <div className="kpi-sub">{k.sub}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
