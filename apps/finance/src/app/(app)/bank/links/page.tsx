import Link from "next/link";
import { bankCtx } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, Status, inputCls, labelCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createLink, syncLink, cancelLink, linkReceipt } from "../actions";

export const metadata = { title: "Payment links" };
type PL = { id: number; payer_name: string; description: string; amount: number; status: string; short_url: string | null; paid_amount: number; paid_at: string | null; receipt_voucher_id: number | null; fee_receipt_id: number | null; party_id: number | null; error: string | null; created_at: string };
const TONE: Record<string, "ok" | "warn" | "bad" | "off"> = { created: "warn", partially_paid: "warn", paid: "ok", expired: "off", cancelled: "off", failed: "bad", draft: "off" };

export default async function Page() {
  const ctx = await bankCtx("link");
  const l = loose(ctx.db);
  const canGw = ctx.hasAny(["owner", "finance_head", "accountant"]);
  const [gw, { data: links }, { data: parties }] = await Promise.all([
    canGw ? l.rpc("gateway_get", { p_org: ctx.org.id }) : Promise.resolve({ data: null }),
    l.from("pay_link").select("id, payer_name, description, amount, status, short_url, paid_amount, paid_at, receipt_voucher_id, fee_receipt_id, party_id, error, created_at").eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(60),
    // Finance Basic (0864): a link becomes a fee receipt, so it is made for a student (payer); with books, for any customer
    ctx.books ? l.from("party").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name").limit(400)
      : l.from("payer").select("id:party_id, name, admission_no").eq("org_id", ctx.org.id).eq("status", "active").order("name").limit(1000),
  ]);
  const connected = !!gw.data?.connected && gw.data?.enabled;
  const rows = (links ?? []) as PL[];
  return (
    <div>
      <PageHeader title="Payment links" sub="Send a payer a Razorpay link for a fee or invoice. The money goes straight to your own Razorpay account and bank: Eternity only records the links and their status.">
        {ctx.hasAny(["owner", "finance_head"]) && <Link href="/bank/links/setup" className={btnGhost}>{connected ? "Razorpay settings" : "Connect Razorpay"}</Link>}
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Section flush>
          {rows.length ? (
            <Table head={[{ label: "Paid by" }, { label: "For" }, { label: "Amount", right: true }, { label: "Status" }, { label: "" }]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={td}>{r.payer_name}<span className="block text-[12px] text-cx-faint">{fmtDate(r.created_at.slice(0, 10))}</span></td>
                  <td className={td}>{r.description}{r.short_url && <span className="block break-all text-[12px]"><a href={r.short_url} className={linkCls} target="_blank" rel="noreferrer">{r.short_url}</a></span>}{r.error && <span className="block text-[12px] text-cx-bad">{r.error}</span>}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(r.amount)}{r.paid_amount > 0 && r.paid_amount < r.amount ? <span className="block text-[12px] text-cx-muted">paid {amt(r.paid_amount)}</span> : null}</td>
                  <td className={td}><Status tone={TONE[r.status] ?? "off"}>{r.status.replace("_", " ")}</Status></td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    {["created", "partially_paid"].includes(r.status) && <ActionForm action={syncLink} className="inline"><input type="hidden" name="id" value={r.id} /><button className="text-[13px] text-cx-link hover:underline">Check status</button></ActionForm>}
                    {r.status === "created" && <ActionForm action={cancelLink} className="ml-3 inline"><input type="hidden" name="id" value={r.id} /><button className="text-[13px] text-cx-muted underline hover:text-cx-bad">Cancel</button></ActionForm>}
                    {["paid", "partially_paid"].includes(r.status) && !r.receipt_voucher_id && !r.fee_receipt_id && r.party_id && ctx.manage && <ActionForm action={linkReceipt} className="inline"><input type="hidden" name="id" value={r.id} /><button className="text-[13px] text-cx-link hover:underline">Make receipt</button></ActionForm>}
                    {r.receipt_voucher_id && <Link href={`/v/${r.receipt_voucher_id}`} className={linkCls}>Receipt</Link>}
                    {r.fee_receipt_id && <Link href={`/print/receipt/${r.fee_receipt_id}`} className={linkCls}>Receipt</Link>}
                  </td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No payment link yet.</Empty>}
        </Section>
        <Section title="New payment link" desc={connected ? undefined : "Connect Razorpay first (owner or Finance Head)."}>
          {connected && (
            <ActionForm action={createLink} reset className="grid gap-3">
              <div><label className={labelCls} htmlFor="l-n">Payer name</label><input id="l-n" name="name" className={inputCls} required /></div>
              <div><label className={labelCls} htmlFor="l-p">{ctx.books ? "Customer in the books (for a receipt)" : "Student (for the fee receipt)"}</label>
                <select id="l-p" name="party" className={inputCls}><option value="">Not linked</option>{((parties ?? []) as { id: number; name: string; admission_no?: string }[]).map((p) => <option key={p.id} value={p.id}>{p.name}{p.admission_no ? ` ${p.admission_no}` : ""}</option>)}</select></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls} htmlFor="l-e">Email</label><input id="l-e" name="email" type="email" className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="l-m">Mobile</label><input id="l-m" name="phone" inputMode="tel" className={inputCls} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls} htmlFor="l-a">Amount</label><input id="l-a" name="amount" inputMode="decimal" className={inputCls} required /></div>
                <div><label className={labelCls} htmlFor="l-x">Valid for (days)</label><input id="l-x" name="days" inputMode="numeric" defaultValue={15} className={inputCls} /></div>
              </div>
              <div><label className={labelCls} htmlFor="l-d">Description</label><input id="l-d" name="desc" className={inputCls} defaultValue="Fee payment" required /></div>
              <div><Submit className={btnPrimary} pending="Making the link">Make the link</Submit></div>
              <p className="text-[12.5px] text-cx-muted">Razorpay sends the link by SMS or email if you give them. Payment status updates by itself when the webhook is set up, or press Check status.</p>
            </ActionForm>
          )}
        </Section>
      </div>
    </div>
  );
}
