// Personal details as rows: section, detail, what is on record. The office holds most of them; the few a student may change
// have a small form in their side panel. What was one card per subject is now one table with a filter.
import { Icon } from "@/ui/kit";
import { showPhone } from "@/lib/phone";
import { Btn, Face } from "@/ui/parts";
import { PhotoUpload } from "@/components/photo-upload";
import { genderLabel } from "@/lib/gender";
import { Facts, type RecordRow } from "@/components/student/record-list";
import { completeness, type MyProfile } from "@/lib/data/my-profile";
import { signMyPhotoUpload, saveMyPhoto, removeMyPhoto, type MyDetails } from "@/app/dashboard/details/actions";
import { EditOwnDetail, type OwnField } from "./edit-own-detail";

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
type Line = { section: string; label: string; value: string | number | null | undefined; need?: string; edit?: OwnField };

/** p: what the office holds. d: the signed-in student's own page (never for a parent), which adds what they may change. */
export function detailRows({ p, d, higherEd, fix, yearWord }: { p: MyProfile | null; d: MyDetails | null; higherEd: boolean; fix: Fix; yearWord: string }): { rows: RecordRow[]; sections: string[]; missing: string[]; percent: number | null } {
  const pr = p?.profile, id = p?.identity;
  const done = p ? completeness(p, higherEd) : null;
  const missing = new Set(done?.missing ?? []);
  const address = [pr?.address_line, pr?.city, pr?.state, pr?.pincode].filter(Boolean).join(", ");
  const perm = pr?.perm_same === false
    ? [pr.perm_line1, pr.perm_line2, pr.perm_city, pr.perm_district, pr.perm_state, pr.perm_pincode, pr.perm_country].filter(Boolean).join(", ")
    : address ? "Same as current address" : "";
  const marks = [pr?.qual_marks != null ? `${pr.qual_marks}${pr.qual_max_marks != null ? ` of ${pr.qual_max_marks}` : ""}` : null,
    pr?.qual_cgpa != null ? `CGPA ${pr.qual_cgpa}` : null, pr?.qual_percent != null ? `${pr.qual_percent}%` : null].filter(Boolean).join(", ");
  const A = "Admission", P = "Personal", C = "Address and contact", G = "Parent and guardian", Q = higherEd ? "Previous study" : "Previous school", I = "IDs", H = "Health";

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
  if (d) lines.push({ section: A, label: "Class teacher", value: d.classTeacher });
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
    { section: G, label: "Father's name", value: pr?.father_name, need: "father's name" },
    { section: G, label: "Mother's name", value: pr?.mother_name, need: "mother's name" },
  );
  // the parents on record; a student may change their phone and email
  const ids = [...new Set([...(d?.parents ?? []).map((g) => g.id), ...(p?.guardians ?? []).map((g) => g.id)])];
  for (const gid of ids) {
    const mine = d?.parents.find((x) => x.id === gid), held = p?.guardians.find((x) => x.id === gid);
    const name = mine?.name ?? held?.name ?? "Parent", relation = cap(mine?.relation ?? held?.relation);
    lines.push(
      { section: G, label: relation ? `${relation} on record` : "Parent on record", value: name },
      { section: G, label: `Phone, ${name}`, value: showPhone(mine ? mine.phone : held?.phone), need: "a parent's phone number", edit: mine ? { kind: "parent", id: gid, key: "phone" } : undefined },
      { section: G, label: `Email, ${name}`, value: mine ? mine.email : held?.email, edit: mine ? { kind: "parent", id: gid, key: "email" } : undefined },
    );
    if (held) lines.push({ section: G, label: `Work, ${name}`, value: [held.occupation, held.organisation, held.income_band && `Annual income ${held.income_band}`].filter(Boolean).join(", "), need: "a parent's occupation" });
  }
  if (!ids.length) lines.push({ section: G, label: "Parent on record", value: null });

  const apaar = higherEd ? "APAAR / ABC ID" : "APAAR ID";
  lines.push({ section: I, label: apaar, value: d ? d.apaarId : id?.apaar_id, need: apaar, edit: d ? { kind: "apaar", higherEd } : undefined });
  if (p) {
    lines.push({ section: I, label: "PEN", value: id?.pen }, { section: I, label: "Aadhaar", value: id?.aadhaar_last4 ? `•••• •••• ${id.aadhaar_last4}` : null });
    if (higherEd || pr?.qual_exam) lines.push(
      { section: Q, label: "Qualifying exam", value: [pr?.qual_exam, pr?.qual_board, pr?.qual_year].filter(Boolean).join(", "), need: "qualifying exam" },
      { section: Q, label: "Qualifying exam roll number", value: pr?.qual_roll_no },
      { section: Q, label: "Marks or CGPA", value: marks, need: "qualifying exam marks or CGPA" },
    );
    const before = higherEd ? "Previous college or school" : "Previous school";
    lines.push(
      { section: Q, label: before, value: pr?.previous_school, need: before.toLowerCase() },
      { section: Q, label: "Result", value: cap(pr?.prev_result) },
      { section: Q, label: "Percentage", value: pr?.prev_percent != null ? `${pr.prev_percent}%` : null },
      { section: Q, label: "Days present there", value: pr?.prev_attendance_days },
      { section: H, label: "Allergies", value: pr?.allergies },
      { section: H, label: "Height", value: pr?.height_cm != null ? `${pr.height_cm} cm` : null },
      { section: H, label: "Weight", value: pr?.weight_kg != null ? `${pr.weight_kg} kg` : null },
    );
  }

  const all = d ? { phone: d.phone ?? "", apaarId: d.apaarId ?? "", parents: d.parents.map((g) => ({ id: g.id, phone: g.phone ?? "", email: g.email ?? "" })) } : null;
  const rows = lines.map((l, i): RecordRow => {
    const none = l.value == null || l.value === "";
    const gap = !!l.need && missing.has(l.need), own = !!l.edit && !!all;
    const word = <span className="kc-word"><Icon name="warning-circle" size={18} />To be added</span>;
    return {
      id: `d${i}`, name: l.label, group: l.section, cells: [l.section, l.label, none ? (gap ? word : "Not recorded") : l.value],
      tags: { section: l.section, show: [own && "own", gap && "gap"].filter(Boolean).join("|") }, find: `${l.section} ${l.value ?? ""}`,
      body: own ? <EditOwnDetail field={l.edit!} label={l.label} all={all!} />
        : <Facts facts={[["Section", l.section], ["On record", none ? "Not recorded" : l.value], ["To be added", gap && !none ? l.need : null]]} />,
      foot: own ? undefined : <Btn kind="primary" href={fix.href}>{fix.label}</Btn>,
    };
  });
  if (d) rows.unshift({
    id: "photo", name: "Photo", group: P, tags: { section: P, show: "own" },
    cells: [P, "Photo", d.photoUrl ? <Face key="f" name={d.name} photo={d.photoUrl} gender={d.gender} official={false} size={32} /> : "Not recorded"],
    body: <PhotoUpload url={d.photoUrl} name={d.name} gender={d.gender} sign={signMyPhotoUpload} save={saveMyPhoto} remove={removeMyPhoto} />,
  });
  return { rows, sections: [...new Set(lines.map((l) => l.section))], missing: done?.missing ?? [], percent: done?.percent ?? null };
}
