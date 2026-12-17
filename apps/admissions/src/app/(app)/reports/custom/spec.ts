// A report spec travels in the address as base64url JSON (?s=...), so a built report can be opened, shared with a colleague and saved.
export type Spec = { dataset: string; columns?: string[]; filters?: { col: string; op: string; value?: string }[]; from?: string; to?: string; group_by?: string; measure?: string };
export type Col = { sql?: string; type: "t" | "n" | "d"; label: string };
export type Result = { grouped: boolean; columns: { key: string; label: string; type: string }[]; rows: Record<string, unknown>[] };
export const DATASETS: [string, string][] = [["enquiries", "Enquiries"], ["applications", "Applications"], ["offers", "Offers"], ["admits", "Admissions"], ["payments", "Fee payments"]];
export const FILTER_OPS: [string, string][] = [["eq", "is"], ["neq", "is not"], ["in", "is one of (commas)"], ["contains", "contains"], ["gt", "more than / after"], ["lt", "less than / before"], ["filled", "is filled in"], ["empty", "is empty"]];

export function encodeSpec(s: Spec): string {
  const b = typeof Buffer !== "undefined" ? Buffer.from(JSON.stringify(s), "utf8").toString("base64") : btoa(unescape(encodeURIComponent(JSON.stringify(s))));
  return b.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function decodeSpec(v: string | undefined | null): Spec | null {
  if (!v || v.length > 6000 || !/^[A-Za-z0-9_-]+$/.test(v)) return null;
  try {
    const j = JSON.parse(Buffer.from(v.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    return j && typeof j === "object" && typeof j.dataset === "string" ? (j as Spec) : null;
  } catch { return null; }
}
