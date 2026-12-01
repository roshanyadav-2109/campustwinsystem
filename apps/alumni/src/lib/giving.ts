import { friendly } from "@/lib/format";

// Small helpers shared by the giving screens (package D).
export const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export const intOrNull = (s: string) => (s && /^\d+$/.test(s) ? Number(s) : null);
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
export const emailOk = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
export const panOk = (s: string) => /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(s);

/** An amount typed by a person: rupees and paise, no more than two decimals. null when it is not one. */
export function parseAmount(s: string): number | null {
  const t = s.replace(/[,\s₹]/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 ? n : null;
}

// What the database raised, in words a person can act on.
export function giveError(message: string | undefined | null): string {
  if (!message) return "Something went wrong. Please try again.";
  if (/slug/.test(message) && /unique|duplicate/.test(message)) return "That page address is already used by another campaign.";
  if (/campaign_slug/.test(message)) return "That page address is already used by another campaign.";
  if (/issuing_entity_org_id_receipt_prefix_key/.test(message)) return "Another issuing entity already uses that receipt prefix.";
  return friendly(message);
}

export const PAYMENT_STATE: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "off" }> = {
  ok: { label: "Matched", tone: "ok" }, review: { label: "Needs review", tone: "bad" }, paid_no_donation: { label: "Paid, no donation", tone: "bad" },
  refunded: { label: "Refunded", tone: "warn" }, abandoned: { label: "Not completed", tone: "off" }, failed: { label: "Failed", tone: "bad" },
};

export const FREQ_LABEL: Record<string, string> = { once: "One payment", monthly: "Monthly", quarterly: "Every 3 months", yearly: "Yearly" };

/** CSV cell safe for spreadsheets: quoted, leading formula characters neutralised. */
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

export function slugify(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "campaign";
}

export const currentFy = () => {
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
  const y = ist.getUTCFullYear(), m = ist.getUTCMonth() + 1;
  return m >= 4 ? y : y - 1;
};
export const fyLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;

/** Today (IST) plus n days as YYYY-MM-DD; negative n goes back. */
export function dayOffset(n: number): string {
  return new Date(new Date().getTime() + 5.5 * 3600 * 1000 + n * 86400000).toISOString().slice(0, 10);
}
