// Offers and internships (package D): labels, the CTC breakup parts, and form parsing. The database functions decide everything.

export const OFFER_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "off" }> = {
  issued: { label: "Waiting for the student", tone: "warn" },
  accepted: { label: "Accepted", tone: "ok" },
  joined: { label: "Joined", tone: "ok" },
  declined: { label: "Declined", tone: "off" },
  expired: { label: "Expired", tone: "off" },
  revoked: { label: "Revoked", tone: "bad" },
  reneged: { label: "Did not join", tone: "bad" },
  released: { label: "Released for a better offer", tone: "off" },
};
export const OFFER_KIND: Record<string, string> = { offer: "Job offer", ppo: "Pre-placement offer", internship: "Internship" };
export const INTERN_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "off" }> = {
  ongoing: { label: "Ongoing", tone: "warn" }, completed: { label: "Completed", tone: "ok" }, terminated: { label: "Ended early", tone: "bad" },
};

// CTC breakup parts (annual, Rs). "benefits" is text.
export const BREAKUP: [string, string][] = [
  ["fixed", "Fixed pay"], ["variable", "Variable / bonus"], ["joining_bonus", "Joining bonus"], ["retention_bonus", "Retention bonus"],
  ["stock", "Stock (yearly value)"], ["relocation", "Relocation"], ["other", "Other"],
];

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export const money = (v: string): number | null | typeof NaN => {
  const t = v.replace(/[,\s]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};
export const isoDate = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

// Reads the breakup inputs (b_fixed, b_variable ...) and b_benefits.
export function breakupFromForm(f: FormData): { breakup?: Record<string, number | string>; error?: string } {
  const out: Record<string, number | string> = {};
  for (const [k, label] of BREAKUP) {
    const n = money(s(f, `b_${k}`));
    if (Number.isNaN(n)) return { error: `${label}: enter an amount.` };
    if (n !== null) out[k] = n;
  }
  const ben = s(f, "b_benefits");
  if (ben.length > 500) return { error: "Benefits: at most 500 characters." };
  if (ben) out.benefits = ben;
  return { breakup: out };
}

export const lpa = (n: number | string | null | undefined) => {
  if (n == null || n === "") return "-";
  const v = Number(n);
  return v >= 100000 ? `${(v / 100000).toFixed(2).replace(/\.?0+$/, "")} LPA` : `₹${v.toLocaleString("en-IN")}`;
};
