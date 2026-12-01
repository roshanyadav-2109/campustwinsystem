import Link from "next/link";
import { requireGivingOffice } from "@/lib/giving-access";
import { loose } from "@/lib/loose";
import { fmtDate, inr } from "@/lib/format";
import { FREQ_LABEL } from "@/lib/giving";
import { PageHeader, Section, Empty, Status, Table, td, btnQuiet, linkCls, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { cancelPledge } from "../../giving/actions";

export const metadata = { title: "Pledges" };

type P = { id: number; member_id: number | null; campaign_id: number; donor_name: string; total: number; instalments: number; frequency: string; status: string };
type I = { pledge_id: number; due_on: string; amount: number; donation_id: number | null };

export default async function Pledges() {
  const { db, org, isFinance } = await requireGivingOffice();
  const l = loose(db);
  const today = new Date().toISOString().slice(0, 10);
  const [{ data: pledges }, { data: insts }, { data: camps }] = await Promise.all([
    l.from("pledge").select("id, member_id, campaign_id, donor_name, total, instalments, frequency, status").eq("org_id", org.id).order("created_at", { ascending: false }).limit(500),
    l.from("pledge_instalment").select("pledge_id, due_on, amount, donation_id").eq("org_id", org.id).limit(20000),
    l.from("campaign").select("id, title").eq("org_id", org.id),
  ]);
  const title = new Map(((camps ?? []) as { id: number; title: string }[]).map((c) => [c.id, c.title]));
  const all = (insts ?? []) as I[];
  const active = ((pledges ?? []) as P[]).filter((p) => p.status === "active");
  const open = all.filter((i) => !i.donation_id && active.some((p) => p.id === i.pledge_id));
  const overdue = open.filter((i) => i.due_on < today);
  const owed = open.reduce((t, i) => t + Number(i.amount), 0);

  return (
    <div>
      <PageHeader title="Pledges" sub="Promises to give over time. Alumni see reminders in the app; recording a payment settles the instalment." />
      <div className={kpiStrip}>
        <Kpi label="Active pledges" value={active.length} />
        <Kpi label="Still to come in" value={inr(owed)} sub={`${open.length} instalments`} />
        <Kpi label="Overdue" value={overdue.length} sub={inr(overdue.reduce((t, i) => t + Number(i.amount), 0))} />
      </div>
      <Section flush>
        {(pledges ?? []).length ? (
          <Table head={[{ label: "Donor" }, { label: "Campaign" }, { label: "Plan" }, { label: "Next due" }, { label: "Total", right: true }, { label: "" }]}>
            {(pledges as P[]).map((p) => {
              const next = all.filter((i) => i.pledge_id === p.id && !i.donation_id).sort((a, b) => a.due_on.localeCompare(b.due_on))[0];
              return (
                <tr key={p.id}>
                  <td className={td}>{p.member_id ? <Link href={`/office/alumni/${p.member_id}`} className={linkCls}>{p.donor_name}</Link> : p.donor_name}</td>
                  <td className={td}>{title.get(p.campaign_id)}</td>
                  <td className={td}>{FREQ_LABEL[p.frequency]}{p.instalments > 1 ? ` × ${p.instalments}` : ""} <Status tone={p.status === "active" ? "ok" : "off"}>{p.status}</Status></td>
                  <td className={td}>{p.status === "active" && next ? <span className={next.due_on < today ? "text-cx-bad" : ""}>{fmtDate(next.due_on)} · {inr(next.amount)}</span> : ""}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(p.total)}</td>
                  <td className={td}>{p.status === "active" && <ActionForm action={cancelPledge}><input type="hidden" name="id" value={p.id} /><Submit className={btnQuiet}>Cancel</Submit></ActionForm>}</td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No pledges yet. Alumni make them from the Giving page.</Empty>}
      </Section>
      {isFinance && <p className="mt-3 text-[12.5px] text-cx-muted">To settle an instalment paid by cheque or transfer, open the alumnus under <Link href="/office/alumni" className={linkCls}>Alumni records</Link>, choose Record a donation and pick the instalment.</p>}
      <p className="mt-2 text-[12.5px] text-cx-muted">Monthly giving is kept as a pledge with reminders. Automatic debits through the gateway (subscriptions and mandates) are not switched on yet.</p>
    </div>
  );
}
