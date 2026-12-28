import { notFound, redirect } from "next/navigation";
import { CODE_RE, portalRpc, portalToken, type PortalPublic } from "@/lib/portal";
import { razorpayApi, razorpayKeys } from "@/lib/razorpay";
import { bigGhost, PortalFrame } from "../../../portal-frame";
import { Section } from "@/components/ui";
import { RazorpayCheckout } from "./checkout";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pay the application fee", robots: { index: false } };

type Order = {
  status: string; amount: number; currency: string; provider: string; mode: string; provider_order_id: string | null; config: unknown; secret: string | null;
  payer_name: string | null; payer_email: string | null; payer_phone: string | null; application_id: number; institution: string | null; public_id: string; expires_at: string;
};
const SOON = "Online payment is being set up at your institution. Please pay at the admissions office for now.";

export default async function RazorpayPay({ params }: { params: Promise<{ code: string; publicId: string }> }) {
  const { code, publicId } = await params;
  if (!CODE_RE.test(code) || !/^[a-f0-9]{24}$/.test(publicId)) notFound();
  const token = await portalToken();
  if (!token) redirect(`/apply/${code}`);
  const [{ data: pub }, { data: order }, { data: me }] = await Promise.all([
    portalRpc<PortalPublic>("portal_public", { p_code: code }),
    portalRpc<Order>("pay_order", { p_public_id: publicId }),
    portalRpc<{ applications: { id: number; form_id: number }[] }>("portal_me", { p_code: code, p_token: token }),
  ]);
  const mine = me?.applications.find((a) => a.id === order?.application_id);
  if (!pub || !order || !mine || order.provider !== "razorpay") notFound();
  const back = `/apply/${code}/form/${mine.form_id}`;
  const frame = (body: React.ReactNode) => (
    <PortalFrame name={pub.name} title="Application fee"><Section><div className="space-y-4 text-center">{body}</div></Section></PortalFrame>
  );
  if (order.status !== "created") return frame(<><p className="text-[15px]">{order.status === "paid" ? "This fee is already paid." : "This payment is not open. Go back and start again."}</p><a href={back} className={bigGhost}>Back to your application</a></>);

  const keys = razorpayKeys(order);
  if (!keys || (order.mode === "test") !== keys.key_id.startsWith("rzp_test_")) return frame(<><p className="text-[15px]">{SOON}</p><a href={back} className={bigGhost}>Back</a></>);
  let orderId = order.provider_order_id;
  if (!orderId) {
    const r = await razorpayApi<{ id: string }>(keys, "/orders", { method: "POST", body: {
      amount: Math.round(Number(order.amount) * 100), currency: order.currency || "INR", receipt: order.public_id.slice(0, 40),
      notes: { public_id: order.public_id, institution: (order.institution ?? "").slice(0, 200) },
    } });
    if (!r.ok) return frame(<><p className="text-[15px]">{r.status === 401 ? SOON : "The payment could not be started. Please try again."}</p><a href={back} className={bigGhost}>Back</a></>);
    orderId = r.data.id;
    const set = await portalRpc("pay_set_ref", { p_public_id: publicId, p_provider_order_id: orderId });
    if (set.error) return frame(<><p className="text-[15px]">The payment could not be started. Please try again.</p><a href={back} className={bigGhost}>Back</a></>);
  }
  return frame(
    <>
      <div><p className="text-[34px] font-semibold tracking-[-0.02em] tabular-nums">₹{Number(order.amount).toLocaleString("en-IN")}</p><p className="text-[13.5px] text-cx-muted">to {order.institution ?? pub.name}</p></div>
      <div>
        <RazorpayCheckout action={`/apply/${code}/pay/razorpay/${publicId}/done`} keyId={keys.key_id} orderId={orderId} amountPaise={Math.round(Number(order.amount) * 100)}
          name={order.institution ?? pub.name} description="Application fee" prefill={{ name: order.payer_name ?? undefined, email: order.payer_email ?? undefined, contact: order.payer_phone ?? undefined }} back={back} />
      </div>
    </>,
  );
}
