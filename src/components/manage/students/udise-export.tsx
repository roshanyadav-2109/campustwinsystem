"use client";
import { useState, useTransition } from "react";
import { Facts } from "@/components/student/record-list";
import { Btn, Fld, Note, Select } from "@/ui/parts";
import { downloadWorkbook } from "@/lib/xlsx";
import { udiseRows, logUdiseExport, type UdiseRow } from "@/app/dashboard/students/manage/udise-actions";
import { genderLabel } from "@/lib/gender";

const yn = (v: boolean | null) => (v == null ? "" : v ? "Yes" : "No");
const dmy = (v: string | null) => (v ? v.split("-").reverse().join("/") : "");

// UDISE+ student data: check what is missing, then download in the portal's order.
export function UdiseExport({ sections }: { sections: { id: number; label: string }[] }) {
  const [sectionId, setSectionId] = useState<number | "">("");
  const [summary, setSummary] = useState<{ total: number; missing: { name: string; cls: string; what: string[] }[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (download: boolean) => start(async () => {
    setErr(null);
    const r = await udiseRows(sectionId === "" ? null : sectionId);
    if (!r.ok) { setErr(r.error); return; }
    const missing = r.rows.filter((x) => x.missing.length).map((x) => ({ name: x.student_name, cls: `${x.class_name}-${x.section_name}`, what: x.missing }));
    setSummary({ total: r.rows.length, missing });
    if (!download) return;
    const headers = ["Admission No", "Student Name", "Name as per Aadhaar", "Gender", "Date of Birth", "Class", "Section", "Roll No", "Date of Admission", "Mother's Name", "Father's Name",
      "Guardian's Name", "Mobile Number", "Email", "Address", "Pincode", "Mother Tongue", "Social Category", "Religion", "BPL", "CWSN", "CWSN Note",
      "APAAR ID", "PEN", "Aadhaar (last 4)", "Blood Group", "Previous School", "Nationality",
      "Minority Group", "AAY", "EWS / Disadvantaged", "CWSN Type of Impairment", "UDID", "Admitted under RTE", "Height (cm)", "Weight (kg)", "Medium of Instruction", "Stream",
      "Previous Year Result", "Previous Year %", "Days Attended Last Year", "Facilities Received"];
    const cap = (v: string | null) => (v ? v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g, " ") : "");
    const data = r.rows.map((x: UdiseRow) => [x.admission_no, x.student_name, x.aadhaar_name ?? "", genderLabel(x.gender), dmy(x.dob), x.class_name, x.section_name, x.roll_no ?? "", dmy(x.admission_date),
      x.mother_name ?? "", x.father_name ?? "", x.guardian_name ?? "", x.mobile ?? "", x.email ?? "", x.address ?? "", x.pincode ?? "", x.mother_tongue ?? "",
      x.social_category ?? "", x.religion ?? "", yn(x.bpl), yn(x.cwsn), x.cwsn_note ?? "", x.apaar_id ?? "", x.pen ?? "", x.aadhaar_last4 ?? "", x.blood_group ?? "",
      x.previous_school ?? "", x.nationality ?? "", cap(x.minority), yn(x.aay), yn(x.disadvantaged), x.disability_type ?? "", x.udid_no ?? "", yn(x.rte_admission),
      x.height_cm ?? "", x.weight_kg ?? "", x.medium ?? "", cap(x.stream), cap(x.prev_result), x.prev_percent ?? "", x.prev_attendance_days ?? "",
      (x.facilities ?? []).map((f) => cap(f)).join(", ")]);
    void logUdiseExport(sectionId === "" ? "Whole school" : sections.find((s) => s.id === sectionId)?.label ?? "");
    downloadWorkbook(`UDISE+ students${sectionId === "" ? "" : ` ${sections.find((s) => s.id === sectionId)?.label ?? ""}`}`, [
      { name: "Students", headers, rows: data },
      { name: "Missing details", headers: ["Student", "Class", "Missing"], rows: missing.map((m) => [m.name, m.cls, m.what.join(", ")]) },
    ]);
  });
  return (
    <div className="space-y-6">
      <Fld label="Students of" htmlFor="ud-s"><Select id="ud-s" value={sectionId} onChange={(e) => { setSummary(null); setSectionId(e.target.value ? Number(e.target.value) : ""); }}>
        <option value="">Every class</option>{sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Fld>
      <div className="flex flex-wrap gap-2">
        <Btn kind="primary" icon="download" disabled={pending} onClick={() => run(true)}>{pending ? "Preparing" : "Download Excel"}</Btn>
        <Btn disabled={pending} onClick={() => run(false)}>Check what is missing</Btn>
      </div>
      {err && <Note ok={false}>{err}</Note>}
      {summary && (
        <div className="space-y-4">
          <Facts facts={[["Students", summary.total], ["With details missing", summary.missing.length ? <span key="m" className="text-[var(--k-alert)]">{summary.missing.length}</span> : "None"]]} />
          {summary.missing.length > 0 && <ul className="max-h-80 space-y-2 overflow-y-auto">
            {summary.missing.slice(0, 100).map((m, i) => <li key={i}><b className="font-semibold">{m.name}, {m.cls}</b><span className="block">{m.what.join(", ")}</span></li>)}
            {summary.missing.length > 100 && <li>And {summary.missing.length - 100} more, all in the Excel file.</li>}
          </ul>}
        </div>
      )}
    </div>
  );
}
