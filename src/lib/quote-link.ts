import "server-only";
import { cookies, headers } from "next/headers";
import { HOST_SUFFIX } from "@/lib/host-slug";
import { sandboxReady } from "@/lib/sandbox";

// The customer's quote page (migration 1003): console<suffix>.campustwin.org/q/<token>. The link is the first key; the proof
// that the person holds one of the quote's emails (a one-time code, or Google) is the second, kept in an httpOnly cookie
// "<token>.<secret>" for 12 hours. Nothing about the quote shows before both.
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
export const QP_COOKIE = "ct_qp";
export const TOKEN_RE = /^[a-f0-9]{48}$/;

export const quoteUrl = (token: string) => `https://console${HOST_SUFFIX}.${BASE}/q/${token}`;

/** The proof secret this browser holds for this link, if any. */
export async function proofFor(token: string): Promise<string | null> {
  const v = (await cookies()).get(QP_COOKIE)?.value ?? "";
  const [t, s] = v.split(".");
  return t === token && /^[a-f0-9]{48}$/.test(s ?? "") ? s : null;
}
// The one-time-code step (owner, 13 Dec: no personal data in addresses): the email the code was sent for, and the demo's
// on-screen code, ride in a short httpOnly cookie for this link instead of the address bar.
export const QC_COOKIE = "ct_qc";
export const codeCookie = (token: string, email: string, demo: string | null) => ({
  name: QC_COOKIE, value: encodeURIComponent(JSON.stringify({ t: token, e: email, d: demo })), httpOnly: true, secure: true,
  sameSite: "lax" as const, path: "/q", maxAge: 15 * 60 });
/** The email (and demo code) of a code sent for this link in this browser, if any. */
export async function codePending(token: string): Promise<{ email: string; demo: string | null } | null> {
  const v = (await cookies()).get(QC_COOKIE)?.value;
  if (!v) return null;
  try {
    const x = JSON.parse(decodeURIComponent(v)) as { t?: string; e?: string; d?: string | null };
    return x.t === token && typeof x.e === "string" && x.e ? { email: x.e, demo: typeof x.d === "string" ? x.d : null } : null;
  } catch { return null; }
}
export const proofCookie = (token: string, secret: string) => ({ name: QP_COOKIE, value: `${token}.${secret}`, httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: 12 * 3600 });

export async function requestInfo(): Promise<{ ip: string | null; ua: string | null }> {
  const h = await headers();
  return { ip: h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, ua: h.get("user-agent")?.slice(0, 300) ?? null };
}

/** Online payment for our own invoices: Razorpay on OUR company account (Worker secrets BILLING_RAZORPAY_KEY_ID / _KEY_SECRET);
 *  without keys, the built-in test gateway in the demo only; on live, no online option. */
export async function onlineProvider(): Promise<"razorpay" | "test" | null> {
  if (process.env.BILLING_RAZORPAY_KEY_ID && process.env.BILLING_RAZORPAY_KEY_SECRET) return "razorpay";
  return (await sandboxReady()) ? "test" : null;
}
export const razorpayCompanyKeys = () => {
  const key_id = process.env.BILLING_RAZORPAY_KEY_ID ?? "", key_secret = process.env.BILLING_RAZORPAY_KEY_SECRET ?? "";
  return key_id && key_secret ? { key_id, key_secret, webhook_secret: process.env.BILLING_RAZORPAY_WEBHOOK_SECRET } : null;
};

/** How a one-time code reaches the customer. No email sender is set up for CampusTwin yet, so: shown on screen in the demo
 *  (no real person there), and not offered on live (Google sign-in proves the email instead). */
export async function codeDelivery(): Promise<"screen" | null> {
  return (await sandboxReady()) ? "screen" : null;
}
