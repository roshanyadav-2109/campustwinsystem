// Threading helpers: reply tokens, reference tags in subjects, signed calls from the mail Worker.
// The token formulas are identical to apps/desk-mail/src/sign.ts (a shared test vector proves it).
// No server-only import so tests can run this file directly.

const enc = new TextEncoder();

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function mintReplyToken(secret: string, ticketId: number | string): Promise<string> {
  const id = BigInt(ticketId);
  return `${id.toString(16)}x${(await hmacHex(secret, `reply:${id}`)).slice(0, 16)}`;
}

export async function verifyReplyToken(secret: string, token: string): Promise<string | null> {
  const m = /^([0-9a-f]{1,15})x([0-9a-f]{16})$/.exec(token.toLowerCase());
  if (!m) return null;
  const id = BigInt("0x" + m[1]);
  const good = (await hmacHex(secret, `reply:${id}`)).slice(0, 16);
  return safeEqual(good, m[2]) ? id.toString() : null;
}

export const replyAddress = async (secret: string, ticketId: number | string, domain = "mail.campustwin.org") =>
  `reply+${await mintReplyToken(secret, ticketId)}@${domain}`;

// Request signed by the Worker: HMAC over "<ts>.<body>", five-minute window.
export async function verifyCall(secret: string, body: string, ts: string | null, sig: string | null, nowSec = Math.floor(Date.now() / 1000)): Promise<boolean> {
  if (!secret || !ts || !sig || !/^\d{9,12}$/.test(ts)) return false;
  if (Math.abs(nowSec - Number(ts)) > 300) return false;
  return safeEqual(await hmacHex(secret, `${ts}.${body}`), sig.toLowerCase());
}

// Reference such as MIT-26-0048213 (prefix, year, six digits and a check digit), found in a subject.
const REF_RE = /\b([A-Za-z]{2,6})-?(\d{2})-?(\d{7})\b/;
export function refFromSubject(subject: string): string | null {
  const m = REF_RE.exec(subject || "");
  return m ? `${m[1].toUpperCase()}-${m[2]}-${m[3]}` : null;
}

export const tagSubject = (ref: string, subject: string) =>
  subject.includes(`[${ref}]`) ? subject : `[${ref}] ${subject.replace(/^((re|fw|fwd):\s*)+/i, "").trim()}`.slice(0, 250);
