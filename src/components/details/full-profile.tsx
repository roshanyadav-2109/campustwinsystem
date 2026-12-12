import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import type { MyProfile } from "@/lib/data/my-profile";
import { completeness } from "@/lib/data/my-profile";

// Everything the office holds, read-only, in groups. Changes go through the office: the "Ask the office" link opens a request.
const CATEGORY: Record<string, string> = { general: "General", sc: "SC", st: "ST", obc: "OBC", ews: "EWS" };
const MINORITY: Record<string, string> = { none: "No", muslim: "Muslim", christian: "Christian", sikh: "Sikh", buddhist: "Buddhist", parsi: "Parsi", jain: "Jain" };
const cap = (s: string | null) => (s ? s[0].toUpperCase() + s.slice(1) : null);
function day(iso: string | null) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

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

export function FullProfile({ p, higherEd, correctionHref, who }: { p: MyProfile; higherEd: boolean; correctionHref: string; who: "student" | "parent" }) {
  const pr = p.profile, id = p.identity;
  const c = completeness(p, higherEd);
  const address = [pr?.address_line, pr?.city, pr?.state, pr?.pincode].filter(Boolean).join(", ");
  const permAddress = pr?.perm_same === false
    ? [pr.perm_line1, pr.perm_line2, pr.perm_city, pr.perm_district, pr.perm_state, pr.perm_pincode, pr.perm_country].filter(Boolean).join(", ")
    : address ? "Same as current address" : "";
  const qualMarks = [pr?.qual_marks != null ? `${pr.qual_marks}${pr.qual_max_marks != null ? ` of ${pr.qual_max_marks}` : ""}` : null,
    pr?.qual_cgpa != null ? `CGPA ${pr.qual_cgpa}` : null, pr?.qual_percent != null ? `${pr.qual_percent}%` : null].filter(Boolean).join(", ");
  const pct = c.percent;
  const prevExam = [pr?.previous_school, pr?.prev_result ? cap(pr.prev_result) : null, pr?.prev_percent != null ? `${pr.prev_percent}%` : null].filter(Boolean);
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title={`Profile complete ${pct}%`} />
        <CardBody className="space-y-3">
          <div className="h-2 w-full overflow-hidden rounded-full bg-panel" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Profile complete">
            <div className="h-full rounded-full bg-[#2a5ee0]" style={{ width: `${pct}%` }} />
          </div>
          {c.missing.length === 0
            ? <p className="text-[13.5px] text-ink-700">Everything important is filled in.</p>
            : (
              <>
                <p className="text-[13.5px] text-ink-700">{c.filled} of {c.total} filled. Ask the office to add:</p>
                <ul className="grid gap-1 sm:grid-cols-2">
                  {c.missing.map((m) => <li key={m} className="text-[13.5px] text-ink-900">{cap(m)}</li>)}
                </ul>
              </>
            )}
          <p className="text-[13px] text-ink-500">This page is read-only. To change something, <Link href={correctionHref} className="text-[#2a5ee0] hover:underline">{who === "student" ? "request a correction" : "ask the office"}</Link>.</p>
        </CardBody>
      </Card>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Admission" />
          <CardBody className="pt-1">
            <Facts rows={[
              ["Admission no", p.admission_no], [higherEd ? "University reg. no" : "Roll no", higherEd ? p.university_reg_no : p.roll_no],
              ["Date of admission", day(pr?.admission_date ?? null)], [higherEd ? "Programme at admission" : "Class at admission", pr?.admitted_class ?? null],
              [higherEd ? "Programme and section" : "Class and section", p.class], ["Year", p.year],
              ["Medium", pr?.medium ?? null], ["Stream", pr?.stream ?? null], ["House", pr?.house ?? null],
              ["Admission quota or category", pr?.admission_quota ?? null], ["Programme of admission", pr?.admission_programme ?? null],
            ]} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Personal" />
          <CardBody className="pt-1">
            <Facts rows={[
              ["Date of birth", day(p.dob)], ["Gender", cap(p.gender)], ["Blood group", pr?.blood_group ?? null], ["Place of birth", pr?.place_of_birth ?? null],
              ["Nationality", pr?.nationality ?? null], ["Mother tongue", pr?.mother_tongue ?? null],
              ["Religion", id?.religion ?? null], ["Category", id?.category ? CATEGORY[id.category] ?? id.category : null],
              ["Minority", id?.minority ? MINORITY[id.minority] ?? id.minority : null],
            ]} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Address and contact" />
          <CardBody className="pt-1">
            <Facts rows={[["Current address", address || null], ["Permanent address", permAddress || null], ["Phone", p.phone], ["Email", p.email], ["Emergency contact", [pr?.emergency_name, pr?.emergency_phone].filter(Boolean).join(", ") || null]]} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Parent and guardian" />
          <CardBody className="space-y-4 pt-1">
            <Facts rows={[["Father's name", pr?.father_name ?? null], ["Mother's name", pr?.mother_name ?? null]]} />
            {p.guardians.length === 0 ? <p className="text-[14px] text-ink-500">No parent linked.</p> : (
              <ul className="space-y-2">{p.guardians.map((g) => (
                <li key={g.id} className="text-[14px] text-ink-900"><span className="font-medium">{g.name}</span>{g.relation ? ` (${g.relation})` : ""}
                  <span className="block text-[13px] text-ink-500">{[g.phone, g.email].filter(Boolean).join(" ") || "No contact shown"}</span>
                  {(g.occupation || g.organisation || g.income_band) && <span className="block text-[13px] text-ink-500">{[g.occupation, g.organisation, g.income_band && `Annual income ${g.income_band}`].filter(Boolean).join(", ")}</span>}</li>
              ))}</ul>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={higherEd ? "Qualifying exam and previous study" : "Previous school"} />
          <CardBody className="pt-1">
            <Facts rows={[
              ...(higherEd || pr?.qual_exam ? [
                ["Qualifying exam", [pr?.qual_exam, pr?.qual_board, pr?.qual_year].filter(Boolean).join(", ") || null],
                ["Roll number", pr?.qual_roll_no ?? null], ["Marks or CGPA", qualMarks || null],
              ] as [string, React.ReactNode][] : []),
              [higherEd ? "Previous college or school" : "Previous school", pr?.previous_school ?? null], ["Result", pr?.prev_result ? cap(pr.prev_result) : null],
              ["Percentage", pr?.prev_percent != null ? `${pr.prev_percent}%` : null], ["Days present there", pr?.prev_attendance_days ?? null]]} />
            {prevExam.length === 0 && <p className="mt-3 text-[12.5px] text-ink-500">Mark sheets and other papers: ask the office.</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="IDs" />
          <CardBody className="pt-1">
            <Facts rows={[[higherEd ? "APAAR / ABC ID" : "APAAR ID", id?.apaar_id ?? null], ["PEN", id?.pen ?? null], ["Aadhaar", id?.aadhaar_last4 ? `•••• •••• ${id.aadhaar_last4}` : null]]} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Health" />
          <CardBody className="pt-1">
            <Facts rows={[["Allergies", pr?.allergies ?? null], ["Height", pr?.height_cm != null ? `${pr.height_cm} cm` : null], ["Weight", pr?.weight_kg != null ? `${pr.weight_kg} kg` : null]]} />
            <p className="mt-3 text-[12.5px] text-ink-500">Hostel and bus: see Hostel and Transport in the menu.</p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
