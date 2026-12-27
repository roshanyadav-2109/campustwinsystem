// Personal details as the fields of a filled-in form (details-form.tsx): section, name, what is on record. The office holds most
// of them; the few a student may change carry `edit`.
import { showPhone } from "@/lib/phone";
import { genderLabel } from "@/lib/gender";
import { completeness, type MyProfile } from "@/lib/data/my-profile";
import type { MyDetails } from "@/app/dashboard/details/actions";
import type { DetailField, OwnField } from "./details-form";

const CATEGORY: Record<string, string> = { general: "General", sc: "SC", st: "ST", obc: "OBC", ews: "EWS" };
const MINORITY: Record<string, string> = { none: "No", muslim: "Muslim", christian: "Christian", sikh: "Sikh", buddhist: "Buddhist", parsi: "Parsi", jain: "Jain" };
const cap = (s: string | null | undefined) => (s ? s[0].toUpperCase() + s.slice(1) : null);
function day(iso: string | null | undefined) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export type Fix = { href: string; label: string };
/** need: its name in the list of important details (completeness) */
type Line = { section: string; label: string; value: string | number | null | undefined; need?: string; edit?: OwnField; staffId?: number | null };

/** p: what the office holds. d: the signed-in student's own page (never for a parent), which adds what they may change. */
export function detailFields({ p, d, higherEd, yearWord }: { p: MyProfile | null; d: MyDetails | null; higherEd: boolean; yearWord: string }): { fields: DetailField[]; missing: string[]; percent: number | null } {
  const pr = p?.profile, id = p?.identity;
  const done = p ? completeness(p, higherEd) : null;
  const missing = new Set(done?.missing ?? []);
  const address = [pr?.address_line, pr?.city, pr?.state, pr?.pincode].filter(Boolean).join(", ");
  const perm = pr?.perm_same === false
    ? [pr.perm_line1, pr.perm_line2, pr.perm_city, pr.perm_district, pr.perm_state, pr.perm_pincode, pr.perm_country].filter(Boolean).join(", ")
    : address ? "Same as current address" : "";
  const marks = [pr?.qual_marks != null ? `${pr.qual_marks}${pr.qual_max_marks != null ? ` of ${pr.qual_max_marks}` : ""}` : null,
    pr?.qual_cgpa != null ? `CGPA ${pr.qual_cgpa}` : null].filter(Boolean).join(", ");
  // the percentage of the qualifying exam: as recorded, else worked out from its marks
  const out = Number(pr?.qual_max_marks), examPercent = pr?.qual_percent != null ? Number(pr.qual_percent)
    : pr?.qual_marks != null && out > 0 ? Math.round((10000 * Number(pr.qual_marks)) / out) / 100 : null;
  const A = "Admission", P = "Personal", C = "Address and contact", Q = higherEd ? "Previous study" : "Previous school", I = "IDs", H = "Health";

  // in the order of the sections: rows of one section stand together
  const lines: Line[] = [
    { section: P, label: "Name", value: d?.name ?? p?.name },
    { section: P, label: "Date of birth", value: day(d?.dob ?? p?.dob), need: "date of birth" },
    { section: P, label: "Gender", value: genderLabel(d?.gender ?? p?.gender) || null, need: "gender" },
  ];
  if (p) lines.push(
    { section: P, label: "Blood group", value: pr?.blood_group, need: "blood group" },
    { section: P, label: "Place of birth", value: pr?.place_of_birth },
    { section: P, label: "Nationality", value: pr?.nationality, need: "nationality" },
    { section: P, label: "Mother tongue", value: pr?.mother_tongue, need: "mother tongue" },
    { section: P, label: "Religion", value: id?.religion, need: "religion" },
    { section: P, label: "Category", value: id?.category ? CATEGORY[id.category] ?? id.category : null, need: "category" },
    { section: P, label: "Minority", value: id?.minority ? MINORITY[id.minority] ?? id.minority : null },
  );
  lines.push({ section: A, label: "Admission number", value: d?.admissionNo ?? p?.admission_no });
  if (p && higherEd) lines.push({ section: A, label: "University registration number", value: p.university_reg_no });
  lines.push(
    { section: A, label: "Roll number", value: d?.rollNo ?? p?.roll_no },
    { section: A, label: higherEd ? "Programme and section" : "Class and section", value: p?.class ?? d?.classSection },
  );
  if (d) lines.push({ section: A, label: "Class teacher", value: d.classTeacher, staffId: d.classTeacherId });
  lines.push({ section: A, label: yearWord, value: d?.schoolYear ?? p?.year });
  if (p) lines.push(
    { section: A, label: "Date of admission", value: day(pr?.admission_date), need: "date of admission" },
    { section: A, label: higherEd ? "Programme at admission" : "Class at admission", value: pr?.admitted_class },
    { section: A, label: "Medium", value: pr?.medium },
    { section: A, label: "Stream", value: pr?.stream },
    { section: A, label: "House", value: pr?.house },
    { section: A, label: "Admission quota or category", value: pr?.admission_quota, need: "admission quota or category" },
    { section: A, label: "Programme of admission", value: pr?.admission_programme },
  );
  lines.push(
    { section: C, label: "Phone", value: showPhone(d ? d.phone : p?.phone), need: "phone number", edit: d ? { kind: "phone" } : undefined },
    { section: C, label: d ? "Email, used to sign in" : "Email", value: d ? d.email : p?.email, need: "email" },
  );
  if (p) lines.push(
    { section: C, label: "Current address", value: address, need: ["address", "pincode", "city"].find((m) => missing.has(m)) ?? "address" },
    { section: C, label: "Permanent address", value: perm, need: "permanent address" },
    { section: C, label: "Emergency contact", value: [pr?.emergency_name, showPhone(pr?.emergency_phone)].filter(Boolean).join(", "), need: "emergency contact" },
  );
  // Father, mother and guardian each in their own block with the same boxes (owner, 27 Dec 2026). Held by the office: a parent
  // signs in with that email, so a student never changes it. People on record are placed by their relation, else by their name.
  const same = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");
  const people = [...new Set([...(d?.parents ?? []).map((g) => g.id), ...(p?.guardians ?? []).map((g) => g.id)])].map((gid) => {
    const mine = d?.parents.find((x) => x.id === gid), held = p?.guardians.find((x) => x.id === gid);
    const name = mine?.name ?? held?.name ?? "", relation = (mine?.relation ?? held?.relation ?? "").trim().toLowerCase();
    const who = /^(father|dad)$/.test(relation) ? "Father" : /^(mother|mom|mum)$/.test(relation) ? "Mother"
      : !relation && same(name, pr?.father_name) ? "Father" : !relation && same(name, pr?.mother_name) ? "Mother" : "Guardian";
    return { who, name, relation, phone: mine ? mine.phone : held?.phone, email: mine ? mine.email : held?.email, held };
  });
  type Person = (typeof people)[number];
  const block = (section: string, name: string | null | undefined, x: Person | undefined, need?: string) => {
    lines.push({ section, label: "Name", value: name || x?.name, need });
    if (section !== "Father" && section !== "Mother") lines.push({ section, label: "Relation", value: cap(x?.relation) });
    lines.push({ section, label: "Phone", value: showPhone(x?.phone), need: need && "a parent's phone number" });
    if (!x && !need) return; // no guardian on record: one row says so
    lines.push({ section, label: "Email", value: x?.email });
    if (p) lines.push(
      { section, label: "Occupation", value: [x?.held?.occupation, x?.held?.organisation].filter(Boolean).join(", "), need: need && "a parent's occupation" },
      { section, label: "Annual income", value: x?.held?.income_band },
    );
  };
  const first = (who: string) => people.find((x) => x.who === who), father = first("Father"), mother = first("Mother");
  block("Father", pr?.father_name, father, "father's name");
  block("Mother", pr?.mother_name, mother, "mother's name");
  const others = people.filter((x) => x !== father && x !== mother);
  if (!others.length) block("Guardian", null, undefined);
  others.forEach((x, i) => block(others.length > 1 ? `Guardian ${i + 1}` : "Guardian", null, x));

  const apaar = higherEd ? "APAAR / ABC ID" : "APAAR ID";
  lines.push({ section: I, label: apaar, value: d ? d.apaarId : id?.apaar_id, need: apaar, edit: d ? { kind: "apaar", higherEd } : undefined });
  if (p) {
    lines.push({ section: I, label: "PEN", value: id?.pen }, { section: I, label: "Aadhaar", value: id?.aadhaar_last4 ? `•••• •••• ${id.aadhaar_last4}` : null });
    const exam = higherEd || !!pr?.qual_exam;
    if (exam) lines.push(
      { section: Q, label: "Qualifying exam", value: [pr?.qual_exam, pr?.qual_board, pr?.qual_year].filter(Boolean).join(", "), need: "qualifying exam" },
      { section: Q, label: "Qualifying exam roll number", value: pr?.qual_roll_no },
      { section: Q, label: "Marks or CGPA", value: marks || (examPercent != null ? `${examPercent}%` : ""), need: "qualifying exam marks or CGPA" },
      { section: Q, label: "Percentage", value: examPercent != null ? `${examPercent}%` : null },
    );
    const before = higherEd ? "Previous college or school" : "Previous school";
    lines.push(
      { section: Q, label: before, value: pr?.previous_school, need: before.toLowerCase() },
      { section: Q, label: "Result", value: cap(pr?.prev_result) },
    );
    // what a school asks of the last school; after a qualifying exam only what was really recorded
    if (!exam || (pr?.prev_percent != null && Number(pr.prev_percent) !== examPercent)) lines.push({ section: Q, label: exam ? "Percentage there" : "Percentage", value: pr?.prev_percent != null ? `${pr.prev_percent}%` : null });
    if (!exam || pr?.prev_attendance_days != null) lines.push({ section: Q, label: "Days present there", value: pr?.prev_attendance_days });
    lines.push(
      { section: H, label: "Allergies", value: pr?.allergies },
      { section: H, label: "Height", value: pr?.height_cm != null ? `${pr.height_cm} cm` : null },
      { section: H, label: "Weight", value: pr?.weight_kg != null ? `${pr.weight_kg} kg` : null },
    );
  }

  const fields = lines.map((l): DetailField => {
    const value = l.value == null ? "" : String(l.value);
    return { section: l.section, label: l.label, value, gap: !value && !!l.need && missing.has(l.need), edit: l.edit, staffId: l.staffId };
  });
  return { fields, missing: done?.missing ?? [], percent: done?.percent ?? null };
}
