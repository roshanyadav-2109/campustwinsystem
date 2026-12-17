import "server-only";
import { cookies } from "next/headers";

// The partner portal (1058): agents and consultants have no Eternity login; a session is a random token (one-time email code, or an access
// link the admissions head made), kept in an httpOnly cookie scoped to /partner/<code>. The database keeps only its SHA-256.
const COOKIE = "adm_partner";
export async function partnerToken(): Promise<string | null> {
  const v = (await cookies()).get(COOKIE)?.value ?? "";
  return /^[0-9a-f]{64}$/.test(v) ? v : null;
}
export async function setPartnerToken(code: string, token: string | null) {
  const jar = await cookies();
  jar.set(COOKIE, token ?? "", { httpOnly: true, secure: true, sameSite: "lax", path: `/partner/${code}`, maxAge: token ? 7 * 86400 : 0 });
}
