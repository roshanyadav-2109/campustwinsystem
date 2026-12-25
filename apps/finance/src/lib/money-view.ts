// How a person likes amounts shown on the dashboard (owner, 25 Dec 2026): in rupees or another currency at the
// institution's own rate (fin.fx_rate: rupees for one unit), full or short, Indian (lakh, crore; 12,34,567) or
// international (million, billion; 1,234,567). Kept per browser in a cookie; the books never change.

export const VIEW_COOKIE = "fin_view";
export type MoneyView = { cur: string; full: boolean; intl: boolean };
export const DEFAULT_VIEW: MoneyView = { cur: "INR", full: true, intl: false };

export function readView(raw: string | undefined): MoneyView {
  try {
    const v = JSON.parse(raw ?? "") as Partial<MoneyView>;
    return { cur: typeof v.cur === "string" && /^[A-Z]{3}$/.test(v.cur) ? v.cur : "INR", full: v.full !== false, intl: v.intl === true };
  } catch { return DEFAULT_VIEW; }
}

const SYMBOL: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£", JPY: "¥", AUD: "A$", CAD: "C$", SGD: "S$" };
export const symbolOf = (cur: string) => SYMBOL[cur] ?? `${cur} `;

/** A formatter for one person's view. `rate` is rupees for one unit of `cur` (1 for rupees). */
export function makeMoney(view: MoneyView, rate: number) {
  const sym = symbolOf(view.cur);
  const conv = (n: number) => (view.cur === "INR" || !rate ? n : n / rate);
  const locale = view.intl ? "en-US" : "en-IN";
  const whole = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(n);
  const short = (n: number) => {
    const a = Math.abs(n);
    const steps: [number, string][] = view.intl ? [[1e9, "B"], [1e6, "M"], [1e3, "K"]] : [[1e7, " Cr"], [1e5, " L"], [1e3, "K"]];
    for (const [d, s] of steps) if (a >= d) return `${+(n / d).toFixed(a / d >= 100 ? 0 : 1)}${s}`;
    return whole(n);
  };
  const sign = (n: number, body: string) => (n < 0 ? `−${sym}${body.replace("-", "")}` : `${sym}${body}`);
  return {
    /** As the person chose: full or short. */
    fig: (n: number) => { const v = conv(n); return sign(v, view.full ? whole(Math.abs(v)) : short(Math.abs(v))); },
    /** Always short: graph axes and small labels. */
    tiny: (n: number) => { const v = conv(n); return sign(v, short(Math.abs(v))); },
    cur: view.cur,
  };
}
