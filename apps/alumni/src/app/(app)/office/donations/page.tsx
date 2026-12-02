import Link from "next/link";
import { requireGivingOffice } from "@/lib/giving-access";
import { loose } from "@/lib/loose";
import { todayIST, fmtDate, inr, MODE_LABEL } from "@/lib/format";
import { currentFy, fyLabel } from "@/lib/giving";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, linkCls, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { PersonPick } from "@/components/person-pick";
import { recordDonationAction } from "../../giving/actions";

export const metadata = { title: "Donations" };

type Row = { id: number; donor_name: string; pan_hint: string | null; amount: number; mode: string; donated_on: string; receipt_number: string | null; status: string; eligible_80g: boolean; is_test: boolean; payment_id: number | null; fcra_flag: boolean };

export default async function Donations({ searchParams }: { searchParams: Promise<{ fy?: string; member?: string }> }) {
  const ctx = await requireGivingOffice();
  const { db, org, isFinance } = ctx;
  const sp = await searchParams;
  const l = loose(db);
  const today = todayIST();
  const fy = /^\d{4}$/.test(sp.fy ?? "") ? Number(sp.fy) : currentFy();
  const memberId = Number(sp.member) || null;
  const [{ data: campaigns }, { data: rows }, member, { data: sum }, { data: teams }] = await Promise.all([
    l.from("campaign").select("id, title, eligible_80g").eq("org_id", org.id).eq("active", true).order("title"),
    l.from("donation").select("id, donor_name, pan_hint, amount, mode, donated_on, receipt_number, status, eligible_80g, is_test, payment_id, fcra_flag").eq("org_id", org.id).gte("donated_on", `${fy}-04-01`).lt("donated_on", `${fy + 1}-04-01`).order("donated_on", { ascending: false }).order("id", { ascending: false }).limit(500),
    memberId && isFinance ? l.from("member").select("id, full_name, email").eq("org_id", org.id).eq("id", memberId).maybeSingle() : Promise.resolve({ data: null }),
    l.rpc("giving_summary", { p_org: org.id, p_fy: fy }),
    l.from("fund_team").select("id, campaign_id, label").eq("org_id", org.id),
  ]);
  // open pledge instalments of the alumnus the donation is for, so a cheque can settle one
  const { data: pl } = memberId && isFinance ? await l.from("pledge").select("id, campaign_id").eq("org_id", org.id).eq("member_id", memberId).eq("status", "active") : { data: [] };
  const plIds = ((pl ?? []) as { id: number }[]).map((p) => p.id);
  const { data: instRaw } = plIds.length ? await l.from("pledge_instalment").select("id, pledge_id, n, due_on, amount").eq("org_id", org.id).in("pledge_id", plIds).is("donation_id", null).order("due_on") : { data: [] };
  const insts = (instRaw ?? []) as { id: number; n: number; due_on: string; amount: number }[];
  const list = (rows ?? []) as Row[];
  const s = (sum ?? {}) as { received?: number; gifts?: number; with_80g?: number; fcra?: number; corpus?: number; general?: number; specific?: number; online?: number };
  const exp = (kind: string) => `/api/donations-export?kind=${kind}&fy=${fy}`;

  return (
    <div>
      <PageHeader title="Donations" sub={`Financial year ${fyLabel(fy)}. Test payments are marked and never counted.`}>
        <Link href={`/office/donations?fy=${fy - 1}`} className={btnGhost}>{fyLabel(fy - 1)}</Link>
        {fy < currentFy() && <Link href={`/office/donations?fy=${fy + 1}`} className={btnGhost}>{fyLabel(fy + 1)}</Link>}
        {isFinance && <a href={exp("statement")} className={btnGhost}>80G statement (CSV)</a>}
        {isFinance && <a href={exp("fcra")} className={btnGhost}>FCRA ledger (CSV)</a>}
        {isFinance && <a href={exp("donors")} className={btnGhost}>Donor summary (CSV)</a>}
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Received" value={inr(s.received ?? 0)} sub={`${s.gifts ?? 0} gifts`} />
        <Kpi label="With 80G receipts" value={inr(s.with_80g ?? 0)} />
        <Kpi label="Corpus / specific / general" value={`${inr(s.corpus ?? 0)}`} sub={`${inr(s.specific ?? 0)} / ${inr(s.general ?? 0)}`} />
        <Kpi label="Foreign contributions" value={inr(s.fcra ?? 0)} sub="FCRA ledger" />
        <Kpi label="Paid online" value={inr(s.online ?? 0)} />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <Section flush>
          {list.length ? (
            <Table head={[{ label: "Donor" }, { label: "Date" }, { label: "Mode" }, { label: "Receipt" }, { label: "Amount", right: true }]}>
              {list.map((r) => (
                <tr key={r.id} className={r.status === "cancelled" ? "text-cx-faint" : ""}>
                  <td className={td}><Link href={`/giving/receipt/${r.id}`} className={linkCls}>{r.donor_name}</Link>{r.pan_hint && <div className="text-[12px] text-cx-muted">PAN {r.pan_hint}</div>}{r.fcra_flag && <div className="text-[12px] text-cx-muted">Foreign (FCRA)</div>}</td>
                  <td className={td}>{fmtDate(r.donated_on)}</td>
                  <td className={td}>{MODE_LABEL[r.mode]}{r.payment_id ? " (online)" : ""}</td>
                  <td className={td}>{r.status === "cancelled" ? "Cancelled" : r.is_test ? "Test" : r.receipt_number ?? "No 80G"}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(r.amount)}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No donations recorded in {fyLabel(fy)}.</Empty>}
        </Section>

        {isFinance ? (
          <Section title="Record a donation" desc="Cheque, cash, bank transfer or UPI received by the office.">
            {!(campaigns ?? []).length ? <p className="text-[14px] text-cx-text-2">Add a campaign first, under <Link href="/office/campaigns" className={linkCls}>Campaigns</Link>.</p> : (
              <>
              <div className="mb-3">
                <label htmlFor="donor_pick" className={labelCls}>{member.data ? "Donor is the alumnus" : "Donor is an alumnus? Find them (optional)"}</label>
                {member.data ? (
                  <p className="text-[14px] text-cx-text">{(member.data as { full_name: string }).full_name} <Link href={`/office/donations?fy=${fy}`} className="ml-2 text-[13px] text-cx-link hover:underline">Someone else</Link></p>
                ) : <PersonPick id="donor_pick" go={`/office/donations?fy=${fy}&member={id}`} placeholder="Type a name to fill the donor's details" />}
              </div>
              <ActionForm action={recordDonationAction} reset className="space-y-3">
                {member.data && <input type="hidden" name="member_id" value={(member.data as { id: number }).id} />}
                <div>
                  <label htmlFor="campaign_id" className={labelCls}>Campaign</label>
                  <select id="campaign_id" name="campaign_id" required className={inputCls}>{(campaigns as { id: number; title: string; eligible_80g: boolean }[]).map((c) => <option key={c.id} value={c.id}>{c.title}{c.eligible_80g ? "" : " (no 80G)"}</option>)}</select>
                </div>
                <div><label htmlFor="donor_name" className={labelCls}>Donor&apos;s name</label><input id="donor_name" name="donor_name" required maxLength={150} defaultValue={(member.data as { full_name?: string } | null)?.full_name ?? ""} className={inputCls} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label htmlFor="amount" className={labelCls}>Amount (₹)</label><input id="amount" name="amount" required inputMode="decimal" className={`${inputCls} text-right tabular-nums`} /></div>
                  <div><label htmlFor="donated_on" className={labelCls}>Date</label><input id="donated_on" name="donated_on" type="date" required defaultValue={today} max={today} className={inputCls} /></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label htmlFor="mode" className={labelCls}>Paid by</label><select id="mode" name="mode" defaultValue="upi" className={inputCls}>{Object.entries(MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                  <div><label htmlFor="reference" className={labelCls}>Cheque or UPI reference</label><input id="reference" name="reference" maxLength={80} className={inputCls} /></div>
                </div>
                <div>
                  <label htmlFor="donor_citizenship" className={labelCls}>Donor is</label>
                  <select id="donor_citizenship" name="donor_citizenship" defaultValue="indian" className={inputCls}><option value="indian">An Indian resident</option><option value="nri">An NRI (Indian citizen abroad)</option><option value="foreign">A foreign citizen (including OCI)</option></select>
                </div>
                <div><label htmlFor="donor_pan" className={labelCls}>Donor&apos;s PAN (needed for 80G)</label><input id="donor_pan" name="donor_pan" maxLength={10} className={`${inputCls} uppercase`} /></div>
                <div><label htmlFor="donor_email" className={labelCls}>Donor&apos;s email</label><input id="donor_email" name="donor_email" type="email" defaultValue={(member.data as { email?: string } | null)?.email ?? ""} className={inputCls} /></div>
                <div><label htmlFor="donor_address" className={labelCls}>Donor&apos;s address</label><textarea id="donor_address" name="donor_address" rows={2} maxLength={500} className={inputCls} /></div>
                {insts.length > 0 && <div><label htmlFor="instalment_id" className={labelCls}>Settles a pledge instalment</label><select id="instalment_id" name="instalment_id" defaultValue="" className={inputCls}><option value="">None</option>{insts.map((i) => <option key={i.id} value={i.id}>Instalment {i.n}, due {fmtDate(i.due_on)}, {inr(i.amount)}</option>)}</select></div>}
                {(teams ?? []).length > 0 && <div><label htmlFor="team_id" className={labelCls}>Fundraising team</label><select id="team_id" name="team_id" defaultValue="" className={inputCls}><option value="">None</option>{(teams as { id: number; label: string }[]).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></div>}
                <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="anonymous" className="h-4 w-4 accent-cx-text" /> Donor wants to stay anonymous</label>
                <Submit className={btnPrimary} pending="Recording">Record donation</Submit>
                <p className="text-[12px] leading-5 text-cx-faint">The database issues the 80G receipt number only when the law allows: the campaign is 80G-eligible, the receipt issuer&apos;s 80G details are confirmed by the owner and valid, the donor is Indian or an NRI with a PAN, and it is not cash above ₹2,000. Foreign donors are refused unless the issuer has an FCRA registration.</p>
              </ActionForm>
              </>
            )}
          </Section>
        ) : (
          <Section title="Finance only"><p className="text-[14px] leading-6 text-cx-text-2">Recording donations, donor PAN and the statements are open to the owner and the finance role. You see the list without PAN.</p></Section>
        )}
      </div>
    </div>
  );
}
