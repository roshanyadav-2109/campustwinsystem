import { AccessBeacon } from "@/components/access-beacon";
import { showPhone } from "@/lib/phone";
import { Phone } from "@/ui/phone";
import { isFinance } from "@/lib/roles";
import { notFound } from "next/navigation";
import { getSession, getCurrentYear } from "@/lib/session";
import { guardTab } from "@/lib/access";
import { EMPTY_IDENTITY, EMPTY_PROFILE, getStudentRecord } from "@/lib/data/student-record";
import { EditIdentityButton, EditProfileButton } from "@/components/students/student-profile-edit";
import { fmtDay } from "@/components/fees/shared";
import { IdCardButton, RollsButton, TransferButton } from "@/components/lead/student-actions";
import { untyped } from "@/lib/data/schedule";
import { StudentPhoto } from "@/components/students/student-photo";
import { SignInHelp } from "@/components/sign-in-help";
import { ExtraDetails } from "@/components/students/extra-details";
import { extrasOf } from "@/lib/data/extras";
import { EmergencyCardButton } from "@/components/medical/emergency-card";
import { Btn, Chip, Face, PageHead } from "@/ui/parts";
import { genderLabel, relationGender } from "@/lib/gender";
import { FactsRow, FactsTable } from "@/ui/kit";
import tb from "@/components/teacher/teacher.module.css";

