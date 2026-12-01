import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleMeritto } from "@/lib/meritto";

// Meritto "Data Connect" posts confirmed students here. The link's token is the only thing that
// identifies the institution; the header chosen in Settings, Meritto is checked too when one is set.
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const headers: Record<string, string> = {};
  request.headers.forEach((v, k) => { if (headers_ok(k)) headers[k.toLowerCase()] = v.slice(0, 200); });
  const reply = await handleMeritto(token, headers, Number(request.headers.get("content-length") ?? 0), () => request.text(),
    async (t, h, body) => (await createAdminClient().rpc("meritto_ingest_h" as never, { p_token: t, p_headers: h, p_body: body } as never)) as never);
  return NextResponse.json(reply.body, { status: reply.status });
}
// only the headers a shared secret could travel in; browsers' and the platform's own headers stay out
const SKIP = /^(cookie|host|user-agent|accept|content-|cf-|x-forwarded|x-real|sec-|connection|accept-|via|cdn-|x-vercel|x-middleware|x-nextjs|rsc|next-)/i;
function headers_ok(name: string) { return !SKIP.test(name); }
