// Named devices (0298, 0299): every browser that signs in gets a device record the first time, and must be named in Operations
// (Operations logins are office and position logins, often shared). Safe to import from the proxy: Web Crypto only.
//
//   ct_dev   httpOnly cookie on .campustwin.org, 32 random bytes (base64url), 5 years. The database only ever sees its SHA-256.
//   ops_dv    httpOnly cookie "<session>.<device>.<sig>": this session's device is known and named (saves a database call per page).
//            Signed with the server key, bound to the session and the device, so it cannot be moved to another session.

export const DEVICE_COOKIE = "ct_dev";
export const DEVICE_OK_COOKIE = "ops_dv";
export const KEY_RE = /^[A-Za-z0-9_-]{43}$/;

const enc = new TextEncoder();
const b64url = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function newDeviceKey(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** Lowercase hex SHA-256 of the cookie value: what the database stores and what the x-campustwin-device header carries. */
export async function deviceHash(key: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(key)));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(data: string): Promise<string | null> {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return null;
  const k = await crypto.subtle.importKey("raw", enc.encode("eternity-device:" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}

export async function makeDeviceOk(sessionId: string, hash: string): Promise<string | null> {
  const body = `${sessionId}.${hash.slice(0, 16)}`;
  const sig = await hmac(body);
  return sig ? `${body}.${sig}` : null;
}

export async function deviceOkValid(v: string | undefined, sessionId: string, hash: string): Promise<boolean> {
  if (!v || !sessionId) return false;
  const i = v.lastIndexOf(".");
  const body = v.slice(0, i);
  if (body !== `${sessionId}.${hash.slice(0, 16)}`) return false;
  return (await hmac(body)) === v.slice(i + 1);
}

/** "Chrome", "Windows" from a user-agent string. */
export function parseUa(ua: string): { browser: string; os: string } {
  const browser = /edg\//i.test(ua) ? "Edge" : /opr\/|opera/i.test(ua) ? "Opera" : /samsungbrowser/i.test(ua) ? "Samsung Internet"
    : /chrome|crios/i.test(ua) ? "Chrome" : /firefox|fxios/i.test(ua) ? "Firefox" : /safari/i.test(ua) ? "Safari" : "Browser";
  const os = /android/i.test(ua) ? "Android" : /iphone|ipad|ios/i.test(ua) ? "iPhone/iPad" : /windows/i.test(ua) ? "Windows"
    : /mac os|macintosh/i.test(ua) ? "Mac" : /cros/i.test(ua) ? "ChromeOS" : /linux/i.test(ua) ? "Linux" : "Unknown";
  return { browser, os };
}

export const NAME_PATH = "/device-name";
