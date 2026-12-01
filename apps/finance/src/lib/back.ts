// Back navigation for drill-down (report figure -> ledger -> voucher). The page you came from travels in `back`; only a path on this
// site is ever followed, so the parameter cannot send anyone elsewhere.
export function safeBack(s: string | undefined | null): string | null {
  if (!s || s.length > 1500) return null;
  if (!s.startsWith("/") || s.startsWith("//") || s.includes("\\") || /[\r\n\t]/.test(s)) return null;
  return s;
}

export function withBack(href: string, back: string | null): string {
  if (!back || back.length > 1200) return href;
  return `${href}${href.includes("?") ? "&" : "?"}back=${encodeURIComponent(back)}`;
}

export function backLabel(path: string): string {
  if (path.startsWith("/reports")) return "Back to the report";
  if (path.startsWith("/v/")) return "Back to the voucher";
  return "Back";
}
