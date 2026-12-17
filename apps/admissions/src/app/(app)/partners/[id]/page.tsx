import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { STAGE_NAME } from "@/lib/leads";
import { PageHeader, Section, Table, td, Empty, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { OnceSecret } from "@/components/once-secret";
import { savePartner, makeAccessLink } from "../actions";
import { PartnerFields, type Partner } from "../fields";

export const dynamic = "force-dynamic";
export const metadata = { title: "Partner" };
type Row = { lead_no: string; name: string; programme: string | null; stage: string; added: string; application: string | null; offer: string | null; commission: number | null };

export default async function PartnerPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const [{ data: list }, { data: st }] = await Promise.all([db.rpc("partner_list", { p_org: ctx.org.id }), db.rpc("partner_statement", { p_org: ctx.org.id, p_partner: Number(id) })]);
  const p = ((list ?? []) as Partner[]).find((x) => x.id === Number(id));
  if (!p) notFound();
  const rows = (st ?? []) as Row[];
  const earned = rows.reduce((a, r) => a + Number(r.commission ?? 0), 0);
  return (
    <div className="max-w-[1000px] space-y-4">
      <OnceSecret />
      <PageHeader title={p.firm ?? p.name} sub={`${p.name} · ${p.email}${p.last_seen_at ? ` · last signed in ${fmtDate(p.last_seen_at.slice(0, 10))}` : ""}`}>
        {ctx.isHead && p.status === "active" && <ActionForm action={makeAccessLink}><input type="hidden" name="id" value={p.id} /><Submit className={btnGhost} pending="Making">Make an access link</Submit></ActionForm>}
        <Link href="/partners" className={btnGhost}>All partners</Link>
      </PageHeader>
      <Section title={`Statement: Rs ${earned.toLocaleString("en-IN")} earned`} desc="What this partner has earned, per student. Pay them outside Admissions (Finance)." flush>
        {rows.length ? (
          <Table head={[{ label: "Student" }, { label: "Stage" }, { label: "Added" }, { label: "Commission", right: true }]}>
            {rows.map((r) => (
              <tr key={r.lead_no}><td className={td}>{r.name}<span className="block text-[12px] text-cx-muted">{r.lead_no} · {r.programme ?? ""}</span></td><td className={td}>{STAGE_NAME[r.stage] ?? r.stage}</td>
                <td className={td}>{fmtDate(r.added.slice(0, 10))}</td><td className={`${td} text-right tabular-nums`}>{r.commission != null ? `Rs ${Number(r.commission).toLocaleString("en-IN")}` : ""}</td></tr>
            ))}
          </Table>
        ) : <Empty>No students from this partner yet.</Empty>}
      </Section>
      {ctx.isHead && <Section title="Settings"><ActionForm action={savePartner} className="space-y-3"><PartnerFields p={p} /><Submit className={btnPrimary}>Save</Submit></ActionForm></Section>}
    </div>
  );
}
