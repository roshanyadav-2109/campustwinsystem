import { fmtDate } from "@/lib/format";
import { STAGE_NAME } from "@/lib/leads";
import { APP_STATUS } from "@/lib/portal";
import { btnGhost, btnPrimary, Empty, Kpi, kpiStrip, Section, Table, td, tdHide } from "@/components/ui";
import { StageChip } from "@/components/dash/marks";
import { Student } from "@/components/people";
import { Panel } from "@/components/panel";
import { PortalFrame } from "@/app/apply/[code]/portal-frame";
import { AddStudent } from "./forms";
import { partnerSignOut } from "./actions";

export type Me = { name: string; firm: string | null; commission_kind: string; commission_value: number; commission_on: string; earned: number;
  students: { lead_no: string; name: string; programme: string | null; stage: string; added: string; application: string | null; offer: string | null; commission: number | null }[];
  programmes: { id: number; name: string }[] };
const OFFER: Record<string, string> = { waiting_approval: "Being approved", offered: "Offered", accepted: "Accepted", declined: "Declined", expired: "Expired", withdrawn: "Withdrawn", admitted: "Admitted" };
const rs = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;

export function PartnerHome({ code, name, me }: { code: string; name: string; me: Me }) {
  return (
    <PortalFrame wide name={name} title="Partner portal" signOut={
      <form action={partnerSignOut}><input type="hidden" name="code" value={code} /><button className={btnGhost}>Sign out</button></form>
    }>
      <div className={kpiStrip}>
        <Kpi label="Your students" value={me.students.length} />
        <Kpi label="Admitted" value={me.students.filter((s) => s.stage === "admitted").length} ink="green" />
        <Kpi label="Commission earned" value={rs(me.earned)} ink="violet" />
      </div>
      <p className="mb-4 text-center text-[13px] text-cx-muted">{me.commission_kind === "flat" ? rs(me.commission_value) : `${me.commission_value}% of the seat fee`} for each student {me.commission_on === "admitted" ? "admitted" : "who applies"}, paid by the institution</p>
      <Section title="Your students" flush right={<Panel button="Add a student" title="Add a student" className={`${btnPrimary} !h-11`}><AddStudent code={code} programmes={me.programmes} /></Panel>}>
        {me.students.length ? (
          <Table head={[{ label: "Student" }, { label: "Stage" }, { label: "Application", hide: true }, { label: "Offer", hide: true }, { label: "Commission", right: true, hide: true }]}>
            {me.students.map((s) => (
              <tr key={s.lead_no}>
                <td className={`${td} max-w-0 w-full`}><Student name={s.name} small={[s.programme, `added ${fmtDate(s.added.slice(0, 10))}`].filter(Boolean).join(", ")} /></td>
                <td className={td}><StageChip stage={s.stage}>{STAGE_NAME[s.stage] ?? s.stage}</StageChip></td>
                <td className={`${tdHide} whitespace-nowrap`}>{s.application ? APP_STATUS[s.application] ?? s.application : "Not yet"}</td>
                <td className={`${tdHide} whitespace-nowrap`}>{s.offer ? OFFER[s.offer] ?? s.offer : ""}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{s.commission != null ? rs(s.commission) : ""}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No students yet.</Empty>}
      </Section>
    </PortalFrame>
  );
}
