import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { CODE_RE, portalRpc, portalToken, type PortalPublic } from "@/lib/portal";
import { HOSTED } from "@/lib/payments/hosted-list";
import { keysOf } from "@/lib/payments/hosted";
import type { GatewayOrder } from "@/lib/payments/gateways";
import { PortalFrame } from "../../../portal-frame";
import { GoStep } from "./step";

export const dynamic = "force-dynamic";
export const metadata = { title: "Payment", robots: { index: false } };
const SOON = "Online payment is being set up at your institution. Please pay at the admissions office for now.";

// The institution's own gateway (PayU, Cashfree, Easebuzz, CCAvenue, HDFC SmartGateway; 1060): start the payment and send the payer on.
// The money goes to the institution's merchant account through Finance's order; the result is read back from the gateway (pay/back).
export default async function Go({ params }: { params: Promise<{ code: string; publicId: string }> }) {
  const { code, publicId } = await params;
  if (!CODE_RE.test(code) || !/^[a-f0-9]{24}$/.test(publicId)) notFound();
  const token = await portalToken();
  if (!token) redirect(`/apply/${code}`);
  const [{ data: pub }, { data: order }, { data: me }] = await Promise.all([
    portalRpc<PortalPublic>("portal_public", { p_code: code }),
    portalRpc<GatewayOrder & { application_id: number }>("pay_order", { p_public_id: publicId }),
    portalRpc<{ applications: { id: number; form_id: number }[] }>("portal_me", { p_code: code, p_token: token }),
  ]);
  const mine = me?.applications.find((a) => a.id === order?.application_id);
  const g = order ? HOSTED[order.provider] : undefined;
  if (!pub || !order || !mine || !g) notFound();
  const back = `/apply/${code}/form/${mine.form_id}`;
  const frame = (body: React.ReactNode) => <PortalFrame name={pub.name}><div className="mx-auto max-w-[460px] rounded-[10px] border border-cx-line bg-cx-card p-6"><h1 className="text-[20px] font-semibold text-cx-text">Payment</h1><div className="mt-3">{body}</div></div></PortalFrame>;
  if (order.status !== "created") return frame(<p className="text-[14px] text-cx-text-2">{order.status === "paid" ? "This fee is already paid." : "This payment is not open. Go back and start again."} <a href={back} className="font-medium text-cx-link hover:underline">Back</a></p>);
  const keys = keysOf(order, g.fields);
  if (!keys) return frame(<p className="text-[14px] text-cx-text-2">{SOON}</p>);
  const host = (await headers()).get("host") ?? "";
  const origin = `https://${host}`;
  const r = await g.start(order, keys, { callbackUrl: `${origin}/apply/${code}/pay/back/${publicId}`, origin });
  if (!r.ok) return frame(<p className="text-[14px] text-cx-text-2">{r.error} <a href={back} className="font-medium text-cx-link hover:underline">Back</a></p>);
  if (r.providerOrderId) await portalRpc("pay_set_ref", { p_public_id: publicId, p_provider_order_id: r.providerOrderId });
  if (r.providerOrderId && g.oneRef) {
    // another click got there first: start again with the reference that was kept
    const { data: again } = await portalRpc<GatewayOrder>("pay_order", { p_public_id: publicId });
    if (again?.provider_order_id && again.provider_order_id !== r.providerOrderId) redirect(`/apply/${code}/pay/go/${publicId}`);
    // never send a payer to a page we could not read back
    if (!again?.provider_order_id) redirect(back);
  }
  return frame(<GoStep step={r.step} />);
}
