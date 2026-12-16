import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatCard } from "@/components/dashboards/parts";
import {
  getAffairsSummary, getCoeSummary, getDepartmentDetail, getDepartmentSummary, getFacultyDay, getFinanceSummary, getHeadSummary,
  getMentees, getRegistrarSummary, getWardenSummary,
} from "@/components/dashboards/higher-ed/data";
import { MenteeNote } from "@/components/dashboards/higher-ed/mentee-note";

// Dashboard parts for college and university positions. Each part is one
// database call (migration 0251) and streams in on its own.

const inr = (n: number | null | undefined) => "₹" + Math.round(Number(n ?? 0)).toLocaleString("en-IN");
const pct = (n: number | null | undefined) => (n == null ? "—" : `${Number(n).toFixed(1)}%`);
const th = "py-1.5 pr-3 text-left text-[12px] font-semibold text-ink-700";
const td = "py-1.5 pr-3 text-[13px] text-ink-900 tabular";

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>;
}
function Steps({ steps }: { steps: { label: string; done: number; of?: number }[] }) {
  return (
    <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-7">
      {steps.map((s) => {
        const full = s.of != null ? s.of > 0 && s.done >= s.of : s.done > 0;
        return (
          <li key={s.label} className={`rounded-sm border p-2 ${full ? "border-[#9fd3b0] bg-[#f1faf4]" : "border-hair bg-white"}`}>
            <div className="text-[12px] text-ink-700">{s.label}</div>
            <div className="text-[16px] font-semibold tabular text-ink-900">{s.of != null ? `${s.done} / ${s.of}` : s.done}</div>
          </li>
        );
      })}
    </ol>
  );
}
export function PanelSkeleton() {
  return <div className="mb-5 h-[140px] animate-pulse rounded-md border border-hair bg-surface" />;
}

// ---------- head ----------
// the head follows the exam cell's progress here and opens published results (1004: exam-cell work is the exam cell's own)
export async function HeadPanel({ schoolId }: { schoolId: number }) {
  const s = await getHeadSummary(schoolId);
  if (!s) return null;
  return (
    <>
      <Grid>
        <StatCard label="Students this semester" value={s.departments.reduce((a, d) => a + d.students, 0)} href="/dashboard/students" />
        <StatCard label="Below the attendance minimum" value={s.departments.reduce((a, d) => a + d.short, 0)} tone={s.departments.some((d) => d.short > 0) ? "watch" : "up"} sub={`Minimum ${s.attendance_minimum}%`} href="/dashboard/lectures" />
        <StatCard label="Fees collected this month" value={inr(s.collected_month)} href="/dashboard/fees" />
        <StatCard label="Fees overdue" value={inr(s.fees?.overdue)} tone={(s.fees?.overdue ?? 0) > 0 ? "down" : "up"} href="/dashboard/fees" />
      </Grid>
      <Card className="mb-5">
        <CardHeader title="Departments" />
        <CardBody className="overflow-x-auto pt-1">
          {s.departments.length === 0 ? <p className="text-[13px] text-ink-500">No departments set up yet.</p> : (
            <table className="w-full min-w-[600px]">
              <thead><tr><th className={th}>Department</th><th className={th}>Students</th><th className={th}>Students per teacher</th><th className={th}>Attendance</th><th className={th}>Below minimum</th><th className={th}>Pass rate (last results)</th></tr></thead>
              <tbody>{s.departments.map((d) => (
                <tr key={d.id} className="border-t border-hair">
                  <td className="py-1.5 pr-3 text-[13px] text-ink-900">{d.name}</td><td className={td}>{d.students}</td><td className={td}>{d.faculty ? Math.round(d.students / d.faculty) : "—"}</td><td className={td}>{pct(d.attendance)}</td>
                  <td className={td}>{d.short}</td><td className={td}>{pct(d.pass_pct)}</td>
                </tr>))}</tbody>
            </table>
          )}
        </CardBody>
      </Card>
      <div className="mb-5 grid gap-5">
        <Card>
          <CardHeader title={s.exam ? s.exam.session : "No exam session this year"} action={<Link href="/dashboard/results" className="text-[13px] text-[#2a5ee0] hover:underline">Results</Link>} />
          {s.exam && <CardBody className="pt-1"><Steps steps={[
            { label: "Registered", done: s.exam.registrations }, { label: "Hall tickets", done: s.exam.admit_cards },
            { label: "Papers ready", done: s.exam.papers_ready, of: s.exam.papers }, { label: "Papers held", done: s.exam.papers_held, of: s.exam.papers },
            { label: "Scripts marked", done: s.exam.scripts_marked, of: s.exam.scripts }, { label: "Results", done: s.exam.published ? 1 : 0, of: 1 },
          ]} /></CardBody>}
        </Card>
      </div>
      <Card className="mb-5">
        <CardHeader title="Workload" action={<Link href="/dashboard/workload" className="text-[13px] text-[#2a5ee0] hover:underline">Workload</Link>} />
        <CardBody className="pt-1 text-[13px] text-ink-900">
          {s.overloaded > 0 ? `${s.overloaded} teacher${s.overloaded === 1 ? " has" : "s have"} more than 24 periods a week.` : "No teacher has more than 24 periods a week."}
        </CardBody>
      </Card>
    </>
  );
}

