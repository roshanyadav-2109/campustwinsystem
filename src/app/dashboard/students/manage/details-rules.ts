// Reading the "more details" sheet: admission no plus any profile or identity
// columns. Only filled cells are used; an empty cell never clears a value.
// Shared by the browser (preview) and the server (save).

export type DetailsRow = {
  line: number;
  admissionNo: string;
  profile: Record<string, string>;
  identity: Record<string, string | boolean>;
  guardian: Record<string, string>; // the student's primary parent: occupation, organisation, income band
  errors: string[];
};

type Target = { table: "profile" | "identity" | "guardian"; key: string; aliases: string[]; check?: (v: string) => string | null; map?: (v: string) => string | boolean };

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const BLOOD = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const CATEGORY: Record<string, string> = { general: "general", gen: "general", sc: "sc", st: "st", obc: "obc", ews: "ews" };
const YES = ["yes", "y", "true", "1"];
const MINORITY: Record<string, string> = { none: "none", no: "none", notminority: "none", muslim: "muslim", christian: "christian", sikh: "sikh", buddhist: "buddhist", parsi: "parsi", jain: "jain" };
const STREAM: Record<string, string> = { science: "science", commerce: "commerce", arts: "humanities", humanities: "humanities", vocational: "vocational" };
const yes = (v: string) => YES.includes(v.trim().toLowerCase());

// Dates as DD/MM/YYYY (what Excel shows in India) or YYYY-MM-DD.
function isoDate(v: string): string | null {
  const t = v.trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}
const digits = (v: string) => v.replace(/\D/g, "");

