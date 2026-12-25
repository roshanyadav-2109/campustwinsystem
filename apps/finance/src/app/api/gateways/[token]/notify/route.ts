import { finService } from "@/lib/bank/service";
import { readNotice } from "@/lib/gateway-notice";
import { addToInbox, parseKeys } from "@/lib/gateway-sweep";

// The address an institution pastes into its payment gateway's webhook settings (1077): one per gateway, told apart by a secret
// token. Every successful payment the gateway reports is recorded, whether or not Eternity started it. The gateway's signature
// is checked with that institution's own keys; a repeated notice records nothing twice. A database error answers 500, so the
// gateway sends it again. Listed in the proxy's public paths: the gateway is not signed in.
export const dynamic = "force-dynamic";
type Hook = { gateway_id: number; provider: string; mode: string; config: Record<string, unknown>; secret: string | null };
const say = (text: string, status = 200) => new Response(text, { status });

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{48}$/.test(token)) return say("Not found", 404);
  if (Number(request.headers.get("content-length") ?? "0") > 100_000) return say("Too large", 413);
  const raw = await request.text();
  if (raw.length > 100_000) return say("Too large", 413);
  const db = finService();
  const { data, error } = await db.rpc("gateway_hook_svc", { p_token: token });
  if (error) return say("Try again", 500);
  const hook = ((data ?? []) as Hook[])[0];
  if (!hook) return say("Not found", 404);
  const mark = (kind: "notice" | "bad", note: string) => db.rpc("gateway_hook_mark", { p_gateway: hook.gateway_id, p_kind: kind, p_note: note });
  let notice;
  try { notice = await readNotice(hook.provider, { ...parseKeys(hook.config, hook.secret), mode: hook.mode }, raw, request.headers); }
  catch { await mark("bad", "A notice could not be read"); return say("Could not read the notice", 400); }
  if (!notice.ok) { await mark("bad", "A notice with a wrong signature was refused"); return say("Bad signature", 401); }
  try {
    if (notice.records.length) await addToInbox(hook.gateway_id, notice.records, "notice");
  } catch (e) {
    console.log("gateway notice not recorded", hook.gateway_id, e instanceof Error ? e.message.slice(0, 200) : "");
    return say("Try again", 500);
  }
  await mark("notice", notice.note);
  return say("ok");
}
