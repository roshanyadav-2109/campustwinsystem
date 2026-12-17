import type { NextRequest } from "next/server";
import { handlePush } from "@/lib/feed-request";

// Lead feeds (Meritto, aggregators, ad lead forms, landing pages): POST JSON; the feed is the key in the address (adm.feed_ingest, 1047).
export async function POST(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  return handlePush(req, (await params).key, "feed_ingest");
}
