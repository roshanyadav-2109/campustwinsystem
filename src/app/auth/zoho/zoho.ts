// "Continue with Zoho": one Zoho app (registered in India) for every CampusTwin address and Eternity product.
// Zoho keeps accounts in several countries: the person is sent back with the accounts server that holds theirs, and the code is
// swapped there. Only Zoho's own servers are ever contacted, whatever the return address says.
export const ZOHO_HOME = "https://accounts.zoho.in";
export const ZOHO_SERVERS = [
  ZOHO_HOME, "https://accounts.zoho.com", "https://accounts.zoho.eu", "https://accounts.zoho.com.au", "https://accounts.zoho.jp",
  "https://accounts.zoho.uk", "https://accounts.zoho.sa", "https://accounts.zohocloud.ca",
];
export const zohoServer = (asked: string | null): string | null => (!asked ? ZOHO_HOME : ZOHO_SERVERS.find((s) => s === asked.replace(/\/+$/, "").toLowerCase()) ?? null);

export type ZohoClaims = { iss?: string; aud?: string | string[]; exp?: number; nonce?: string; email?: string; email_verified?: boolean | string; name?: string; first_name?: string; last_name?: string };

/** The proven email in Zoho's ID token, or why it can't be used. The token came straight from Zoho over TLS in exchange for our secret. */
export function zohoEmail(c: ZohoClaims | null, clientId: string, nonce: string, now = Date.now()): { email: string; name?: string } | { why: "failed" | "unverified"; detail: string } {
  if (!c || !clientId) return { why: "failed", detail: "no claims" };
  const iss = String(c.iss ?? "").replace(/^https:\/\//, "").replace(/\/+$/, "");
  if (!ZOHO_SERVERS.some((s) => s === `https://${iss}`)) return { why: "failed", detail: "issuer" };
  if (Array.isArray(c.aud) ? c.aud.length !== 1 || c.aud[0] !== clientId : c.aud !== clientId) return { why: "failed", detail: "audience" };
  if (typeof c.exp !== "number" || c.exp * 1000 < now - 60_000) return { why: "failed", detail: "out of date" };
  // Zoho may leave the nonce out; one that is there must be ours
  if (c.nonce !== undefined && c.nonce !== nonce) return { why: "failed", detail: "nonce" };
  const email = c.email?.trim().toLowerCase();
  if (!email || !(c.email_verified === true || c.email_verified === "true")) return { why: "unverified", detail: `email=${!!email}` };
  return { email, name: c.name?.trim() || [c.first_name, c.last_name].filter(Boolean).join(" ").trim() || undefined };
}
