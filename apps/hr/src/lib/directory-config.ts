import "server-only";

// The directory sync stays OFF until the owner of Eternity has registered the apps and set these environment values
// (see the list in the 0310 hand-over). Nothing else in the product depends on it.
export type Provider = "google" | "microsoft";

export const directoryOn = () => process.env.HR_DIRECTORY_SYNC === "1";

export function providerConfig(p: Provider): { id: string; secret: string } | null {
  const id = p === "google" ? process.env.HR_DIR_GOOGLE_CLIENT_ID : process.env.HR_DIR_MS_CLIENT_ID;
  const secret = p === "google" ? process.env.HR_DIR_GOOGLE_CLIENT_SECRET : process.env.HR_DIR_MS_CLIENT_SECRET;
  return directoryOn() && id && secret ? { id, secret } : null;
}

// One fixed return address for every organisation's subdomain, as the sign-in does: https://<this host>/api/directory/callback
export const redirectBase = () => (process.env.HR_DIR_REDIRECT_BASE ?? "").replace(/\/+$/, "");
export const redirectUri = () => `${redirectBase()}/api/directory/callback`;
