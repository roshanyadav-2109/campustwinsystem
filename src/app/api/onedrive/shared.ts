// Small pieces shared by the OneDrive connect routes.
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

/** On a campus subdomain the handshake finishes on the apex, so Microsoft needs one redirect address for every institution. */
export function callbackOrigin(host: string, own: string): string {
  const h = host.split(":")[0].toLowerCase();
  return h !== BASE && h.endsWith("." + BASE) ? `https://${BASE}` : own;
}

/** Only our own hosts are trusted to be sent back to. */
export function trusted(origin: string | undefined, fallback: string): string {
  try {
    const u = new URL(origin ?? "");
    const h = u.hostname.toLowerCase();
    if (h === BASE || h.endsWith("." + BASE) || u.origin === fallback) return u.origin;
  } catch { /* ignore */ }
  return fallback;
}

/** Did the person allow the app-folder permission? (Microsoft answers with short or full scope names.) */
export const grantedAppFolder = (scope: string) => scope.toLowerCase().split(/\s+/).some((s) => s.endsWith("files.readwrite.appfolder"));