// ---------- registrar ----------
export async function RegistrarPanel() {
  const s = await getRegistrarSummary();
  if (!s) return null;
  return (
    <Card className="mb-5">
      <CardHeader title="Requests waiting" />
      <CardBody className="pt-1">
        <Grid>
          <StatCard label="Letters to issue" value={s.letters_pending} tone={s.letters_pending ? "watch" : "up"} href="/dashboard/fees" />
          <StatCard label="Transcripts requested" value={s.transcripts_pending} tone={s.transcripts_pending ? "watch" : "up"} href="/dashboard/transcripts" />
          <StatCard label="Transfers out / in" value={`${s.transfers_out} / ${s.transfers_in}`} href="/dashboard/students" />
          <StatCard label="Certificates issued this month" value={s.certificates_month} href="/dashboard/students" />
        </Grid>
      </CardBody>
    </Card>
  );
}

// ---------- finance officer ----------
export async function FinancePanel() {
  const s = await getFinanceSummary();
  if (!s) return null;
  return (
    <Card className="mb-5">
      <CardHeader title="Fee collection" action={<Link href="/dashboard/fees" className="text-[13px] text-[#2a5ee0] hover:underline">Fees</Link>} />
      <CardBody className="pt-1">
        <Grid>
          <StatCard label="Collected today" value={inr(s.today)} />
          <StatCard label="Collected this month" value={inr(s.month)} />
          <StatCard label="Refunds this month" value={inr(s.refunds_month)} />
          <StatCard label="Students with overdue fees" value={s.overdue_students} tone={s.overdue_students ? "down" : "up"} />
        </Grid>
        <div className="text-[13px] font-semibold text-ink-900">Overdue, by how late</div>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([["Up to 30 days", s.ageing.d30], ["31–60 days", s.ageing.d60], ["61–90 days", s.ageing.d90], ["Over 90 days", s.ageing.over90]] as const).map(([l, v]) => (
            <div key={l} className="rounded-sm border border-hair bg-white p-2"><div className="text-[12px] text-ink-700">{l}</div><div className="text-[15px] font-semibold tabular">{inr(v)}</div></div>
          ))}
        </div>
        <p className="mt-3 text-[13px] text-ink-700">{s.concessions} concession{s.concessions === 1 ? "" : "s"} this year {s.letters_pending} fee letter{s.letters_pending === 1 ? "" : "s"} waiting.</p>
      </CardBody>
    </Card>
  );
}