export const TARGETS: Target[] = [
  { table: "profile", key: "admission_date", aliases: ["dateofadmission", "admissiondate", "admittedon"], check: (v) => (isoDate(v) ? null : "date of admission is not a date"), map: (v) => isoDate(v)! },
  { table: "profile", key: "admitted_class", aliases: ["classatadmission", "admittedclass", "admittedinclass"] },
  { table: "profile", key: "previous_school", aliases: ["previousschool", "lastschool", "lastschoolattended"] },
  { table: "profile", key: "mother_tongue", aliases: ["mothertongue"] },
  { table: "profile", key: "nationality", aliases: ["nationality"] },
  { table: "profile", key: "place_of_birth", aliases: ["placeofbirth", "birthplace"] },
  { table: "profile", key: "blood_group", aliases: ["bloodgroup", "blood"], check: (v) => (BLOOD.includes(v.toUpperCase().replace(/\s/g, "")) ? null : "blood group is not one of A+, A-, B+, B-, AB+, AB-, O+, O-"), map: (v) => v.toUpperCase().replace(/\s/g, "") },
  { table: "profile", key: "house", aliases: ["house"] },
  { table: "profile", key: "address_line", aliases: ["address", "addressline", "residentialaddress"] },
  { table: "profile", key: "city", aliases: ["city", "town", "cityortown"] },
  { table: "profile", key: "state", aliases: ["state"] },
  { table: "profile", key: "pincode", aliases: ["pincode", "pin", "postalcode"], check: (v) => (/^[1-9][0-9]{5}$/.test(digits(v)) ? null : "PIN code needs 6 digits"), map: digits },
  { table: "profile", key: "allergies", aliases: ["allergies", "allergy"] },
  { table: "profile", key: "medical_notes", aliases: ["medicalnotes", "medical", "medicalconditions", "healthnotes"] },
  { table: "profile", key: "emergency_name", aliases: ["emergencycontact", "emergencyname"] },
  { table: "profile", key: "emergency_phone", aliases: ["emergencyphone", "emergencynumber"], check: (v) => (/^[0-9+ -]{7,20}$/.test(v.trim()) ? null : "emergency phone is not a phone number") },
  { table: "identity", key: "apaar_id", aliases: ["apaar", "apaarid", "apaarno", "abc", "abcid", "apaarabcid", "apaarorabcid"], check: (v) => (digits(v).length === 12 ? null : "APAAR ID needs 12 digits"), map: digits },
  { table: "identity", key: "pen", aliases: ["pen", "udisepen", "permanenteducationno", "permanenteducationnumber"], check: (v) => (digits(v).length === 11 ? null : "PEN needs 11 digits"), map: digits },
  // Only the last four digits of Aadhaar are ever kept.
  { table: "identity", key: "aadhaar_last4", aliases: ["aadhaar", "aadhar", "aadhaarno", "aadharno", "aadhaarnumber", "aadharnumber", "adhar", "adharno", "adharnumber", "adhaar", "adhaarno", "aadhaarcardno", "aadharcardno", "aadhaarlast4"], check: (v) => ([4, 12].includes(digits(v).length) ? null : "Aadhaar needs 12 digits or the last 4"), map: (v) => digits(v).slice(-4) },
  { table: "identity", key: "category", aliases: ["category", "socialcategory", "caste category"].map(squash), check: (v) => (CATEGORY[squash(v)] ? null : "category is not General, SC, ST, OBC or EWS"), map: (v) => CATEGORY[squash(v)] },
  { table: "identity", key: "religion", aliases: ["religion"] },
  { table: "identity", key: "bpl", aliases: ["bpl", "belowpovertyline"], map: (v) => YES.includes(v.trim().toLowerCase()) },
  { table: "identity", key: "special_needs", aliases: ["specialneeds", "cwsn", "disability"], map: (v) => YES.includes(v.trim().toLowerCase()) },
  { table: "identity", key: "aadhaar_name", aliases: ["nameasonaadhaar", "nameasperaadhaar", "aadhaarname", "nameonaadhaar"] },
  { table: "identity", key: "minority", aliases: ["minority", "minoritygroup"], check: (v) => (MINORITY[squash(v)] ? null : "minority group is not one of None, Muslim, Christian, Sikh, Buddhist, Parsi, Jain"), map: (v) => MINORITY[squash(v)] },
  { table: "identity", key: "disadvantaged", aliases: ["ews", "disadvantaged", "ewsdg", "disadvantagedgroup"], map: yes },
  { table: "identity", key: "aay", aliases: ["aay", "antyodaya"], map: yes },
  { table: "identity", key: "disability_type", aliases: ["typeofdisability", "disabilitytype", "impairment"] },
  { table: "identity", key: "udid_no", aliases: ["udid", "udidno", "udidnumber"], check: (v) => (/^[A-Za-z0-9]{10,20}$/.test(v.replace(/\s/g, "")) ? null : "UDID needs 10 to 20 letters and digits"), map: (v) => v.replace(/\s/g, "") },
  { table: "identity", key: "rte_admission", aliases: ["rte", "rteadmission", "admittedunderrte"], map: yes },
  { table: "profile", key: "mother_name", aliases: ["mothername", "mothersname"] },
  { table: "profile", key: "father_name", aliases: ["fathername", "fathersname"] },
  { table: "profile", key: "medium", aliases: ["medium", "mediumofinstruction"] },
  { table: "profile", key: "stream", aliases: ["stream"], check: (v) => (STREAM[squash(v)] ? null : "stream is not Science, Commerce, Humanities or Vocational"), map: (v) => STREAM[squash(v)] },
  { table: "profile", key: "height_cm", aliases: ["height", "heightcm"], check: (v) => (Number(v) >= 40 && Number(v) <= 250 ? null : "height is in cm, 40 to 250") },
  { table: "profile", key: "weight_kg", aliases: ["weight", "weightkg"], check: (v) => (Number(v) >= 5 && Number(v) <= 200 ? null : "weight is in kg, 5 to 200") },
  { table: "profile", key: "prev_percent", aliases: ["lastyearpercentage", "previouspercentage", "percentagelastyear"], check: (v) => (Number(v) >= 0 && Number(v) <= 100 ? null : "last year's percentage is 0 to 100") },
  { table: "profile", key: "prev_attendance_days", aliases: ["daysattendedlastyear", "lastyearattendance", "attendancedayslastyear"], check: (v) => (/^\d{1,3}$/.test(v.trim()) && Number(v) <= 366 ? null : "days attended last year is a whole number") },
];
const num = (min: number, max: number, what: string) => (v: string) => (v.trim() !== "" && Number(v) >= min && Number(v) <= max ? null : `${what} is a number from ${min} to ${max}`);
TARGETS.push(
  { table: "profile", key: "admission_quota", aliases: ["admissionquota", "quota", "categoryofadmission", "admissioncategory", "admissiontype"] },
  { table: "profile", key: "admission_programme", aliases: ["programmeofadmission", "programofadmission", "programme", "program", "course", "courseofadmission"] },
  { table: "profile", key: "qual_exam", aliases: ["qualifyingexam", "qualifyingexamination", "qualifyingexamname", "qualifyingexamination"] },
  { table: "profile", key: "qual_board", aliases: ["qualifyingexamboard", "qualifyingboard", "boardoruniversity", "boarduniversity", "board"] },
  { table: "profile", key: "qual_year", aliases: ["yearofpassing", "qualifyingyear", "passingyear"], check: num(1950, 2100, "year of passing") },
  { table: "profile", key: "qual_roll_no", aliases: ["qualifyingrollno", "qualifyingrollnumber", "qualifyingexamrollno"] },
  { table: "profile", key: "qual_marks", aliases: ["marksobtained", "qualifyingmarks"], check: num(0, 100000, "marks obtained") },
  { table: "profile", key: "qual_max_marks", aliases: ["maximummarks", "maxmarks", "totalmarks"], check: (v) => (Number(v) > 0 && Number(v) <= 100000 ? null : "maximum marks is a number above 0") },
  { table: "profile", key: "qual_cgpa", aliases: ["cgpa", "qualifyingcgpa"], check: num(0, 10, "CGPA") },
  { table: "profile", key: "qual_percent", aliases: ["qualifyingpercentage", "qualifyingpercent", "percentageinqualifyingexam"], check: num(0, 100, "qualifying exam percentage") },
  { table: "profile", key: "perm_same", aliases: ["permanentaddresssameascurrent", "permanentsameascurrent", "sameascurrent"], map: yes },
  { table: "profile", key: "perm_line1", aliases: ["permanentaddress", "permanentaddressline1", "permanentaddress1"] },
  { table: "profile", key: "perm_line2", aliases: ["permanentaddressline2", "permanentaddress2"] },
  { table: "profile", key: "perm_city", aliases: ["permanentcity", "permanentcityortown"] },
  { table: "profile", key: "perm_district", aliases: ["permanentdistrict", "district"] },
  { table: "profile", key: "perm_state", aliases: ["permanentstate"] },
  { table: "profile", key: "perm_pincode", aliases: ["permanentpincode", "permanentpin"], check: (v) => (/^[1-9][0-9]{5}$/.test(digits(v)) ? null : "permanent PIN code needs 6 digits"), map: digits },
  { table: "profile", key: "perm_country", aliases: ["permanentcountry", "country"] },
  { table: "guardian", key: "occupation", aliases: ["parentoccupation", "guardianoccupation", "parentsoccupation", "occupationofparent"] },
  { table: "guardian", key: "organisation", aliases: ["parentorganisation", "parentemployer", "guardianorganisation", "parentorganization"] },
  { table: "guardian", key: "income_band", aliases: ["parentincome", "annualincome", "familyincome", "parentannualincome", "incomeband"] },
);
const ADMISSION_ALIASES = ["admissionno", "admissionnumber", "admno", "admission", "srno", "scholarno"];

