import type { NextRequest } from "next/server";
import { invitePage } from "@/app/api/drive/invite/html";

const REASONS: Record<string, string> = {
  cancelled: "Access was not allowed, so OneDrive was not connected.",
  expired: "The invite expired or was already used. Ask for a new invite.",
  no_drive_permission: "The OneDrive permission was not given. Open the invite again and allow access.",
  no_offline: "Microsoft did not give lasting access. Open the invite again and allow access.",
  not_set_up: "OneDrive is not set up yet. Please try again later.",
  not_allowed: "The person who sent this invite no longer works at the institution. Ask for a new invite.",
};

// Where someone who opened a OneDrive invite lands after Microsoft (they are not signed in to CampusTwin).
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  if (p.get("onedrive") === "connected") return invitePage("OneDrive is connected", "Thank you. Homework files will now be kept in the CampusTwin folder in this OneDrive. You can close this page.");
  return invitePage("OneDrive was not connected", REASONS[p.get("reason") ?? ""] ?? "Something went wrong with Microsoft. Please open the invite again. Some organisations need their IT admin to allow CampusTwin once.", undefined, 400);
}
