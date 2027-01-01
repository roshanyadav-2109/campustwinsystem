// The home of the head of the institution (Founder, Chairman, Director, Trustee): the whole institution, read only. The overview
// reads the whole institution, so it streams in and is kept for a minute (0249).
import { attendanceMinimum } from "@/lib/data/attendance-minimum";
import { Suspense } from "react";
import type { Session } from "@/lib/session";
import { getManagementOverview, getOwnerSettings } from "@/lib/data/management";
import { BarList, Columns } from "@/ui/parts";
import { Bar } from "@/ui/kit";
import { FigBlock, FigBlocks } from "@/ui/fig-blocks";
import { Figures, LeadHome, News, Plain, Row, Section, Tile, Wait, num, pct, rupees } from "@/components/lead/parts";
import { Facts, Records } from "@/components/student/record-list";

const ENQ: [string, string][] = [["new", "New"], ["contacted", "Contacted"], ["visit_scheduled", "Visit booked"], ["applied", "Applied"], ["admitted", "Admitted"], ["not_interested", "Not interested"]];

export async function ManagementDashboard({ session }: { session: Session }) {
  const owner = await getOwnerSettings();
  return (
    <LeadHome name={session.fullName} actions={<span className="font-semibold">{owner.title}, view only</span>}>
      <Suspense fallback={<Wait h={420} />}><Overview /></Suspense>
      <News />
    </LeadHome>
  );
}

const when = (at: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(at));

async function Overview() {
  const ov = await getManagementOverview();
  if (!ov) return <Row><Tile title="Overview"><Plain>Couldn&apos;t load that. Try again in a minute.</Plain></Tile></Row>;
  const min = await attendanceMinimum();
  const { fees, results } = ov, a = fees.ageing, att = ov.attendance_30d;
  const overdue = Number(a.d0_30) + Number(a.d31_60) + Number(a.d61_90) + Number(a.d90_plus);
  const paid = fees.billed_year > 0 ? Math.round((100 * fees.collected_year) / fees.billed_year) : null;
  const enquiries = ENQ.map(([k, l]) => ({ key: k, label: l, value: Number(ov.admissions[k] ?? 0) }));
  const all = Object.values(ov.admissions).reduce((x, y) => x + Number(y), 0);
  return (
    <>
      <Figures items={[
        { title: "Students", value: num(ov.students) },
        { title: "Attendance, last 30 days", value: pct(att) ?? "Not marked yet", bad: att != null && att < min, min, graph: att != null && <Bar pct={att} mark={min} bad={att < min} label={`Attendance ${pct(att)}`} /> },
        { title: "Average result this year", value: pct(results?.average_pct) ?? "Results aren't out yet", word: results?.below_35_pct != null ? `${pct(results.below_35_pct)} of marks below 35%` : undefined },
        { title: "Fees collected this year", value: paid != null ? `${paid}%` : "No bills yet", word: paid != null ? `${rupees(fees.collected_year)}/${rupees(fees.billed_year)}` : undefined, graph: paid != null && <Bar pct={paid} label={`${paid}% collected`} /> },
      ]} />
      <Row>
        <Tile title="Fees still to come" size="c7">
          <FigBlocks>
            <FigBlock label="Overdue" value={rupees(overdue)} bad={overdue > 0} />
            <FigBlock label="Collected this month" value={rupees(fees.collected_month)} />
          </FigBlocks>
          <BarList label="Fees still to come, by how late" empty="Nothing to come" format={rupees} items={[
            { key: "n", label: "Not yet due", value: Number(a.not_due) }, { key: "30", label: "Up to 30 days late", value: Number(a.d0_30) }, { key: "60", label: "31 to 60 days late", value: Number(a.d31_60) },
            { key: "90", label: "61 to 90 days late", value: Number(a.d61_90) }, { key: "more", label: "Over 90 days late", value: Number(a.d90_plus) }]} />
        </Tile>
        <Tile title="Admission enquiries" size="c5">
          <FigBlocks><FigBlock label="Enquiries in all" value={num(all)} /></FigBlocks>
          {all > 0 ? <BarList label="Enquiries by stage" items={enquiries} /> : <Plain>No enquiries yet</Plain>}
        </Tile>
      </Row>
      {ov.enrolment.length > 1 && <Row><Tile title="Students by year"><Columns label="Students by year" values height={180} items={ov.enrolment.map((e) => ({ key: e.year, label: e.year, value: Number(e.students) }))} /></Tile></Row>}
      {ov.campuses && ov.campuses.length > 1 && (
        <Section title="Campuses">
          <div className="overflow-x-auto"><table className="w-full text-left">
            <thead><tr><th>Campus</th><th className="text-right">Students</th><th className="text-right">Attendance, last 30 days</th><th className="text-right">Fees this month</th></tr></thead>
            <tbody>{ov.campuses.map((c) => (
              <tr key={c.name}><th scope="row">{c.name}</th><td className="text-right tabular-nums">{num(c.students)}</td><td className="text-right tabular-nums">{pct(c.attendance_30d) ?? "Not marked"}</td><td className="text-right tabular-nums">{rupees(c.collected_month)}</td></tr>
            ))}</tbody>
          </table></div>
        </Section>
      )}
      <div className="mb-9">
        <Records label="Recent activity" title="Recent activity" size={8} none="Nothing yet." columns={[{ label: "When", width: "170px" }, { label: "Who", width: "24%" }, { label: "What" }]}
          rows={ov.activity.map((x, i) => {
            const who = x.who === "Eternity or system" ? "System" : x.who ?? "Someone", what = `${x.action} ${x.what.replace(/_/g, " ")}`;
            return { id: i, name: who, cells: [when(x.at), who, `${what}${x.label ? `: ${x.label}` : ""}`], body: <Facts facts={[["When", when(x.at)], ["Who", who], ["What", what], ["Record", x.label]]} /> };
          })} />
      </div>
    </>
  );
}
