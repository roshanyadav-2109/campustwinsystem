import { notFound, redirect } from "next/navigation";
import { CODE_RE, portalRpc, portalToken, type PortalPublic } from "@/lib/portal";
import { bigBtn, bigGhost, PortalFrame } from "../../../portal-frame";
import { testPay } from "../../../doc-actions";
import { Section } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Test payment", robots: { index: false } };

type Order = { status: string; amount: number; provider: string; mode: string; application_id: number; purpose: string };

// The built-in test gateway of the demo: nothing real is charged.
export default async function TestPay({ params }: { params: Promise<{ code: string; publicId: string }> }) {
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
  if (!pub || !order || !mine || order.provider !== "test" || order.mode !== "test") notFound();
  return (
    <PortalFrame name={pub.name} title="Test payment">
      <Section>
        <div className="space-y-4 text-center">
          <div><p className="text-[34px] font-semibold tracking-[-0.02em] tabular-nums">₹{Number(order.amount).toLocaleString("en-IN")}</p>
            <p className="text-[13.5px] text-cx-muted">{order.purpose === "acceptance" ? "Seat-acceptance fee" : "Application fee"}</p></div>
          <p className="rounded-lg bg-[#fff0df] px-4 py-3 text-[14px] text-[#a8560a]">Practice payment. No real money moves.</p>
          {order.status === "created" ? (
            <div className="space-y-2">
              <form action={testPay}><input type="hidden" name="code" value={code} /><input type="hidden" name="public_id" value={publicId} /><input type="hidden" name="form" value={mine.form_id} /><input type="hidden" name="ok" value="1" /><button className={bigBtn}>Pay</button></form>
              <form action={testPay}><input type="hidden" name="code" value={code} /><input type="hidden" name="public_id" value={publicId} /><input type="hidden" name="form" value={mine.form_id} /><input type="hidden" name="ok" value="0" /><button className={bigGhost}>Cancel</button></form>
            </div>
          ) : <p className="text-[15px]">This payment is already {order.status === "paid" ? "done" : "closed"}.</p>}
        </div>
      </Section>
    </PortalFrame>
  );
}
