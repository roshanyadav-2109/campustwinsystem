import "server-only";
import { redirectBase } from "./directory-config";

// Video links through Google Meet / Microsoft Teams stay OFF until the owner of Eternity has registered the OAuth apps and set these
// environment values. They reuse the directory-sync app registrations (same Google project and Entra app: add the scope and the
// redirect address); HR_MEET_* values override that when separate apps are wanted. "Own link" never needs any of this.
export type MeetKind = "google" | "microsoft";

export const meetOn = (p: MeetKind) => (p === "google" ? process.env.HR_MEET === "1" : process.env.HR_TEAMS_MEET === "1");

export function meetConfig(p: MeetKind): { id: string; secret: string } | null {
  const id = p === "google" ? (process.env.HR_MEET_GOOGLE_CLIENT_ID || process.env.HR_DIR_GOOGLE_CLIENT_ID) : (process.env.HR_MEET_MS_CLIENT_ID || process.env.HR_DIR_MS_CLIENT_ID);
  const secret = p === "google" ? (process.env.HR_MEET_GOOGLE_CLIENT_SECRET || process.env.HR_DIR_GOOGLE_CLIENT_SECRET) : (process.env.HR_MEET_MS_CLIENT_SECRET || process.env.HR_DIR_MS_CLIENT_SECRET);
  return meetOn(p) && id && secret ? { id, secret } : null;
}

// One fixed return address for every organisation's subdomain: https://<this host>/api/meetings/callback
export const meetRedirectUri = () => `${redirectBase()}/api/meetings/callback`;
