import type { NextRequest } from "next/server";
import { handlePush } from "@/lib/feed-request";

// Calls from a telephony provider (IVR, missed-call number, cloud calling): POST JSON; the feed is the key in the address (adm.call_event, 1047).
export async function POST(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  return handlePush(req, (await params).key, "call_event");
}