// One student, everything in one place: admission, address, family,
// medical and, for the office and principal, identity and category.
const LEFT_LABEL: Record<string, string> = {
  transferred: "Left the institution", discontinued: "Discontinued", expelled: "Expelled", deceased: "Passed away", alumni: "Graduated / passed out",
};
const IDENTITY = "Identity and category";
const CATEGORY: Record<string, string> = { general: "General", sc: "SC", st: "ST", obc: "OBC", ews: "EWS" };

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
  // kept from the institution's earlier software; the database shows only what this person may see
  const extras = await extrasOf("student_id", s.id);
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

  // contact and health first, only what is on record. The office and the head also see identity and category, and their own actions.
  const act = admin && session?.staffRole !== "management";
  const idn = admin ? s.identity ?? EMPTY_IDENTITY : null;
  const status = LEFT_LABEL[s.status] ? `${LEFT_LABEL[s.status]}${s.leftOn ? ` on ${fmtDay(s.leftOn)}` : ""}${s.exitRemark ? `: ${s.exitRemark}` : ""}`
    : s.status === "suspended" ? `Suspended${susp?.suspended_until ? ` until ${fmtDay(susp.suspended_until)}` : ""}` : s.status === "completed_pending" ? "Studies over, result pending" : null;
  const blocks: [string, [string, React.ReactNode][]][] = [
    ["Medical and emergency", [["Blood group", p.blood_group], ["Allergies", p.allergies], ["Medical notes", p.medical_notes], ["Emergency contact", p.emergency_name], ["Emergency phone", showPhone(p.emergency_phone)]]],
    ["Address and contact", [["Current address", address], ["Permanent address", p.perm_same !== false ? (address ? "Same as current" : null) : permAddress], ["Primary phone", showPhone(s.phone)], ["Student email", s.email]]],
    ["Admission and personal", [["Date of admission", p.admission_date ? fmtDay(p.admission_date) : null], ["Class at admission", p.admitted_class], ["Previous school", p.previous_school],
      ["Place of birth", p.place_of_birth], ["Nationality", p.nationality], ["Mother tongue", p.mother_tongue], ["House", p.house], ["Admission quota", p.admission_quota], ["Programme", p.admission_programme]]],
    ["Qualifying exam", [["Exam", qual], ["Marks", qualMarks]]],
    ...(idn ? [[IDENTITY, [[session?.school.higherEd ? "APAAR or ABC ID" : "APAAR ID", idn.apaar_id], ["PEN (UDISE+)", idn.pen], ["Aadhaar, last 4", idn.aadhaar_last4], ["Category", idn.category ? CATEGORY[idn.category] : null],
      ["Religion", idn.religion], ["Below poverty line", idn.bpl ? "Yes" : null], ["Special needs", idn.special_needs ? idn.special_needs_note || "Yes" : null]]] as [string, [string, React.ReactNode][]]] : []),
  ];
  const known = blocks.map(([title, rows]) => [title, rows.filter(([, v]) => !!v)] as const);
  const empty = known.filter(([title, rows]) => !rows.length && title !== IDENTITY).map(([title]) => title);
  return (
    <div>
      <AccessBeacon entity="Student profile" id={s.id} label={s.fullName} />
      <PageHead title={s.fullName} back={{ href: "/dashboard/students", label: "Students" }} sub={status ? <Chip tone="bad">{status}</Chip> : undefined}>
        {canFees && <Btn href={`/dashboard/fees?view=collect&student=${s.id}`}>Fees</Btn>}
        {act && s.status === "active" && session?.school.higherEd && <TransferButton studentId={s.id} />}
        {/* certificates are issued and recorded in Eternity Desk (0946); students and parents see theirs under Certificates */}
        {admin && session?.staffRole === "office" && s.status === "active" && <IdCardButton studentId={s.id} name={s.fullName} hasCard={hasCard} />}
        {act && (session?.staffRole === "office" || session?.isHead || session?.erpCoordinator) && (
          <RollsButton studentId={s.id} status={s.status} suspendedFrom={susp?.suspended_from ?? null} suspendedUntil={susp?.suspended_until ?? null} suspensionNote={susp?.suspension_note ?? null}
            higherEd={!!session?.school.higherEd} edition={session?.school.edition} isHead={!!session?.isHead} provisionalUntil={susp?.provisional_until ?? null} provisionalNote={susp?.provisional_note ?? null} />
        )}
        {/* schools: the principal opens the emergency card too, each opening is logged (1171) */}
        {session?.staffRole === "principal" && !session.school.higherEd && <EmergencyCardButton studentId={s.id} size="md" />}
        {canEdit && <EditProfileButton studentId={s.id} profile={p} higherEd={!!session?.school.higherEd} />}
      </PageHead>
      <FactsRow facts={[["Class", s.classLabel], ["Roll", s.rollNo], ["Admission no", s.admissionNo], ["Date of birth", s.dob ? fmtDay(s.dob) : null], ["Gender", genderLabel(s.gender) || null], ["Provisional until", susp?.provisional_until ? fmtDay(susp.provisional_until) : null]]} />
      <div className="mb-6">{canEdit ? <StudentPhoto studentId={s.id} url={s.photoUrl} name={s.fullName} gender={s.gender} /> : <Face name={s.fullName} photo={s.photoUrl} gender={s.gender} official={false} size={72} />}</div>
      <section className="mb-8">
        <h2 className="ct-h2 mb-3">Family</h2>
        {s.guardians.length ? (
          <table className={`w-full text-left ${tb.table}`}>
            <thead><tr><th>Name</th><th>Relation</th><th>Phone</th><th className="max-lg:hidden">Email</th></tr></thead>
            <tbody>{s.guardians.map((g) => (
              <tr key={g.id}><th scope="row" className="font-normal"><span className="flex items-center gap-3"><Face name={g.name} gender={relationGender(g.relation)} official={false} size={28} />{g.name}</span>{canHelp && g.email && <span className="mt-1 block"><SignInHelp kind="guardian" id={g.id} name={g.name} compact /></span>}</th>
                <td>{g.relation ?? ""}</td><td className="whitespace-nowrap tabular-nums">{g.phone ? <Phone value={g.phone} /> : "No phone"}</td><td className="max-lg:hidden">{g.email ?? ""}</td></tr>
            ))}</tbody>
          </table>
        ) : <p>No parent linked</p>}
        {s.siblings.length > 0 && (
          <p className="mt-3 flex flex-wrap items-center gap-2"><span>Brothers and sisters here</span>
            {s.siblings.map((b) => <Btn key={b.id} size={28} href={`/dashboard/students/${b.id}`}><Face name={b.name} photo={b.photo} gender={b.gender} official={false} size={24} still />{b.name}{b.classLabel ? `, ${b.classLabel}` : ""}</Btn>)}</p>
        )}
      </section>
      <div className="gap-x-8 lg:columns-2">
        {known.filter(([title, rows]) => rows.length || title === IDENTITY).map(([title, rows]) => (
          <section key={title} className="mb-8 break-inside-avoid">
            <div className="mb-3 flex items-center gap-3"><h2 className="ct-h2 mr-auto">{title}</h2>{title === IDENTITY && idn && <EditIdentityButton studentId={s.id} identity={idn} higherEd={!!session?.school.higherEd} />}</div>
            {rows.length ? <FactsTable facts={[...rows]} /> : <p>Nothing recorded yet</p>}
          </section>
        ))}
        <ExtraDetails rows={extras} canEdit={session?.staffRole === "office"} />
      </div>
      {canHelp && s.email && <div className="mb-6"><SignInHelp kind="student" id={s.id} name={s.fullName} /></div>}
      {empty.length > 0 && <p>Not recorded: {empty.join(", ")}</p>}
    </div>
  );
}