export const DETAILS_TEMPLATE = [
  "Admission no", "Date of admission", "Class at admission", "Previous school", "Mother tongue", "Nationality", "Place of birth",
  "Blood group", "House", "Address", "City", "State", "PIN code", "Allergies", "Medical notes", "Emergency contact", "Emergency phone",
  "APAAR ID", "PEN", "Aadhaar", "Category", "Religion", "BPL", "Special needs",
  "Name as on Aadhaar", "Minority", "EWS", "AAY", "Type of disability", "UDID", "RTE admission", "Mother's name", "Father's name",
  "Medium", "Stream", "Height", "Weight", "Last year percentage", "Days attended last year",
  "Admission quota", "Programme of admission", "Qualifying exam", "Board or university", "Year of passing", "Qualifying roll no", "Marks obtained", "Maximum marks", "CGPA", "Qualifying percentage",
  "Permanent address same as current", "Permanent address", "Permanent address line 2", "Permanent city", "Permanent district", "Permanent state", "Permanent PIN code", "Permanent country",
  "Parent occupation", "Parent organisation", "Parent annual income",
];

export function readDetails(table: string[][]): { rows: DetailsRow[]; problem?: string; columns: string[] } {
  const nonEmpty = table.filter((r) => r.some((c) => c.trim()));
  if (nonEmpty.length < 2) return { rows: [], columns: [], problem: "There's nothing under the headings in this file" };
  const header = nonEmpty[0].map(squash);
  const admCol = header.findIndex((h) => ADMISSION_ALIASES.includes(h));
  if (admCol < 0) return { rows: [], columns: [], problem: 'The file needs an "Admission no" column.' };
  const cols = TARGETS.map((t) => ({ t, i: header.findIndex((h) => t.aliases.includes(h)) })).filter((c) => c.i >= 0);
  if (!cols.length) return { rows: [], columns: [], problem: "None of the columns is one we know. Download the template to see the column names." };
  const rows = nonEmpty.slice(1).map((r, n) => {
    const row: DetailsRow = { line: n + 2, admissionNo: (r[admCol] ?? "").trim(), profile: {}, identity: {}, guardian: {}, errors: [] };
    if (!row.admissionNo) row.errors.push("admission no is empty");
    for (const { t, i } of cols) {
      const raw = (r[i] ?? "").trim();
      if (!raw) continue;
      const err = t.check?.(raw);
      if (err) { row.errors.push(err); continue; }
      const val = t.map ? t.map(raw) : raw.replace(/\s+/g, " ").slice(0, 300);
      if (t.table === "profile") row.profile[t.key] = val as string; else if (t.table === "guardian") row.guardian[t.key] = val as string; else row.identity[t.key] = val;
    }
    return row;
  });
  return { rows, columns: cols.map((c) => c.t.key) };
}