// ---------- controller of examinations ----------
export async function CoePanel() {
  const s = await getCoeSummary();
  if (!s) return null;
  return (
    <Card className="mb-5">
      <CardHeader title="Exam sessions this year" action={<Link href="/dashboard/exam-cell" className="text-[13px] text-[#2a5ee0] hover:underline">Exam cell</Link>} />
      <CardBody className="grid gap-4 pt-1">
        {s.sessions.length === 0 && <p className="text-[13px] text-ink-500">No exam sessions this year yet.</p>}
        {s.sessions.map((x) => (
          <div key={x.id}>
            <div className="mb-1.5 text-[14px] font-semibold text-ink-900">{x.name}{x.shortage_allowed ? <span className="ml-2 text-[12px] font-normal text-ink-500">{x.shortage_allowed} allowed despite shortage</span> : null}</div>
            <Steps steps={[
              { label: "Registered", done: x.registrations }, { label: "Hall tickets", done: x.admit_cards },
              { label: "Papers received", done: x.papers_received, of: x.papers }, { label: "Exams held", done: x.papers_held, of: x.papers },
              { label: "Evaluated", done: x.evaluated, of: x.scripts }, { label: "Moderated", done: x.moderated, of: x.scripts },
              { label: "Published", done: x.published ? 1 : 0, of: 1 },
            ]} />
          </div>
        ))}
        <div className="grid grid-cols-3 gap-3">
          <StatCard label="Revaluation requests" value={s.reval_pending} tone={s.reval_pending ? "watch" : "up"} href="/dashboard/revaluation" />
          <StatCard label="Supplementary to publish" value={s.supp_pending} href="/dashboard/supplementary" />
          <StatCard label="Transcripts requested" value={s.transcripts_pending} href="/dashboard/transcripts" />
        </div>
      </CardBody>
    </Card>
  );
}

// ---------- dean of students ----------
export async function AffairsPanel() {
  const s = await getAffairsSummary();
  if (!s) return null;
  return (
    <Card className="mb-5">
      <CardHeader eyebrow="Dean of Students" title="Hostels, TALK and student requests" />
      <CardBody className="pt-1">
        <Grid>
          <StatCard label="Hostel beds taken" value={`${s.occupied} / ${s.beds}`} href="/dashboard/hostel" />
          <StatCard label="Out of hostel now" value={s.out_now} sub={s.late ? `${s.late} late back` : undefined} tone={s.late ? "down" : "up"} href="/dashboard/hostel" />
          <StatCard label="TALK posts reported" value={s.talk_flags} tone={s.talk_flags ? "watch" : "up"} href="/dashboard/talk" />
          <StatCard label="Outing requests waiting" value={s.passes_pending} href="/dashboard/hostel" />
        </Grid>
        <div className="text-[13px] font-semibold text-ink-900">Student requests waiting</div>
        <ul className="mt-1 grid gap-1 text-[13px] text-ink-900 sm:grid-cols-2">
          <li>Attendance corrections: <span className="tabular">{s.corrections_pending}</span></li>
          <li>Attendance relaxations: <span className="tabular">{s.relaxations_pending}</span></li>
          <li>Letters (bonafide, fee): <span className="tabular">{s.letters_pending}</span></li>
          <li>Transcripts: <span className="tabular">{s.transcripts_pending}</span></li>
        </ul>
      </CardBody>
    </Card>
  );
}

// ---------- warden ----------
export async function WardenPanel() {
  const rows = await getWardenSummary();
  if (!rows || rows.length === 0) return null;
  return (
    <Card className="mb-5">
      <CardHeader title="Your hostels" action={<Link href="/dashboard/hostel" className="text-[13px] text-[#2a5ee0] hover:underline">Hostel</Link>} />
      <CardBody className="grid gap-3 pt-1">
        {rows.map((h) => (
          <div key={h.hostel} className="rounded-sm border border-hair bg-white p-3 text-[13px] text-ink-900">
            <div className="font-semibold">{h.hostel}</div>
            <div className="mt-1 tabular">Beds {h.occupied} / {h.beds} out now {h.out_now} requests waiting {h.pending}</div>
            {h.late.length > 0 && <div className="mt-1 text-down">Late back: {h.late.map((x) => x.name).join(", ")}</div>}
          </div>
        ))}
      </CardBody>
    </Card>
  );
}

