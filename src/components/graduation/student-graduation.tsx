// A student's own graduation (0480-0485): how far the degree is, what is still missing, clearance by department, the convocation,
// and minor, honours or an exit where the programme has them. The Registrar's and departments' screens are staff-graduation.tsx.
import { PageHead } from "@/ui/parts";
import { Icon, Sign } from "@/ui/kit";
import { FactBlocks, Facts, None } from "@/components/student/record-list";
import { day, inr, num } from "@/components/graduation/bits";
import { AttendanceChoice } from "@/components/graduation/attendance-choice";
import { NepStudent } from "@/components/graduation/nep-student";
import type { AuditRow } from "@/app/dashboard/graduation/actions";
import type { NepStatus } from "@/app/dashboard/graduation/nep-actions";

export type MyClearance = { run_status: string; closes_on: string | null; dept: string; status: string; amount: number | null; note: string | null };
export type MyEntry = { id: number; degree_title: string; division: string | null; cgpa: number | null; rank: number | null; medal: string | null; seat_no: number | null;
  attendance: string; graduated_at: string | null; convocation: { title: string; held_on: string; venue: string | null; choice_until: string | null; status: string } | null };

const good = (words: string) => <span className="kc-word"><Sign kind="ok" size={18} />{words}</span>;
const warn = (words: string) => <span className="kc-word"><Icon name="warning-circle" size={18} />{words}</span>;
const Title = ({ children }: { children: React.ReactNode }) => <h2 className="t-h2 mb-3 text-ink-900">{children}</h2>;

export function StudentGraduation({ audit, clearance, entry, today, nep, certificate }: { certificate?: string | null; audit: AuditRow | null; clearance: MyClearance[]; entry: MyEntry | null; today: string; nep?: NepStatus | null }) {
  return (
    <div>
      <PageHead title="Graduation" />
      {audit ? (
        <FactBlocks facts={[["For the degree", audit.eligible ? good("Eligible") : "Not yet"], ["Credits", audit.credits_required != null ? `${num(audit.credits_earned)}/${num(audit.credits_required)}` : num(audit.credits_earned)],
          ["CGPA", `${audit.cgpa ?? "Not yet"}${audit.min_cgpa != null ? `, ${audit.min_cgpa} needed` : ""}`], ["Active backlogs", audit.backlogs]]} />
      ) : <div className="mb-8"><None>Your degree check isn&apos;t ready yet</None></div>}
      <div className="space-y-9">
        {audit && <Audit r={audit} />}
        <div className="grid items-start gap-8 lg:grid-cols-2">
          <Clearance list={clearance} />
          <section>
            <Title>Convocation</Title>
            {!entry ? <None>Not on a convocation roll yet.</None> : (
              <div className="space-y-5">
                <Facts facts={[["Convocation", entry.convocation?.title], ["Date", entry.convocation && day(entry.convocation.held_on)], ["Place", entry.convocation?.venue], ["Degree", entry.degree_title], ["Certificate number", certificate], ["Class", entry.division], ["Rank", entry.rank != null && `${entry.rank} in the programme${entry.medal ? `, ${entry.medal} medal` : ""}`], ["Seat", entry.seat_no], ["Graduated", entry.graduated_at && day(entry.graduated_at)]]} />
                {entry.convocation && entry.convocation.status !== "done" && (
                  <AttendanceChoice entryId={entry.id} current={entry.attendance} closed={!!entry.convocation.choice_until && entry.convocation.choice_until < today} until={entry.convocation.choice_until} />
                )}
              </div>
            )}
          </section>
        </div>
        {nep?.on && <NepStudent s={nep} />}
      </div>
    </div>
  );
}

// what is still missing first, then the credits it is counted from
function Audit({ r }: { r: AuditRow }) {
  return (
    <div className="grid items-start gap-8 lg:grid-cols-2">
      <section>
        <Title>Still to do</Title>
        {!r.reasons.length && !r.missing_courses.length && !r.extras.length ? <None>Nothing. You meet every condition.</None> : (
          <table className="w-full" aria-label="Still to do">
            <thead><tr><th scope="col">Condition</th><th scope="col" className="w-36">Status</th></tr></thead>
            <tbody>
              {!r.eligible && r.reasons.map((x) => <tr key={x}><th scope="row">{x}</th><td>{warn("Not met")}</td></tr>)}
              {r.missing_courses.map((c) => <tr key={c.course_id}><th scope="row">{c.code} {c.name}</th><td>Not passed</td></tr>)}
              {r.extras.map((x) => <tr key={x.id}><th scope="row">{x.label}</th><td>{x.met ? good("Met") : warn("Not met")}</td></tr>)}
            </tbody>
          </table>
        )}
        {r.degree_title && <p className="mt-3 text-[14px] text-ink-900">Degree: {r.degree_title}</p>}
      </section>
      <section>
        <Title>Credits</Title>
        {!r.categories.length ? <None>No categories set.</None> : (
          <table className="w-full" aria-label="Credits by category">
            <thead><tr><th scope="col">Category</th><th scope="col" className="text-right">Earned</th><th scope="col" className="text-right">Needed</th><th scope="col" className="w-28">Status</th></tr></thead>
            <tbody>
              {r.categories.map((c) => {
                const counted = c.match === "entry"; // lateral entry exemption or transferred credits (0940): counted in the total, nothing required
                return <tr key={c.name}><th scope="row">{c.name}</th><td className="text-right tabular-nums">{num(c.earned)}</td><td className="text-right tabular-nums">{counted ? "" : num(c.required)}</td><td>{counted ? "Counted" : Number(c.earned) >= Number(c.required) ? good("Met") : warn("Short")}</td></tr>;
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Clearance({ list }: { list: MyClearance[] }) {
  const due = list.filter((c) => c.status === "due"), rest = list.filter((c) => c.status === "pending");
  const order = [...due, ...rest, ...list.filter((c) => c.status !== "due" && c.status !== "pending")];
  return (
    <section>
      <Title>No dues</Title>
      {!list.length ? <None>Clearance has not started for your batch.</None> : (
        <>
          <p className="mb-3 text-[14px] text-ink-900">{!due.length && !rest.length ? good("Every department has cleared you.") : <>{due.length ? `Clear ${due.length === 1 ? "one due" : `${due.length} dues`} with the departments. ` : ""}{list[0].closes_on ? `Departments clear by ${day(list[0].closes_on)}.` : ""}</>}</p>
          <table className="w-full" aria-label="No dues">
            <thead><tr><th scope="col">Department</th><th scope="col">Status</th><th scope="col">Note</th></tr></thead>
            <tbody>{order.map((c) => <tr key={c.dept}><th scope="row">{c.dept}</th><td>{c.status === "clear" ? good("Clear") : c.status === "due" ? warn(`Due${c.amount ? ` ${inr(c.amount)}` : ""}`) : "Waiting"}</td><td>{c.note}</td></tr>)}</tbody>
          </table>
        </>
      )}
    </section>
  );
}
