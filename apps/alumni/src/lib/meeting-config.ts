import "server-only";

// Event links through Google Meet / Microsoft Teams stay OFF until Eternity has registered the OAuth apps and set these environment values
// (ALUM_MEET=1 for Google, ALUM_TEAMS_MEET=1 for Microsoft, plus the client id and secret of each app). A pasted Zoom or any https link
// never needs any of this.
export type MeetKind = "google" | "microsoft";

export const meetOn = (p: MeetKind) => (p === "google" ? process.env.ALUM_MEET === "1" : process.env.ALUM_TEAMS_MEET === "1");

export function meetConfig(p: MeetKind): { id: string; secret: string } | null {
  const id = p === "google" ? process.env.ALUM_MEET_GOOGLE_CLIENT_ID : process.env.ALUM_MEET_MS_CLIENT_ID;
  const secret = p === "google" ? process.env.ALUM_MEET_GOOGLE_CLIENT_SECRET : process.env.ALUM_MEET_MS_CLIENT_SECRET;
  return meetOn(p) && id && secret ? { id, secret } : null;
}

export const meetRedirectUri = (origin: string) => `${origin.replace(/\/+$/, "")}/api/meetings/callback`;
