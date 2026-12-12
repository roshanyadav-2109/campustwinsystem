import { AccessBeacon } from "@/components/access-beacon";
import { isFinance } from "@/lib/roles";
import Link from "@/components/ui/hover-link";
import { notFound } from "next/navigation";
import { getSession, getCurrentYear } from "@/lib/session";
import { guardTab } from "@/lib/access";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EMPTY_IDENTITY, EMPTY_PROFILE, getStudentRecord } from "@/lib/data/student-record";
import { EditIdentityButton, EditProfileButton } from "@/components/students/student-profile-edit";
import { fmtDay } from "@/components/fees/shared";
import { IdCardForStudent } from "@/components/students/id-cards";
import { untyped } from "@/lib/data/schedule";
import { StudentPhoto } from "@/components/students/student-photo";
import { AskTransfer } from "@/components/students/ask-transfer";
import { SignInHelp } from "@/components/sign-in-help";
import { StudentStatusPanel } from "@/components/students/student-status-panel";

// One student, everything in one place: admission, address, family,
// medical and, for the office and principal, identity and category.
const LEFT_LABEL: Record<string, string> = {
  transferred: "Left the institution", discontinued: "Discontinued", expelled: "Expelled", deceased: "Passed away", alumni: "Graduated / passed out",
};
const CATEGORY: Record<string, string> = { general: "General", sc: "SC", st: "ST", obc: "OBC", ews: "EWS" };

