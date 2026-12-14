import { CSSProperties, useState } from "react";
import { Stats } from "../api";
import { formatMoney } from "../format";
import { IconCheck, IconContactless, IconLock, IconSnowflake, IconUndo } from "../icons";
import { Money, Rosette } from "./ui";

const STAGES = [
  { key: "authorized", title: "Authorized", hint: "Hold placed on the account", tone: "hold", icon: IconLock },
  { key: "captured", title: "Captured", hint: "Posted to the balance", tone: "posted", icon: IconCheck },
  { key: "partially_refunded", title: "Partly refunded", hint: "Some money returned", tone: "refund", icon: IconUndo },
  { key: "refunded", title: "Refunded", hint: "Fully returned", tone: "refund", icon: IconUndo },
] as const;

const EXITS = [
  { key: "voided", title: "Voided", hint: "Cancelled before capture" },
  { key: "expired", title: "Expired", hint: "Hold timed out" },
  { key: "declined", title: "Declined", hint: "Never authorized" },
] as const;

export function Overview({ stats, status, onStatus, scopeLabel, frozen, hue }: {
  stats: Stats | null; status: string; onStatus: (s: string) => void; scopeLabel: string; frozen?: boolean; hue?: number;
}) {
  const [cur, setCur] = useState("");
  const list = stats?.by_currency ?? [];
  const c = list.find((x) => x.currency === cur) ?? list[0];
  const counts = stats?.payments_by_status ?? {};
  const toggle = (k: string) => onStatus(status === k ? "all" : k);
  const pct = (n: number) => (c && c.credit_limit ? `${Math.min(100, (n / c.credit_limit) * 100)}%` : "0%");

  return (
    <section className="overview" aria-label="Overview">
      <div className={`card-hero ${frozen ? "frozen" : ""}`} style={{ "--ch": hue ?? 198 } as CSSProperties}>
        <Rosette size={440} className="card-rosette" />
        <div className="ch-top">
          <span className="chip-art" aria-hidden="true"><i /><i /><i /></span>
          <IconContactless className="contactless" width={22} height={22} />
          <span className="ch-scope">{scopeLabel}</span>
          {frozen && <span className="frost-tag"><IconSnowflake width={13} height={13} /> Frozen</span>}
          {list.length > 1 && (
            <select value={c?.currency} onChange={(e) => setCur(e.target.value)} aria-label="Currency">
              {list.map((x) => <option key={x.currency}>{x.currency}</option>)}
            </select>
          )}
        </div>
        {!c ? <div className="skeleton figure-skel" /> : (<>
          <div className="ch-label"><span>Available credit</span></div>
          <div className="figure"><Money minor={c.available} currency={c.currency} animate /></div>
          <div className="seg" role="img"
               aria-label={`Posted ${formatMoney(c.posted_balance, c.currency)}, on hold ${formatMoney(c.held, c.currency)}, available ${formatMoney(c.available, c.currency)}`}>
            <i className="posted" style={{ width: pct(c.posted_balance) }} />
            <i className="hold" style={{ width: pct(c.held) }} />
          </div>
          <dl className="seg-legend">
            <div><dt><i className="posted" />Posted</dt><dd>{formatMoney(c.posted_balance, c.currency)}</dd></div>
            <div><dt><i className="hold" />On hold</dt><dd>{formatMoney(c.held, c.currency)}</dd></div>
            <div><dt><i className="avail" />Credit limit</dt><dd>{formatMoney(c.credit_limit, c.currency)}</dd></div>
          </dl>
          <p className="cl-foot">Captured to date {formatMoney(c.captured_total, c.currency)} · refunded {formatMoney(c.refunded_total, c.currency)}</p>
        </>)}
      </div>

      <div className="flow">
        <div className="flow-head">
          <h2>Payment lifecycle</h2>
          {status !== "all" && <button className="link-btn" onClick={() => onStatus("all")}>Show all payments</button>}
        </div>
        <div className="stages">
          {STAGES.map((s, i) => (
            <div className="stage-wrap" key={s.key} style={{ "--i": i } as CSSProperties}>
              {i > 0 && <i className="connector" aria-hidden="true" />}
              <button className={`stage tone-${s.tone} ${status === s.key ? "on" : ""}`} aria-pressed={status === s.key}
                      onClick={() => toggle(s.key)}>
                <s.icon className="stage-icon" width={20} height={20} />
                <span className="stage-count">{counts[s.key] ?? 0}</span>
                <span className="stage-title">{s.title}</span>
                <span className="stage-hint">{s.hint}</span>
              </button>
            </div>
          ))}
        </div>
        <div className="exits">
          <span className="exits-label">Ended early</span>
          {EXITS.map((s) => (
            <button key={s.key} className={`exit exit-${s.key} ${status === s.key ? "on" : ""}`} aria-pressed={status === s.key}
                    title={s.hint} onClick={() => toggle(s.key)}>
              <i />{s.title}<b>{counts[s.key] ?? 0}</b>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
