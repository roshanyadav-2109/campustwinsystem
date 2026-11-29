import type { NextRequest } from "next/server";
import { invitePage } from "../html";

const REASONS: Record<string, string> = {
  cancelled: "Access was not allowed, so Google Drive was not connected.",
  expired: "The invite expired or was already used. Ask for a new invite.",
  no_drive_permission: "The Google Drive permission was not ticked. Open the invite again and tick it.",
  no_offline: "Google did not give lasting access. Open the invite again and allow access.",
  not_set_up: "Google Drive is not set up yet. Please try again later.",
  not_allowed: "The person who sent this invite no longer works at the institution. Ask for a new invite.",
};

// Where someone who opened a Drive invite lands after Google (they are not signed in to CampusTwin).
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  if (p.get("drive") === "connected") return invitePage("Google Drive is connected", "Thank you. Homework files will now be kept in the CampusTwin folder in this Google Drive. You can close this page.");
  return invitePage("Google Drive was not connected", REASONS[p.get("reason") ?? ""] ?? "Something went wrong with Google. Please open the invite again.", undefined, 400);
}
