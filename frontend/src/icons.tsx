import { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;
const svg = (p: P, children: React.ReactNode) => (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
       strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>{children}</svg>
);

export const IconSearch = (p: P) => svg(p, <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>);
export const IconSun = (p: P) => svg(p, <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>);
export const IconMoon = (p: P) => svg(p, <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />);
export const IconMonitor = (p: P) => svg(p, <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>);
export const IconSnowflake = (p: P) => svg(p, <><path d="M12 2v20M4.2 7l15.6 10M4.2 17 19.8 7" /><path d="m9.5 3.5 2.5 2.5 2.5-2.5M9.5 20.5 12 18l2.5 2.5" /></>);
export const IconClock = (p: P) => svg(p, <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>);
export const IconDownload = (p: P) => svg(p, <path d="M12 3v12m0 0-4-4m4 4 4-4M4 20h16" />);
export const IconPlus = (p: P) => svg(p, <path d="M12 5v14M5 12h14" />);
export const IconRefresh = (p: P) => svg(p, <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />);
export const IconCheck = (p: P) => svg(p, <path d="m5 12.5 4.5 4.5L19 7.5" />);
export const IconAlert = (p: P) => svg(p, <path d="M12 3 2.5 20h19L12 3zM12 10v4M12 17.5v.5" />);
export const IconClose = (p: P) => svg(p, <path d="M6 6l12 12M18 6 6 18" />);
export const IconPencil = (p: P) => svg(p, <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />);
export const IconLock = (p: P) => svg(p, <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>);
export const IconUndo = (p: P) => svg(p, <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />);
export const IconContactless = (p: P) => svg(p, <path d="M8.5 8.5a5 5 0 0 1 0 7M12 6a9 9 0 0 1 0 12M15.5 3.5a13 13 0 0 1 0 17" />);
