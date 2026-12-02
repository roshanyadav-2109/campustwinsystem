import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { gatewayStatus } from "@/lib/payments";
import { fmtDate, inr } from "@/lib/format";
import { PageHeader, Section, Empty, Status, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { joinAssociation } from "../actions";

export const metadata = { title: "Association membership" };

type Plan = { id: number; name: string; kind: string; amount: number; description: string | null };
type Ms = { id: number; plan_name: string; kind: string; amount: number; status: string; starts_on: string | null; ends_on: string | null; receipt_number: string | null; is_test: boolean };

// Alumni association membership: annual or lifetime dues, paid with the institution's own gateway. Dues are not donations;
// they have their own receipts.
export default async function Membership({ searchParams }: { searchParams: Promise<{ pay?: string }> }) {
  const { db, org, memberId } = await requireSetUp();
  const sp = await searchParams;
  const l = loose(db);
  const [{ data: plans }, { data: mine }, gw] = await Promise.all([
    l.from("member_plan").select("id, name, kind, amount, description").eq("org_id", org.id).eq("active", true).order("amount"),
    memberId ? l.from("membership").select("id, plan_name, kind, amount, status, starts_on, ends_on, receipt_number, is_test").eq("org_id", org.id).eq("member_id", memberId).neq("status", "pending").order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    gatewayStatus(org.id),
  ]);
  const ms = (mine ?? []) as Ms[];
  const today = new Date().toISOString().slice(0, 10);
  const current = ms.find((m) => m.status === "active" && (m.kind === "lifetime" || (m.ends_on ?? "") >= today));

  return (
    <div>
      <PageHeader title="Association membership" keep sub={current ? (current.kind === "lifetime" ? "You are a lifetime member" : `Member until ${fmtDate(current.ends_on)}`) : "Join the alumni association"} />
      {sp.pay === "paid" && <p role="status" className="mb-4 rounded-lg border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-text">Thank you. Your membership is active.</p>}
      {sp.pay === "pending" && <p role="status" className="mb-4 rounded-lg border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-text-2">Your payment is being confirmed. Your membership will show here shortly.</p>}
      {sp.pay === "failed" && <p role="alert" className="mb-4 rounded-lg border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-bad">The payment did not go through and nothing was taken.</p>}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title={current ? "Renew or upgrade" : "Plans"} keep desc="Membership dues are not donations. You get a dues receipt, not an 80G receipt.">
          {!memberId ? <p className="text-[14px] text-cx-text-2">Only verified alumni can join.</p>
            : !(plans ?? []).length ? <p className="text-[14px] text-cx-text-2">The alumni office has not set up membership plans yet.</p>
            : !gw.on ? <p className="text-[14px] text-cx-text-2">Online payment is not switched on. Pay the alumni office and your membership will be recorded.</p>
            : (
              <ul className="space-y-3">
                {(plans as Plan[]).map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-cx-line px-4 py-3">
                    <div><p className="text-[14.5px] font-medium text-cx-text">{p.name}</p><p className="text-[12.5px] text-cx-muted">{p.kind === "lifetime" ? "Lifetime" : "One year"} · {inr(p.amount)}{p.description ? ` · ${p.description}` : ""}</p></div>
                    {!(p.kind === "lifetime" && current?.kind === "lifetime") && <ActionForm action={joinAssociation}><input type="hidden" name="plan_id" value={p.id} /><Submit className={btnPrimary} pending="Opening payment">Pay {inr(p.amount)}</Submit></ActionForm>}
                  </li>
                ))}
              </ul>
            )}
        </Section>
        <Section title="My membership" flush>
          {ms.length ? (
            <ul className="divide-y divide-cx-line">
              {ms.map((m) => (
                <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3 text-[13.5px]">
                  <span><Link href={`/giving/membership/${m.id}`} className={linkCls}>{m.plan_name}</Link> <span className="text-cx-muted">{m.kind === "lifetime" ? "lifetime" : `${fmtDate(m.starts_on)} to ${fmtDate(m.ends_on)}`}{m.receipt_number ? ` · ${m.receipt_number}` : ""}</span></span>
                  <Status tone={m.status === "active" ? "ok" : "off"}>{m.status === "active" ? (m.is_test ? "Active (test)" : "Active") : m.status === "expired" ? "Expired" : "Cancelled"}</Status>
                </li>
              ))}
            </ul>
          ) : <Empty>No membership yet.</Empty>}
        </Section>
      </div>
    </div>
  );
}
