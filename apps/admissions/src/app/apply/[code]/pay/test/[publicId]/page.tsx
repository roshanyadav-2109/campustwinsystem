import { notFound, redirect } from "next/navigation";
import { CODE_RE, portalRpc, portalToken, type PortalPublic } from "@/lib/portal";
import { PortalFrame } from "../../../portal-frame";
import { testPay } from "../../../doc-actions";
import { btnGhost, btnPrimary } from "@/components/ui";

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
    <PortalFrame name={pub.name}>
      <div className="mx-auto max-w-[460px] rounded-[10px] border border-cx-line bg-cx-card p-6">
        <h1 className="text-[20px] font-semibold text-cx-text">Test payment</h1>
        <p className="mt-2 text-[14px] text-cx-text-2">Test payment: no real money moves. This is a practice payment of ₹{Number(order.amount).toLocaleString("en-IN")} for your {order.purpose === "acceptance" ? "seat-acceptance fee" : "application fee"}.</p>
        {order.status === "created" ? (
          <div className="mt-5 flex gap-2">
            <form action={testPay}><input type="hidden" name="code" value={code} /><input type="hidden" name="public_id" value={publicId} /><input type="hidden" name="form" value={mine.form_id} /><input type="hidden" name="ok" value="1" /><button className={btnPrimary}>Pay</button></form>
            <form action={testPay}><input type="hidden" name="code" value={code} /><input type="hidden" name="public_id" value={publicId} /><input type="hidden" name="form" value={mine.form_id} /><input type="hidden" name="ok" value="0" /><button className={btnGhost}>Cancel</button></form>
          </div>
        ) : <p className="mt-4 text-[14px] text-cx-text">This payment is already {order.status === "paid" ? "done" : "closed"}.</p>}
      </div>
    </PortalFrame>
  );
}
