import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { GiveFrame } from "@/components/give-frame";
import { btnGhost, btnPrimary } from "@/components/ui";
import { loadOrder, linkOk } from "@/lib/payments/return";
import { razorpayKeys } from "@/lib/payments/razorpay";
import { payuForm, payuUrl } from "@/lib/payments/payu";
import { CashfreeCheckout, PostForm, RazorpayCheckout } from "./clients";

export const metadata = { title: "Payment", robots: { index: false } };
export const dynamic = "force-dynamic";

// The payment step: a signed link made by the app (path and signature) opens the institution's gateway for ONE order.
// Amount, merchant id and keys come from the database; nothing here is taken from the browser except the signed return path.
export default async function Pay({ params, searchParams }: { params: Promise<{ provider: string; id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { provider, id } = await params;
  const sp = await searchParams;
  const q = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string") as [string, string][]);
  const ret = linkOk(id, q);
  if (!ret) notFound();
  const order = await loadOrder(id);
  if (!order || order.provider !== provider) notFound();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const origin = `${/^localhost|^127\./.test(host) ? "http" : "https"}://${host}`;
  const signed = `r=${encodeURIComponent(ret)}&s=${encodeURIComponent(q.get("s") ?? "")}`;
  const returnUrl = `${origin}/api/pay/return/${id}?${signed}`;

  if (order.status !== "created" || new Date(order.expires_at) < new Date()) {
    return (
      <GiveFrame org={order.org_name}>
        <div className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">
          <h1 className="text-[18px] font-semibold text-cx-text">This payment is no longer open</h1>
          <p className="text-[14px] leading-6 text-cx-text-2">It was finished, cancelled or has expired. Nothing more is taken from you.</p>
          <a className={btnGhost} href={ret}>Go back</a>
        </div>
      </GiveFrame>
    );
  }

  let body: React.ReactNode = null;
  if (provider === "razorpay") {
    const k = razorpayKeys(order);
    if (!k || !order.provider_order_id) notFound();
    body = <RazorpayCheckout keyId={k.key_id} orderId={order.provider_order_id} paise={Math.round(Number(order.amount) * 100)} name={order.org_name.slice(0, 80)} description={order.purpose}
      callbackUrl={returnUrl} backUrl={ret} prefill={{ name: order.payer_name ?? undefined, email: order.payer_email ?? undefined, contact: order.payer_phone ?? undefined }} />;
  } else if (provider === "payu") {
    const f = payuForm(order, returnUrl);
    if (!f) notFound();
    body = <PostForm action={payuUrl(order.mode)} fields={f} />;
  } else if (provider === "cashfree") {
    const ps = q.get("ps") ?? "";
    if (!/^[A-Za-z0-9_\-]{10,300}$/.test(ps)) notFound();
    body = <CashfreeCheckout sessionId={ps} mode={order.mode === "live" ? "production" : "sandbox"} backUrl={ret} />;
  } else if (provider === "paypal") {
    const go = q.get("go") ?? "";
    let goHost = "";
    try { goHost = new URL(go).hostname; } catch { /* not a URL */ }
    if (goHost !== "www.paypal.com" && goHost !== "www.sandbox.paypal.com") notFound();
    redirect(go);
  } else if (provider === "test") {
    if (order.mode !== "test") notFound();
    const act = `/api/pay/test/${id}?${signed}`;
    body = (
      <div className="space-y-3">
        <p className="text-[14px] leading-6 text-cx-text-2">This is the <b className="font-semibold text-cx-text">test gateway</b>. No real money moves, and nothing recorded here gets a receipt number.</p>
        <form method="post" action={act} className="flex gap-2">
          <button name="action" value="pay" className={btnPrimary}>Pay (test)</button>
          <button name="action" value="cancel" className={btnGhost}>Cancel</button>
        </form>
      </div>
    );
  } else notFound();

  return (
    <GiveFrame org={order.org_name}>
      <div className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">
        <h1 className="text-[18px] font-semibold text-cx-text">Complete your payment</h1>
        <p className="text-[14px] text-cx-text-2">₹{Number(order.amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })} to {order.org_name}</p>
        {body}
      </div>
    </GiveFrame>
  );
}