// ---------- HoD / Dean / coordinator: their area ----------
export async function DepartmentNumbers({ dean }: { dean: boolean }) {
  const s = await getDepartmentSummary();
  if (!s) return null;
  return (
    <div className="mt-4 grid gap-4">
      {dean && s.departments.length > 1 && (
        <div>
          <div className="mb-1 text-[13px] font-semibold text-ink-900">Departments compared (attendance this semester)</div>
          <div className="flex flex-wrap gap-2">{s.departments.map((d) => <span key={d.name} className="rounded-sm border border-hair bg-white px-2 py-1 text-[13px] tabular">{d.name}: {pct(d.attendance)}</span>)}</div>
        </div>
      )}
      <div className="overflow-x-auto">
        <div className="mb-1 text-[13px] font-semibold text-ink-900">Courses</div>
        {s.courses.length === 0 ? <p className="text-[13px] text-ink-500">No courses this semester yet.</p> : (
          <table className="w-full min-w-[560px]">
            <thead><tr><th className={th}>Course</th><th className={th}>Attendance</th><th className={th}>Below minimum</th><th className={th}>Pass rate</th><th className={th}>Syllabus covered</th></tr></thead>
            <tbody>{s.courses.map((c) => (
              <tr key={c.label} className="border-t border-hair"><td className="py-1.5 pr-3 text-[13px]">{c.label}</td><td className={td}>{pct(c.attendance)}</td>
                <td className={td}>{c.short}</td><td className={td}>{pct(c.pass_pct)}</td><td className={td}>{pct(c.coverage)}</td></tr>))}</tbody>
          </table>
        )}
      </div>
      <div className="overflow-x-auto">
        <div className="mb-1 text-[13px] font-semibold text-ink-900">Faculty</div>
        {s.faculty.length === 0 ? <p className="text-[13px] text-ink-500">No teachers allotted yet.</p> : (
          <table className="w-full min-w-[480px]">
            <thead><tr><th className={th}>Teacher</th><th className={th}>Periods a week</th><th className={th}>Pass rate</th><th className={th}>Scripts to mark</th></tr></thead>
            <tbody>{s.faculty.map((f) => (
              <tr key={f.name} className="border-t border-hair"><td className="py-1.5 pr-3 text-[13px]">{f.name}</td>
                <td className={td}>{f.periods}{f.periods > 24 ? " (over 24)" : ""}</td><td className={td}>{pct(f.pass_pct)}</td><td className={td}>{f.scripts_pending}</td></tr>))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}
// The department home's own overview (1012): who is below the attendance minimum, the results as a whole, who teaches what.
export async function DepartmentDetail() {
  const d = await getDepartmentDetail();
  if (!d) return null;
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <div className="rounded-sm border border-hair bg-white p-3">
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-[13px] font-semibold text-ink-900">Students below {d.minimum}% attendance</div>
          <div className="text-[12px] text-ink-500 tabular">{d.short_total} of {d.students}{d.average != null ? `, average ${pct(d.average)}` : ""}</div>
        </div>
        {d.short.length === 0 ? <p className="mt-2 text-[13px] text-ink-500">Nobody is below the minimum this semester.</p> : (
          <table className="mt-2 w-full">
            <tbody>{d.short.map((x) => (
              <tr key={x.id} className="border-t border-hair">
                <td className="py-1.5 pr-3 text-[13px]"><Link href={`/dashboard/progress?studentId=${x.id}`} className="text-[#2a5ee0] hover:underline">{x.name}</Link>{x.roll ? <span className="ml-2 text-[12px] text-ink-500">{x.roll}</span> : null}</td>
                <td className="py-1.5 pr-3 text-[12px] text-ink-700">{x.section ?? ""}</td>
                <td className={`${td} text-right`}>{pct(x.pct)}</td></tr>))}</tbody>
          </table>
        )}
        {d.short_total > d.short.length && <p className="mt-2 text-[12px] text-ink-500">The {d.short.length} lowest are shown.</p>}
      </div>
      <div className="grid content-start gap-4">
        <div className="rounded-sm border border-hair bg-white p-3">
          <div className="flex items-baseline justify-between gap-2">
            <div className="text-[13px] font-semibold text-ink-900">Latest published results</div>
            <Link href="/dashboard/results" className="text-[12px] text-[#2a5ee0] hover:underline">Results</Link>
          </div>
          {!d.results ? <p className="mt-2 text-[13px] text-ink-500">No results published yet.</p> : (
            <>
              <div className="mt-1 text-[22px] font-semibold tabular text-ink-900">{pct(d.results.pass_pct)}<span className="ml-2 text-[12px] font-normal text-ink-700">{d.results.passed} of {d.results.appeared} papers passed</span></div>
              {d.results.weakest.length > 0 && <p className="mt-1 text-[12px] text-ink-700">Lowest pass rate: {d.results.weakest.map((w) => `${w.label} ${pct(w.pass_pct)}`).join("; ")}</p>}
            </>
          )}
        </div>
        <div className="rounded-sm border border-hair bg-white p-3">
          <div className="flex items-baseline justify-between gap-2">
            <div className="text-[13px] font-semibold text-ink-900">Who teaches what</div>
            <Link href="/dashboard/allotments" className="text-[12px] text-[#2a5ee0] hover:underline">Allotments</Link>
          </div>
          {d.teaching.length === 0 ? <p className="mt-2 text-[13px] text-ink-500">No teachers allotted yet.</p> : (
            <ul className="mt-2 grid gap-1.5">{d.teaching.map((t) => (
              <li key={t.teacher} className="text-[13px] text-ink-900"><span className="font-medium">{t.teacher}</span>
                <span className="text-ink-700">: {t.items.map((i) => `${i.subject}${i.section ? ` (${i.section})` : ""}`).join(", ")}</span></li>))}</ul>
          )}
        </div>
      </div>
    </div>
  );
}

export async function DepartmentTiles() {
  const s = await getDepartmentSummary();
  const short = s ? s.courses.reduce((a, c) => a + c.short, 0) : 0;
  const withPass = s ? s.courses.filter((c) => c.pass_pct != null) : [];
  const avgPass = withPass.length ? withPass.reduce((a, c) => a + (c.pass_pct ?? 0), 0) / withPass.length : null;
  return (
    <>
      <Link href="/dashboard/lectures" className="rounded-sm border border-hair bg-white p-3 hover:bg-panel">
        <div className="text-[22px] font-semibold tabular text-ink-900">{short}</div>
        <div className="text-[12px] text-ink-700">Below the attendance minimum (counted once per student per course)</div>
      </Link>
      <Link href="/dashboard/results" className="rounded-sm border border-hair bg-white p-3 hover:bg-panel">
        <div className="text-[22px] font-semibold tabular text-ink-900">{pct(avgPass)}</div>
        <div className="text-[12px] text-ink-700">Average pass rate (last results)</div>
      </Link>
    </>
  );
}

// ---------- mentor ----------
export async function MenteesPanel() {
  const rows = await getMentees();
  if (!rows || rows.length === 0) return null;
  return (
    <Card className="mb-5">
      <CardHeader eyebrow="Mentoring" title={`My mentees (${rows.length})`} />
      <CardBody className="overflow-x-auto pt-1">
        <table className="w-full min-w-[640px]">
          <thead><tr><th className={th}>Student</th><th className={th}>Attendance</th><th className={th}>Backlogs</th><th className={th}>CGPA</th><th className={th}>Fees overdue</th><th className={th}>Last note</th></tr></thead>
          <tbody>{rows.map((m) => (
            <tr key={m.id} className="border-t border-hair align-top">
              <td className="py-1.5 pr-3 text-[13px]">{m.name}<div className="text-[12px] text-ink-500">{m.admission_no}</div></td>
              <td className={td}>{pct(m.attendance)}</td>
              <td className={td}>{m.backlogs ?? "—"}</td>
              <td className={td}>{m.cgpa.length ? m.cgpa.map((c) => Number(c).toFixed(2)).join(" → ") : "—"}</td>
              <td className={td}>{m.dues > 0 ? inr(m.dues) : "—"}</td>
              <td className="py-1.5 pr-3 text-[13px] text-ink-900"><MenteeNote studentId={m.id} last={m.last_note?.note ?? null} /></td>
            </tr>))}</tbody>
        </table>
      </CardBody>
    </Card>
  );
}

// ---------- a teacher's day ----------
export async function TodayStrip() {
  const d = await getFacultyDay();
  if (!d) return null;
  const notMarked = d.lectures.filter((l) => !l.marked).length;
  return (
    <Card className="mb-5">
      <CardHeader title={d.lectures.length ? `${d.lectures.length} lecture${d.lectures.length === 1 ? "" : "s"} today` : "No lectures today"} />
      <CardBody className="pt-1">
        {d.lectures.length > 0 && (
          <ul className="mb-3 flex flex-wrap gap-2">{d.lectures.map((l) => (
            <li key={`${l.period}-${l.section}`} className={`rounded-sm border px-2 py-1 text-[13px] ${l.marked ? "border-hair bg-white" : "border-[#f0c36d] bg-[#fff8e8]"}`}>
              Period {l.period} {l.subject ?? "—"} {l.section}{l.room ? ` ${l.room}` : ""}{l.marked ? "" : " attendance not marked"}
            </li>))}</ul>
        )}
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-900">
          <Link href="/dashboard/lectures" className="hover:underline">Attendance not marked: <b className="tabular">{notMarked}</b></Link>
          <Link href="/dashboard/scripts" className="hover:underline">Scripts to mark: <b className="tabular">{d.scripts_pending}</b></Link>
          <Link href="/dashboard/discuss" className="hover:underline">Board questions waiting for a teacher: <b className="tabular">{d.board_unanswered}</b></Link>
        </div>
      </CardBody>
    </Card>
  );
}

// The librarian's day: books out, overdue, issued and returned today, holds waiting (row rules give the librarian the library).
export async function LibrarianPanel() {
  const { createClient } = await import("@/lib/supabase/server");
  const supabase = await createClient();
  const { todayIST } = await import("@/components/fees/shared");
  const today = todayIST();
  const head = { count: "exact" as const, head: true };
  const [out, overdue, issued, returned, holds] = await Promise.all([
    supabase.schema("ops").from("library_issue" as never).select("id", head).is("returned_on", null),
    supabase.schema("ops").from("library_issue" as never).select("id", head).is("returned_on", null).lt("due_on", today),
    supabase.schema("ops").from("library_issue" as never).select("id", head).eq("issued_on", today),
    supabase.schema("ops").from("library_issue" as never).select("id", head).eq("returned_on", today),
    supabase.schema("ops").from("library_hold" as never).select("id", head).in("status", ["waiting", "ready"]),
  ]);
  return (
    <Card className="mb-5">
      <CardHeader title="Library today" action={<Link href="/dashboard/library" className="text-[13px] text-[#2a5ee0] hover:underline">Issue or return a book</Link>} />
      <CardBody>
        <Grid>
          <StatCard label="Books out now" value={out.count ?? 0} href="/dashboard/library" />
          <StatCard label="Overdue" value={overdue.count ?? 0} tone={overdue.count ? "down" : "up"} href="/dashboard/library" />
          <StatCard label="Issued / returned today" value={`${issued.count ?? 0} / ${returned.count ?? 0}`} href="/dashboard/library" />
          <StatCard label="Holds waiting" value={holds.count ?? 0} tone={holds.count ? "watch" : "ink"} href="/dashboard/library" />
        </Grid>
      </CardBody>
    </Card>
  );
}
