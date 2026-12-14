import { CSSProperties, ReactNode, memo, useEffect, useId } from "react";
import { useTween } from "../hooks";
import { formatMoney, hueOf, label, minorDigits } from "../format";
import { IconClose } from "../icons";

export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge badge-${status}`}><i />{label(status)}</span>;
}

export function Avatar({ name, id }: { name: string; id: string }) {
  return <span className="avatar" style={{ "--h": hueOf(id) } as CSSProperties}>{name.trim()[0]?.toUpperCase() ?? "?"}</span>;
}

/** Money with the cents set small and muted, so the figure you read first is the whole amount. */
export function Money({ minor, currency, animate = false }: { minor: number; currency: string; animate?: boolean }) {
  const d = minorDigits(currency);
  const rolled = useTween(minor);                      // rolls to a new value only when it changes
  const parts = new Intl.NumberFormat(undefined, { style: "currency", currency, minimumFractionDigits: d, maximumFractionDigits: d })
    .formatToParts((animate ? rolled : minor) / 10 ** d);
  return (
    <span className="money" aria-label={formatMoney(minor, currency)}>
      {parts.map((p, i) => <span key={i} className={`mp-${p.type}`} aria-hidden="true">{p.value}</span>)}
    </span>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title}>
        <header><h2>{title}</h2><button className="icon" onClick={onClose} aria-label="Close"><IconClose width={20} height={20} /></button></header>
        {children}
      </div>
    </div>
  );
}

export function Field({ label: text, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{text}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

/* ---- Guilloche rosette: the engraved line-work found on banknotes and cheques.
   One symmetric hypotrochoid, repeated at small rotations, makes the dense lace-like ring. ---- */
interface Layer { k: number; d: number; copies: number; op: number; scale?: number }

const FULL: Layer[] = [
  { k: 14, d: 15, copies: 10, op: 0.95 },
  { k: 9, d: 26, copies: 10, op: 0.7 },
  { k: 20, d: 8, copies: 8, op: 0.55 },
  { k: 7, d: 22, copies: 8, op: 0.8, scale: 0.5 },
];
const MARK: Layer[] = [{ k: 7, d: 34, copies: 3, op: 1 }];

const pathCache = new Map<string, string>();
function layerPath({ k, d }: Layer): string {
  const key = `${k}:${d}`;
  const hit = pathCache.get(key);
  if (hit) return hit;
  const R = 100, r = R / (k + 1), steps = (k + 1) * 28;      // r chosen so the curve closes after one turn
  let p = "";
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * 2 * Math.PI;
    const x = (R - r) * Math.cos(t) + d * Math.cos(k * t);
    const y = (R - r) * Math.sin(t) - d * Math.sin(k * t);
    p += `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  p += "Z";
  pathCache.set(key, p);
  return p;
}

function RosetteBase({ size = 240, mark = false, className = "" }: { size?: number; mark?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, "");
  const layers = mark ? MARK : FULL;
  return (
    <svg className={`rosette ${className}`} width={size} height={size} viewBox="-120 -120 240 240" fill="none"
         stroke="currentColor" strokeWidth={mark ? 6 : 0.45} strokeLinejoin="round" aria-hidden="true">
      <defs>{layers.map((l, i) => <path key={i} id={`${uid}-${i}`} d={layerPath(l)} />)}</defs>
      {layers.map((l, i) => Array.from({ length: l.copies }, (_, j) => (
        <use key={`${i}-${j}`} href={`#${uid}-${i}`} opacity={l.op}
             transform={`scale(${l.scale ?? 1}) rotate(${((360 / (l.k + 1)) * j) / l.copies})`} />
      )))}
    </svg>
  );
}
export const Rosette = memo(RosetteBase);

/* ---- payment-slip details ---- */
const STAMPS: Record<string, [string, string]> = {
  authorized: ["On hold", "hold"], captured: ["Captured", "posted"], partially_refunded: ["Part refund", "refund"],
  refunded: ["Refunded", "refund"], voided: ["Voided", "gone"], expired: ["Expired", "gone"], declined: ["Declined", "bad"],
};

/** A distressed rubber stamp; re-stamps (animates) whenever the status changes. */
export function Stamp({ status }: { status: string }) {
  const [text, tone] = STAMPS[status] ?? [label(status), "gone"];
  return <span key={status} className={`stamp stamp-${tone}`}>{text}</span>;
}

/** Deterministic barcode generated from the payment ID, so every slip has its own. */
export function Barcode({ value }: { value: string }) {
  let h = 2166136261;
  for (const ch of value) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const bars: [number, number][] = [];
  let x = 0;
  for (let i = 0; i < 56; i++) {
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    const w = 1 + (h % 3), gap = 1 + ((h >>> 3) % 2);
    bars.push([x, w]); x += w + gap;
  }
  return (
    <svg className="barcode" viewBox={`0 0 ${x} 30`} preserveAspectRatio="none" aria-hidden="true">
      {bars.map(([bx, w], i) => <rect key={i} x={bx} y={0} width={w} height={30} />)}
    </svg>
  );
}

/** SVG filter that roughens the edges of stamps, like ink on paper. Rendered once. */
export function RoughDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
      <filter id="rough" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="3" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="1.7" />
      </filter>
    </svg>
  );
}
