import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { purgeDueFiles } from "@/lib/files/retention";

// Deletes homework files whose time is up under the institution's rule (after 14 days' notice) and uploads that
// were never finished. Called once a day by the database (pg_cron + pg_net, 0236) with the dispatch key; never by
// a browser.
export async function POST(request: NextRequest) {
  const key = process.env.NOTIFY_DISPATCH_KEY ?? "";
  const given = request.headers.get("x-dispatch-key") ?? "";
  const a = Buffer.from(given), b = Buffer.from(key);
  if (!(b.length >= 32 && a.length === b.length && timingSafeEqual(a, b))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  try {
    return NextResponse.json(await purgeDueFiles());
  } catch {
    return NextResponse.json({ error: "could not delete" }, { status: 500 });
  }
}
