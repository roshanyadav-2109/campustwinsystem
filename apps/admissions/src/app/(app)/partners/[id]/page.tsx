import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { STAGE_NAME, phoneText } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Status, Facts, Kpi, kpiStrip, btnPrimary, btnGhost } from "@/components/ui";
import { Student } from "@/components/people";
import { StageChip } from "@/components/dash/marks";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { OnceSecret } from "@/components/once-secret";
import { savePartner, makeAccessLink } from "../actions";
import { PartnerFields, type Partner } from "../fields";
import { onPhone } from "@/phone/on-phone";
import { PhonePartner } from "@/phone/partners/partner";

export const dynamic = "force-dynamic";
export const metadata = { title: "Partner" };
type Row = { lead_no: string; name: string; programme: string | null; stage: string; added: string; application: string | null; offer: string | null; commission: number | null };
const rs = (n: number) => `Rs ${n.toLocaleString("en-IN")}`;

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
  const about = (
    <Section className="min-w-0">
      <Facts rows={[["Name", p.name], ["Email", p.email], ...(p.phone ? [["Mobile", phoneText(p.phone)] as [string, string]] : []), ...(p.city ? [["City", p.city] as [string, string]] : []),
        ["Status", <Status key="s" tone={p.status === "active" ? "ok" : "off"}>{p.status === "active" ? "Active" : "Paused"}</Status>],
        ["Last signed in", p.last_seen_at ? fmtDate(p.last_seen_at.slice(0, 10)) : "Never"],
        ["Commission", p.commission_kind === "percent" ? `${Number(p.commission_value)}% of the seat fee` : `${rs(Number(p.commission_value))} a student`],
        ["Earned when", p.commission_on === "applied" ? "Applies" : "Admitted"]]} />
    </Section>
  );
  const phone = await onPhone();
  return (
    <div>
      <OnceSecret />
      <PageHeader title={p.firm ?? p.name} back={{ href: "/partners", label: "All partners" }}>
        {ctx.isHead && (
          <Panel button="Edit partner" title="Edit partner">
            <ActionForm action={savePartner} className="space-y-4"><PartnerFields p={p} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
          </Panel>
        )}
        {ctx.isHead && p.status === "active" && <ActionForm action={makeAccessLink}><input type="hidden" name="id" value={p.id} /><Submit className={btnPrimary} pending="Making">Make an access link</Submit></ActionForm>}
      </PageHeader>
      {phone ? (
        <PhonePartner students={p.students} applied={p.applied} admitted={p.admitted} earned={rs(earned)} about={about}
          rows={rows.map((r) => ({ key: r.lead_no, name: r.name, small: r.programme ?? r.lead_no, stage: r.stage, stageName: STAGE_NAME[r.stage] ?? r.stage, commission: r.commission != null ? rs(Number(r.commission)) : "" }))} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          {about}
          <div className="min-w-0">
            <div className={kpiStrip}>
              <Kpi label="Students" value={p.students} />
              <Kpi label="Applied" value={p.applied} ink="violet" />
              <Kpi label="Admitted" value={p.admitted} ink="green" />
              <Kpi label="Earned" value={rs(earned)} ink="amber" sub="Paid through Finance" />
            </div>
            <Section title="Statement" flush>
              {rows.length ? (
                <Table head={[{ label: "Student" }, { label: "Stage" }, { label: "Added", hide: true }, { label: "Commission", right: true }]}>
                  {rows.map((r) => (
                    <tr key={r.lead_no}>
                      <td className={`${td} max-w-[170px] md:max-w-[300px]`}><Student name={r.name} small={r.programme ?? r.lead_no} /></td>
                      <td className={td}><StageChip stage={r.stage}>{STAGE_NAME[r.stage] ?? r.stage}</StageChip></td>
                      <td className={`${tdHide} whitespace-nowrap`}>{fmtDate(r.added.slice(0, 10))}</td>
                      <td className={`${td} whitespace-nowrap text-right font-semibold tabular-nums`}>{r.commission != null ? rs(Number(r.commission)) : ""}</td>
                    </tr>
                  ))}
                </Table>
              ) : <Empty>No students from this partner yet</Empty>}
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}
