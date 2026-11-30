import { finService } from "@/lib/bank/service";
import { verifySignature } from "@/lib/bank/razorpay";

// Razorpay webhook for ONE organisation's own account. Signed with that organisation's webhook secret (kept in Vault); a request
// with a wrong or missing signature changes nothing. Safe to repeat: the event id is unique. Needs "/api/bank/razorpay" in the
// proxy's public list (package A owns proxy.ts) because Razorpay is not signed in.
export const dynamic = "force-dynamic";
const STATUS: Record<string, string> = { "payment_link.paid": "paid", "payment_link.partially_paid": "partially_paid", "payment_link.expired": "expired", "payment_link.cancelled": "cancelled" };

export async function POST(request: Request, { params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(org)) return new Response("Not found", { status: 404 });
  if (Number(request.headers.get("content-length") ?? "0") > 100_000) return new Response("Too large", { status: 413 });
  const raw = await request.text();
  if (raw.length > 100_000) return new Response("Too large", { status: 413 });
  const db = finService();
  const { data: c } = await db.rpc("gateway_svc_creds", { p_org: org });
  const secret = c?.secrets?.webhook_secret as string | undefined;
  if (!c || !c.enabled || !secret) return new Response("Not found", { status: 404 });
  if (!(await verifySignature(raw, request.headers.get("x-razorpay-signature"), secret))) return new Response("Bad signature", { status: 401 });
  let body: { event?: string; created_at?: number; payload?: { payment_link?: { entity?: { id?: string; status?: string; amount_paid?: number } }; payment?: { entity?: { id?: string } } } };
  try { body = JSON.parse(raw); } catch { return new Response("Bad request", { status: 400 }); }
  const status = STATUS[body.event ?? ""];
  const link = body.payload?.payment_link?.entity;
  if (!status || !link?.id) return new Response("ok", { status: 200 });   // other events are acknowledged and ignored
  // the de-duplication key comes from the signed body (event, link, amount, time), never from a header the sender could vary
  const eventId = `${body.event}:${link.id}:${link.amount_paid ?? 0}:${link.status ?? ""}:${body.created_at ?? 0}`;
  const { error } = await db.rpc("gateway_svc_event", {
    p_org: org, p_event_id: eventId, p_event: body.event, p_rzp_id: link.id, p_status: status, p_paid_paise: Number(link.amount_paid ?? 0), p_payment_id: body.payload?.payment?.entity?.id ?? null,
  });
  if (error) return new Response("Try again", { status: 500 });   // Razorpay retries
  return new Response("ok", { status: 200 });
}
