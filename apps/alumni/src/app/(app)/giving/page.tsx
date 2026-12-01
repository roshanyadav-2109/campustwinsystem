import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { gatewayStatus } from "@/lib/payments";
import { fmtDate, inr, inrShort, FUND_LABEL } from "@/lib/format";
import { FREQ_LABEL } from "@/lib/giving";
import { PageHeader, Section, Empty, Status, btnGhost, btnPrimary, btnQuiet, inputCls, labelCls, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { GiveForm } from "@/components/give-form";
import { cancelPledge, donateSignedIn, makePledge } from "./actions";

export const metadata = { title: "Giving" };

type Camp = { id: number; title: string; description: string | null; story: string | null; goal: number | null; fund_type: string; eligible_80g: boolean; active: boolean; slug: string | null; is_public: boolean; min_amount: number; suggested_amounts: number[]; deadline: string | null };
type Inst = { id: number; pledge_id: number; n: number; due_on: string; amount: number; donation_id: number | null };
type Pledge = { id: number; campaign_id: number; total: number; instalments: number; frequency: string; status: string };

export default async function Giving({ searchParams }: { searchParams: Promise<{ pay?: string }> }) {
  const ctx = await requireSetUp();
  const { db, org, memberId, isOffice } = ctx;
  const sp = await searchParams;
  const l = loose(db);
  const today = new Date().toISOString().slice(0, 10);
  const [{ data: camps }, { data: pledges }, { data: insts }, { data: mine }, gw] = await Promise.all([
    l.from("campaign").select("id, title, description, story, goal, fund_type, eligible_80g, active, slug, is_public, min_amount, suggested_amounts, deadline").eq("org_id", org.id).order("active", { ascending: false }).order("created_at", { ascending: false }),
    memberId ? l.from("pledge").select("id, campaign_id, total, instalments, frequency, status").eq("org_id", org.id).eq("member_id", memberId).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    memberId ? l.from("pledge_instalment").select("id, pledge_id, n, due_on, amount, donation_id").eq("org_id", org.id).order("n") : Promise.resolve({ data: [] }),
    memberId ? l.from("donation").select("id, amount, donated_on, receipt_number, status, is_test").eq("org_id", org.id).eq("member_id", memberId).order("donated_on", { ascending: false }).limit(20) : Promise.resolve({ data: [] }),
    gatewayStatus(org.id),
  ]);
  const campaigns = ((camps ?? []) as Camp[]).filter((c) => c.active && (!c.deadline || c.deadline >= today));
  const closed = ((camps ?? []) as Camp[]).filter((c) => !campaigns.includes(c));
  const title = new Map(((camps ?? []) as Camp[]).map((c) => [c.id, c.title]));
  const myInst = (insts ?? []) as Inst[];
  const myPledges = (pledges ?? []) as Pledge[];
  const canGive = !!memberId || isOffice;
  const { data: teamsRaw } = await l.from("fund_team").select("id, campaign_id, label").eq("org_id", org.id);
  const teams = (teamsRaw ?? []) as { id: number; campaign_id: number; label: string }[];

  return (
    <div>
      <PageHeader title="Giving" sub="Support your institution">
        <Link href="/giving/membership" className={btnGhost}>Association membership</Link>
        {ctx.isFinance && <Link href="/office/donations" className={btnPrimary}>Donations</Link>}
      </PageHeader>
      {sp.pay === "paid" && <p role="status" className="mb-4 rounded-lg border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-text">Thank you. Your payment was received; your receipt is listed below.</p>}
      {sp.pay === "pending" && <p role="status" className="mb-4 rounded-lg border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-text-2">Your payment is being confirmed. It will appear below shortly.</p>}
      {sp.pay === "failed" && <p role="alert" className="mb-4 rounded-lg border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-bad">The payment did not go through and nothing was taken.</p>}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <Section flush title="Campaigns">
            {campaigns.length ? (
              <ul className="divide-y divide-cx-line">
                {campaigns.map((c) => (
                  <li key={c.id} className="px-5 py-4">
                    <p className="text-[15.5px] font-semibold text-cx-text">{c.title}</p>
                    <p className="text-[12.5px] text-cx-muted">{FUND_LABEL[c.fund_type]} fund{c.eligible_80g ? ", 80G receipt available" : ""}{c.goal ? `, goal ${inrShort(c.goal)}` : ""}{c.deadline ? `, until ${fmtDate(c.deadline)}` : ""}</p>
                    {(c.story ?? c.description) && <p className="mt-1.5 line-clamp-4 whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{c.story ?? c.description}</p>}
                    {canGive && gw.on && (
                      <details className="mt-3 rounded-lg border border-cx-line">
                        <summary className="cursor-pointer px-3 py-2 text-[13.5px] font-medium text-cx-text">Give to this campaign</summary>
                        <div className="p-3">
                          <GiveForm action={donateSignedIn} defaults={{ email: ctx.email ?? "" }} c={{ id: c.id, suggested: (c.suggested_amounts ?? []).map(Number), min: Number(c.min_amount), tax80g: c.eligible_80g, foreignOk: true, teams: teams.filter((t) => t.campaign_id === c.id) }} />
                        </div>
                      </details>
                    )}
                    {c.is_public && c.slug && <p className="mt-2 text-[12.5px] text-cx-muted">Public page: <Link href={`/give/${c.slug}`} className={linkCls}>/give/{c.slug}</Link></p>}
                  </li>
                ))}
              </ul>
            ) : <Empty>No campaigns are open right now.</Empty>}
            {!gw.on && campaigns.length > 0 && <p className="border-t border-cx-line px-5 py-3 text-[13px] text-cx-muted">Online giving is not switched on yet. Contact the alumni office to give by cheque, bank transfer or UPI.</p>}
          </Section>
          {closed.length > 0 && <p className="text-[12.5px] text-cx-muted">{closed.length} closed {closed.length === 1 ? "campaign" : "campaigns"}.</p>}

          {memberId && (
            <Section title="My pledges" desc="A promise to give over time. You get a reminder here when an instalment is due.">
              {myPledges.length ? (
                <ul className="mb-4 divide-y divide-cx-line">
                  {myPledges.map((p) => {
                    const rows = myInst.filter((i) => i.pledge_id === p.id);
                    const next = rows.find((i) => !i.donation_id);
                    return (
                      <li key={p.id} className="py-3 text-[13.5px]">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="font-medium text-cx-text">{title.get(p.campaign_id)} · {inr(p.total)} · {FREQ_LABEL[p.frequency]}{p.instalments > 1 ? ` × ${p.instalments}` : ""}</span>
                          <span className="flex items-center gap-3"><Status tone={p.status === "active" ? "ok" : "off"}>{p.status === "active" ? "Active" : p.status === "fulfilled" ? "Fulfilled" : "Cancelled"}</Status>
                            {p.status === "active" && <ActionForm action={cancelPledge}><input type="hidden" name="id" value={p.id} /><Submit className={btnQuiet} pending="Cancelling">Cancel</Submit></ActionForm>}</span>
                        </div>
                        {p.status === "active" && next && (
                          <details className="mt-1.5 rounded-lg border border-cx-line">
                            <summary className="cursor-pointer px-3 py-1.5 text-[13px] text-cx-text-2">Next: {inr(next.amount)} due {fmtDate(next.due_on)}{next.due_on < today ? " (overdue)" : ""}. Pay now</summary>
                            {gw.on ? <div className="p-3"><GiveForm action={donateSignedIn} defaults={{ email: ctx.email ?? "" }} c={{ id: p.campaign_id, suggested: [], min: 1, tax80g: true, foreignOk: true, teams: [], instalmentId: next.id, instalmentAmount: Number(next.amount) }} /></div> : <p className="p-3 text-[13px] text-cx-muted">Online payment is not switched on. Pay the office and it will be recorded against your pledge.</p>}
                          </details>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              {campaigns.length > 0 && (
                <ActionForm action={makePledge} reset className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2"><label htmlFor="pc" className={labelCls}>Campaign</label><select id="pc" name="campaign_id" required className={inputCls}>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></div>
                  <div><label htmlFor="pt" className={labelCls}>Total (₹)</label><input id="pt" name="total" required inputMode="decimal" className={`${inputCls} text-right tabular-nums`} /></div>
                  <div><label htmlFor="pf" className={labelCls}>How often</label><select id="pf" name="frequency" defaultValue="monthly" className={inputCls}>{Object.entries(FREQ_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                  <div><label htmlFor="pi" className={labelCls}>Number of instalments</label><input id="pi" name="instalments" type="number" min={1} max={60} defaultValue={12} className={inputCls} /></div>
                  <div><label htmlFor="pd" className={labelCls}>First due on</label><input id="pd" name="first_due" type="date" required min={today} className={inputCls} /></div>
                  <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Saving">Make a pledge</Submit></div>
                </ActionForm>
              )}
            </Section>
          )}
        </div>

        <Section title="My gifts" flush>
          {(mine ?? []).length ? (
            <ul className="divide-y divide-cx-line">
              {(mine as { id: number; amount: number; donated_on: string; receipt_number: string | null; status: string; is_test: boolean }[]).map((d) => (
                <li key={d.id} className="flex items-baseline justify-between gap-3 px-5 py-2.5 text-[13.5px]">
                  <Link href={`/giving/receipt/${d.id}`} className={linkCls}>{fmtDate(d.donated_on)}{d.receipt_number ? ` · ${d.receipt_number}` : ""}</Link>
                  <span className="tabular-nums text-cx-text-2">{inr(d.amount)}{d.status === "cancelled" ? " (cancelled)" : d.is_test ? " (test)" : ""}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>{memberId ? "You have not given yet." : "Your gifts will appear here."}</Empty>}
        </Section>
      </div>
    </div>
  );
}
