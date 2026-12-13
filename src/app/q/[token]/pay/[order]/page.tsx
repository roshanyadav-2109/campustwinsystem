import { redirect } from "next/navigation";
import * as B from "@/lib/billing";
import { inr } from "@/lib/sales-shared";
import { TOKEN_RE, proofFor, razorpayCompanyKeys } from "@/lib/quote-link";
import { sandboxReady } from "@/lib/sandbox";
import { RazorpayCheckout } from "./checkout";

export const metadata = { title: "Pay your CampusTwin invoice", robots: { index: false, follow: false } };

// The payment step: Razorpay's checkout on our company account, or (demo only) the built-in test gateway.
export default async function PayPage({ params }: { params: Promise<{ token: string; order: string }> }) {
  const { token, order } = await params;
  if (!TOKEN_RE.test(token) || !/^[a-f0-9]{24}$/.test(order) || !(await proofFor(token))) redirect(`/q/${token}`);
  const o = await B.onlineGet(order);
  if (!o || o.token !== token) redirect(`/q/${token}`);
  if (o.status !== "created") redirect(`/q/${token}?m=${o.status === "paid" ? "paid" : "cancelled"}`);
  const keys = razorpayCompanyKeys();
  return (
    <div className="min-h-dvh bg-cx-bg px-5 pt-16 text-cx-text">
      <section className={`mx-auto max-w-[480px] rounded-[10px] border bg-cx-card p-6 ${o.provider === "test" ? "border-dashed border-cx-warn" : "border-cx-line"}`}>
        {o.provider === "test" && <p className="text-[12.5px] font-medium text-cx-text-2">Test gateway: no real money</p>}
        <h1 className="mt-2 text-[24px] font-semibold">Pay {inr(o.amount)}</h1>
        <p className="mt-1 text-[14px] text-cx-text-2">Invoice {o.invoice}</p>
        {o.provider === "test" ? ((await sandboxReady()) ? (
          <form method="post" action={`/q/${token}/pay/${order}/test`} className="mt-5 flex gap-2">
            <button name="outcome" value="pay" className="inline-flex h-10 items-center rounded-md bg-cx-text px-4 text-[14px] font-medium text-white hover:bg-black">Pay {inr(o.amount)} (test)</button>
            <button name="outcome" value="cancel" className="inline-flex h-10 items-center rounded-md border border-cx-line-strong bg-white px-4 text-[14px] font-medium">Cancel</button>
          </form>
        ) : <p className="mt-4 text-[14px] text-cx-bad">The test gateway works only in the demo.</p>)
          : keys && o.provider_order_id ? <RazorpayCheckout keyId={keys.key_id} orderId={o.provider_order_id} amount={Math.round(o.amount * 100)} email={o.email ?? ""} doneUrl={`/q/${token}/pay/${order}/done`} back={`/q/${token}`} />
          : <p className="mt-4 text-[14px] text-cx-bad">Online payment is not available.</p>}
      </section>
    </div>
  );
}
