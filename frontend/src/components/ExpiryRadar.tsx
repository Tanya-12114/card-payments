import { CSSProperties, useState } from "react";
import { Payment } from "../api";
import { durationText, formatCountdown, formatMoney, hueOf } from "../format";
import { useNow } from "../hooks";
import { IconClock } from "../icons";

const SKIPS = [3600, 86400, 7 * 86400];

/** Every open hold placed on a timeline by when it will lapse. */
export function ExpiryRadar({ holds, labels, simEnabled, onOpen, onSkip }: {
  holds: Payment[]; labels: Record<string, string>; simEnabled: boolean;
  onOpen: (id: string) => void; onSkip: (seconds: number) => void;
}) {
  const now = useNow();
  const [hover, setHover] = useState<string | null>(null);
  const items = holds.filter((p) => p.expires_at).map((p) => ({ p, left: Math.max(0, new Date(p.expires_at!).getTime() - now) }))
    .sort((a, b) => a.left - b.left);
  if (items.length === 0) return null;

  // pick a readable scale: days, hours or minutes
  const maxLeft = items[items.length - 1].left;
  const [unitMs, unitName] = maxLeft > 36 * 3600_000 ? [86400_000, "d"] : maxLeft > 2 * 3600_000 ? [3600_000, "h"] : [60_000, "m"];
  const units = Math.max(1, Math.ceil(maxLeft / unitMs));
  const scale = units * unitMs;
  const step = Math.max(1, Math.ceil(units / 8));
  const ticks = Array.from({ length: Math.floor(units / step) + 1 }, (_, i) => i * step);
  const pct = (ms: number) => Math.min(98, Math.max(2, (ms / scale) * 100));

  // stack neighbours into lanes so close holds don't overlap
  const lastInLane: number[] = [-100, -100, -100];
  const placed = items.map((it) => {
    const x = pct(it.left);
    let lane = lastInLane.findIndex((l) => x - l >= 4.5);
    if (lane < 0) lane = 0;
    lastInLane[lane] = x;
    return { ...it, x, lane };
  });
  const urgent = items.filter((i) => i.left < 3600_000).length;
  const hot = placed.find((h) => h.p.id === hover);

  return (
    <section className="radar" aria-label="Expiry radar">
      <div className="radar-head">
        <div>
          <h2><IconClock width={17} height={17} /> Expiry radar</h2>
          <span className="muted small-text">
            {items.length} open hold{items.length === 1 ? "" : "s"} · next lapses in {formatCountdown(items[0].left)}
            {urgent > 0 && <b className="urgent-note"> · {urgent} within the hour</b>}
          </span>
        </div>
        {simEnabled && (
          <div className="skipper" title="Simulation: ages every stored timestamp so holds lapse as if that much time had passed.">
            <span className="muted small-text">Skip ahead</span>
            {SKIPS.map((s) => <button key={s} className="small" onClick={() => onSkip(s)}>+{durationText(s).replace(" ", "\u00a0")}</button>)}
          </div>
        )}
      </div>
      <div className="radar-track">
        <i className="radar-line" />
        <i className="now-pulse" aria-hidden="true" />
        {ticks.map((t) => (
          <span key={t} className="tick" style={{ left: `${(t * unitMs / scale) * 100}%` }}>{t === 0 ? "now" : `${t}${unitName}`}</span>
        ))}
        {placed.map(({ p, left, x, lane }) => (
          <button key={p.id} className={`hold-dot ${left < 3600_000 ? "urgent" : ""}`}
                  style={{ left: `${x}%`, "--lane": lane, "--h": hueOf(p.merchant) } as CSSProperties}
                  onClick={() => onOpen(p.id)} onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(p.id)} onBlur={() => setHover(null)}
                  aria-label={`${p.merchant}, ${formatMoney(p.authorized_amount, p.currency)}, expires in ${formatCountdown(left)}`}>
            {p.merchant.trim()[0]?.toUpperCase()}
          </button>
        ))}
        {hot && (
          <div className={`pop ${hot.x > 78 ? "right" : hot.x < 22 ? "left" : ""}`} role="tooltip"
               style={{ left: `${hot.x}%`, bottom: `calc(80px + ${hot.lane} * 32px)` }}>
            <b>{hot.p.merchant}</b>
            <span>{formatMoney(hot.p.authorized_amount, hot.p.currency)} · {labels[hot.p.account_id] ?? ""}</span>
            <span className="pop-time">expires in {formatCountdown(hot.left)}</span>
          </div>
        )}
      </div>
    </section>
  );
}
