// "Continue with Zoho": the whole handshake runs on CampusTwin's main address (src/app/auth/zoho), which sends the person back here signed in.
// Shown only where the build says so, and only on our own addresses (Zoho knows no other).
import { headers } from "next/headers";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
export const ZOHO_ERRORS: Record<string, string> = {
  zoho_off: "Zoho sign-in is not available here yet. Sign in another way.",
  zoho_failed: "Zoho sign-in did not work. Try again.",
  zoho_cancelled: "Zoho sign-in was cancelled.",
  zoho_expired: "That sign-in took too long. Try again.",
  zoho_unverified: "Zoho did not confirm this account's email. Confirm it in Zoho, or sign in another way.",
  zoho_not_registered: "This Zoho account is not added yet. Ask your administrator to add your email.",
};
/** Where the button goes, or null when Zoho is not offered here. */
export async function zohoHref(next: string): Promise<string | null> {
  if (process.env.ZOHO_SIGNIN !== "1") return null;
  const host = ((await headers()).get("host") ?? "").split(":")[0].toLowerCase();
  if (!host.endsWith("." + BASE)) return null;
  return `https://${BASE}/auth/zoho/start?app=${encodeURIComponent(host.slice(0, -BASE.length - 1))}&next=${encodeURIComponent(next)}`;
}
export function ZohoMark() {
  const tile = (x: number, w: number, deg: number, fill: string, ch: string) => (
    <g transform={`rotate(${deg} ${x + w / 2} 14)`}><rect x={x} y="4" width={w} height="20" rx="3" fill={fill} />
      <text x={x + w / 2} y="19" fontFamily="Arial Black, Arial" fontWeight="900" fontSize="12" fill="#fff" textAnchor="middle">{ch}</text></g>
  );
  return <svg width="34" height="14" viewBox="0 0 68 28" aria-hidden>{tile(1, 16, -8, "#E42527", "Z")}{tile(18, 16, 6, "#089949", "O")}{tile(35, 16, -6, "#226DB4", "H")}{tile(52, 15, 8, "#F9B21D", "O")}</svg>;
}