function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-[12px] text-ink-500">{k}</dt>
          <dd className="text-[14px] text-ink-900">{v === null || v === undefined || v === "" ? <span className="text-ink-500">Not recorded</span> : v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function StudentPage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await guardTab("/dashboard/students");
  if (denied) return denied;
  const { id } = await params;
  const studentId = Number(id);
  if (!Number.isInteger(studentId) || studentId <= 0) notFound();
  const [session, year] = await Promise.all([getSession(), getCurrentYear()]);
  const admin = !!session?.seesAll;
  const s = await getStudentRecord(studentId, year?.id ?? null, admin);
  if (!s) notFound();
  const p = s.profile ?? EMPTY_PROFILE;
  const canHelp = !!session && session.staffRole !== "management" && (session.isHead || session.erpCoordinator || session.staffRole === "office");
  const canEdit = (admin && session?.staffRole !== "management") || !!session?.isClassTeacher;
  // the office and finance go straight to this student's fees (the Fees page checks access itself)
  const canFees = !!session && isFinance(session) && session.school.modules?.fees !== false;
  const address = [p.address_line, p.city, p.state, p.pincode].filter(Boolean).join(", ");
  const permAddress = [p.perm_line1, p.perm_line2, p.perm_city, p.perm_district, p.perm_state, p.perm_pincode, p.perm_country].filter(Boolean).join(", ");
  const qual = [p.qual_exam, p.qual_board, p.qual_year, p.qual_roll_no && `Roll ${p.qual_roll_no}`].filter(Boolean).join(", ");
  const qualMarks = [p.qual_marks != null ? `${p.qual_marks}${p.qual_max_marks != null ? ` of ${p.qual_max_marks}` : ""}` : null, p.qual_cgpa != null ? `CGPA ${p.qual_cgpa}` : null, p.qual_percent != null ? `${p.qual_percent}%` : null].filter(Boolean).join(", ");
  let hasCard = false;
  type Susp = { suspended_from: string | null; suspended_until: string | null; suspension_note: string | null; provisional_until: string | null; provisional_note: string | null };
  let susp = null as Susp | null;
  if (admin) {
    const db = await untyped();
    const { data: sd } = await db.from("student").select("suspended_from, suspended_until, suspension_note, provisional_until, provisional_note").eq("id", s.id).maybeSingle();
    susp = (sd ?? null) as Susp | null;
    if (year) {
      const { count } = await db.from("id_card").select("id", { count: "exact", head: true }).eq("student_id", s.id).eq("academic_year_id", year.id).eq("status", "active");
      hasCard = (count ?? 0) > 0;
    }
  }

  return (
    <div>
      <AccessBeacon entity="Student profile" id={s.id} label={s.fullName} />
      <PageHeader
        title={s.fullName}
        description={[s.classLabel && `Class ${s.classLabel}`, s.rollNo && `Roll ${s.rollNo}`, `Admission no. ${s.admissionNo}`].filter(Boolean).join(" ")}
        actions={(canEdit || canFees) ? <span className="flex flex-wrap items-center gap-2">
          {canFees && <Link href={`/dashboard/fees?view=collect&student=${s.id}`} prefetch={false}
            className="inline-flex h-9 items-center rounded-sm border border-hair bg-surface px-3 text-[14px] font-medium text-ink-900 hover:bg-panel">Fees</Link>}
          {canEdit && <EditProfileButton studentId={s.id} profile={p} higherEd={!!session?.school.higherEd} />}
        </span> : undefined}
      />
      {LEFT_LABEL[s.status] && (
        <p className="mb-4 rounded-sm border border-hair bg-panel px-3 py-2 text-[14px] text-ink-900">
          {LEFT_LABEL[s.status]}{s.leftOn ? ` on ${fmtDay(s.leftOn)}` : ""}{s.exitRemark ? `: ${s.exitRemark}` : ""}.
        </p>
      )}
      {s.status === "suspended" && <p className="mb-4 rounded-sm border border-hair bg-panel px-3 py-2 text-[14px] text-ink-900">Suspended{susp?.suspended_until ? ` until ${fmtDay(susp.suspended_until)}` : ""}.</p>}
      {s.status === "completed_pending" && <p className="mb-4 rounded-sm border border-hair bg-panel px-3 py-2 text-[14px] text-ink-900">Studies over; backlogs or result pending.</p>}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {canEdit && <Card><CardHeader title="Photo" /><CardBody><StudentPhoto studentId={s.id} url={s.photoUrl} name={s.fullName} /></CardBody></Card>}
        {admin && session?.staffRole !== "management" && s.status === "active" && session?.school.higherEd && <AskTransfer studentId={s.id} />}
        {admin && session?.staffRole !== "management" && (
          <StudentStatusPanel studentId={s.id} status={s.status} suspendedFrom={susp?.suspended_from ?? null} suspendedUntil={susp?.suspended_until ?? null}
            suspensionNote={susp?.suspension_note ?? null} higherEd={!!session?.school.higherEd} edition={session?.school.edition} isHead={!!session?.isHead}
            canAct={session?.staffRole === "office" || !!session?.isHead || !!session?.erpCoordinator}
            provisionalUntil={susp?.provisional_until ?? null} provisionalNote={susp?.provisional_note ?? null} />
        )}
        <Card>
          <CardHeader title="Admission and personal" />
          <CardBody className="pt-1">
            <Facts rows={[
              ["Date of birth", s.dob ? fmtDay(s.dob) : null], ["Gender", s.gender ? s.gender[0].toUpperCase() + s.gender.slice(1) : null],
              ["Date of admission", p.admission_date ? fmtDay(p.admission_date) : null], ["Class at admission", p.admitted_class],
              ["Previous school", p.previous_school], ["Place of birth", p.place_of_birth],
              ["Nationality", p.nationality], ["Mother tongue", p.mother_tongue],
              ["Blood group", p.blood_group], ["House", p.house],
              ["Admission quota or category", p.admission_quota], ["Programme of admission", p.admission_programme],
            ]} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Family" />
          <CardBody className="space-y-4 pt-1">
            {s.guardians.length === 0 ? <p className="text-[14px] text-ink-500">No parent linked.</p> : (
              <ul className="space-y-2">{s.guardians.map((g, i) => (
                <li key={i} className="text-[14px] text-ink-900"><span className="font-medium">{g.name}</span>{g.relation ? ` (${g.relation})` : ""}
                  <span className="block text-[13px] text-ink-500">{[g.phone, g.email].filter(Boolean).join(" ") || "No contact recorded"}</span>
                  {canHelp && g.email && <span className="mt-1 block"><SignInHelp kind="guardian" id={g.id} name={g.name} compact /></span>}</li>
              ))}</ul>
            )}
            {s.siblings.length > 0 && (
              <div>
                <div className="mb-1 text-[12px] text-ink-500">Siblings here</div>
                <ul className="flex flex-wrap gap-2">{s.siblings.map((b) => (
                  <li key={b.id}><Link href={`/dashboard/students/${b.id}`} className="rounded-sm border border-hair px-2 py-1 text-[13px] text-[#2a5ee0] hover:bg-panel">{b.name}{b.classLabel ? `, ${b.classLabel}` : ""}</Link></li>
                ))}</ul>
              </div>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Address and contact" />
          <CardBody className="pt-1">
            <Facts rows={[["Current address", address || null],
              ["Permanent address", p.perm_same !== false ? (address ? "Same as current" : null) : permAddress || null],
              ["Student phone", s.phone], ["Student email", s.email]]} />
            {canHelp && s.email && <div className="mt-3"><SignInHelp kind="student" id={s.id} name={s.fullName} /></div>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Qualifying exam" />
          <CardBody className="pt-1"><Facts rows={[["Exam, board, year", qual || null], ["Marks", qualMarks || null]]} /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Medical and emergency" />
          <CardBody className="pt-1">
            <Facts rows={[["Allergies", p.allergies], ["Medical notes", p.medical_notes], ["Emergency contact", p.emergency_name], ["Emergency phone", p.emergency_phone]]} />
          </CardBody>
        </Card>
        {/* certificates are issued and recorded in Eternity Desk (0946); students and parents see theirs under Certificates */}
        {admin && session?.staffRole === "office" && s.status === "active" && <IdCardForStudent studentId={s.id} name={s.fullName} hasCard={hasCard} />}
        {admin && (() => {
          const idn = s.identity ?? EMPTY_IDENTITY;
          return (
            <Card>
              <CardHeader title="Identity and category" action={<EditIdentityButton studentId={s.id} identity={idn} higherEd={!!session?.school.higherEd} />} />
              <CardBody className="pt-1">
                <Facts rows={[
                  [session?.school.higherEd ? "APAAR / ABC ID" : "APAAR ID", idn.apaar_id], ["PEN (UDISE+)", idn.pen],
                  ["Aadhaar", idn.aadhaar_last4 ? `•••• •••• ${idn.aadhaar_last4}` : null], ["Category", idn.category ? CATEGORY[idn.category] : null],
                  ["Religion", idn.religion], ["Below poverty line", idn.bpl ? "Yes" : "No"],
                  ["Special needs", idn.special_needs ? (idn.special_needs_note || "Yes") : "No"],
                ]} />
                <p className="mt-3 text-[12px] text-ink-500">Office and principal only.</p>
              </CardBody>
            </Card>
          );
        })()}
      </div>
    </div>
  );
}
