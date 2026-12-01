// Signing helpers shared in spirit with apps/desk/src/lib/mail/thread.ts (same formulas, tested with a
// shared vector in test/run.mjs). WebCrypto only.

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

// Signed call from the Worker to the Desk app: HMAC over "<timestamp>.<body>".
export async function signCall(secret: string, body: string, ts = Math.floor(Date.now() / 1000)) {
  return { ts: String(ts), sig: await hmacHex(secret, `${ts}.${body}`) };
}

// Reply address token. Lowercase hex only (mail systems lowercase local parts and cap them at 64):
//   reply+<ticket id in hex>x<first 16 hex of HMAC("reply:<ticket id>")>
export async function mintReplyToken(secret: string, ticketId: number | string): Promise<string> {
  const id = BigInt(ticketId);
  return `${id.toString(16)}x${(await hmacHex(secret, `reply:${id}`)).slice(0, 16)}`;
}

// Returns the ticket id when the token is genuine, otherwise null.
export async function verifyReplyToken(secret: string, token: string): Promise<string | null> {
  const m = /^([0-9a-f]{1,15})x([0-9a-f]{16})$/.exec(token.toLowerCase());
  if (!m) return null;
  const id = BigInt("0x" + m[1]);
  const good = (await hmacHex(secret, `reply:${id}`)).slice(0, 16);
  return safeEqual(good, m[2]) ? id.toString() : null;
}
