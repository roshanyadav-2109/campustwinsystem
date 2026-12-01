import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/service";
import { verifyCall } from "@/lib/mail/thread";
import { drainOutbox } from "@/lib/mail/drain";

// The one door for the eternity-desk-mail Worker. Every call is signed (HMAC over "<timestamp>.<body>", five-minute
// window) with the secret DESK_MAIL_HMAC that only the Worker and this app hold. The body is capped. The Worker
// has no database key: this route calls the service-only SQL functions.
//   op "resolve"  is this address one of ours? (SMTP-time accept or reject)
//   op "ingest"   a parsed message: ticket, thread, hold or ignore (desk.mail_ingest decides)
//   op "drain"    send queued outbox mail (the Worker's cron, every five minutes)
//   op "raw_due" / "raw_done"  raw .eml copies past their keep period (the Worker deletes them from the bucket)
/* eslint-disable @typescript-eslint/no-explicit-any */
export const dynamic = "force-dynamic";
const MAX_BODY = 600_000;

export async function POST(req: Request) {
  const secret = process.env.DESK_MAIL_HMAC ?? "";
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_BODY) return NextResponse.json({ ok: false }, { status: 413 });
  const body = await req.text();
  if (body.length > MAX_BODY) return NextResponse.json({ ok: false }, { status: 413 });
  if (!(await verifyCall(secret, body, req.headers.get("x-desk-mail-ts"), req.headers.get("x-desk-mail-sig")))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let j: any;
  try { j = JSON.parse(body); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  const sb = serviceClient("desk") as any;
  try {
    switch (j.op) {
      case "resolve": {
        const { data, error } = await sb.rpc("mail_resolve", { p_local: String(j.local ?? "").slice(0, 80) });
        if (error) return NextResponse.json({ ok: false }, { status: 500 });
        return NextResponse.json({ ok: !!data?.ok });
      }
      case "ingest": {
        const { op: _op, ...payload } = j;
        const { data, error } = await sb.rpc("mail_ingest", { p: payload });
        if (error) return NextResponse.json({ ok: false }, { status: 500 });
        return NextResponse.json({ ok: !!data?.ok, disposition: data?.disposition ?? null });
      }
      case "drain": {
        return NextResponse.json({ ok: true, ...(await drainOutbox(10)) });
      }
      case "raw_due": {
        const { data, error } = await sb.rpc("mail_raw_due", { p_limit: 200 });
        if (error) return NextResponse.json({ ok: false }, { status: 500 });
        return NextResponse.json({ ok: true, rows: data ?? [] });
      }
      case "raw_done": {
        const ids = Array.isArray(j.ids) ? j.ids.filter((x: unknown) => Number.isInteger(x)).slice(0, 500) : [];
        const { error } = await sb.rpc("mail_raw_done", { p_ids: ids });
        return NextResponse.json({ ok: !error });
      }
      default:
        return NextResponse.json({ ok: false }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
