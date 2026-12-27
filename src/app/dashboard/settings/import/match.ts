// Reading a file from another software: which heading goes to which field, and what happens to every single column. A column
// is matched to a field of ours, kept (an extra detail on the person, or with the file), or left out on purpose; never dropped.
// Plain rules only (no database), shared by the import screen and scripts/test-import-match.mjs.
import { TARGETS } from "@/app/dashboard/students/manage/details-rules";
import { parseDate } from "@/app/dashboard/students/manage/rules";
import { phoneProblem, savedPhone } from "@/lib/phone";
import { PRESET_ALIASES, squash, type Col, type Kind, type KindSpec, type Source } from "./specs";

export const EXTRA = "extra";
export const OUT = "out";
const tidy = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

/** Kinds whose unmatched columns are kept on the person's own record; the others keep them with the file. */
export const PERSON_KINDS: Kind[] = ["students", "staff", "left_students", "past_classes", "student_other"];

export type Field = { key: string; label: string; required?: boolean; aliases: string[] };

// ---------------------------------------------------------------- the rest of the student's form
const PROFILE_LABEL: Record<string, string> = {
  admission_date: "Date of admission", admitted_class: "Class at admission", previous_school: "Previous school", mother_tongue: "Mother tongue",
  nationality: "Nationality", place_of_birth: "Place of birth", blood_group: "Blood group", house: "House", address_line: "Address", city: "City",
  state: "State", pincode: "PIN code", allergies: "Allergies", medical_notes: "Medical notes", emergency_name: "Emergency contact",
  emergency_phone: "Emergency phone", medium: "Medium", stream: "Stream", height_cm: "Height (cm)", weight_kg: "Weight (kg)",
  prev_percent: "Last year percentage", prev_attendance_days: "Days attended last year", admission_quota: "Admission quota",
  admission_programme: "Programme of admission", qual_exam: "Qualifying exam", qual_board: "Board or university", qual_year: "Year of passing",
  qual_roll_no: "Qualifying roll no", qual_marks: "Marks obtained", qual_max_marks: "Maximum marks", qual_cgpa: "CGPA",
  qual_percent: "Qualifying percentage", perm_same: "Permanent address same as current", perm_line1: "Permanent address",
  perm_line2: "Permanent address line 2", perm_city: "Permanent city", perm_district: "Permanent district", perm_state: "Permanent state",
  perm_pincode: "Permanent PIN code", perm_country: "Permanent country",
  apaar_id: "APAAR ID", pen: "PEN", aadhaar_last4: "Aadhaar (last 4 kept)", category: "Category", religion: "Religion", bpl: "Below poverty line",
  special_needs: "Special needs", aadhaar_name: "Name as on Aadhaar", minority: "Minority group", disadvantaged: "Disadvantaged group",
  aay: "Antyodaya (AAY)", disability_type: "Type of disability", udid_no: "UDID", rte_admission: "Admitted under RTE",
};
// the longest text each column takes; longer text is kept as an extra detail, never cut
const MAX: Record<string, number> = {
  admitted_class: 40, previous_school: 160, mother_tongue: 40, nationality: 40, place_of_birth: 80, house: 40, address_line: 240, city: 80,
  state: 60, allergies: 300, medical_notes: 500, emergency_name: 80, medium: 40, admission_quota: 60, admission_programme: 120, qual_board: 120,
  qual_exam: 80, qual_roll_no: 30, perm_line1: 160, perm_line2: 160, perm_city: 80, perm_district: 80, perm_state: 60, perm_country: 60,
  religion: 40, aadhaar_name: 100, disability_type: 60, university_reg_no: 40,
};
const NUMBERS = new Set(["height_cm", "weight_kg", "prev_percent", "prev_attendance_days", "qual_year", "qual_marks", "qual_max_marks", "qual_cgpa", "qual_percent"]);
const DATES = new Set(["admission_date"]);
const BOOLEANS = new Set(["bpl", "special_needs", "disadvantaged", "aay", "rte_admission", "perm_same"]);
const PARENTS = ["father", "mother", "guardian"] as const;
type Parent = (typeof PARENTS)[number];
const PARENT_WORD: Record<Parent, string> = { father: "Father", mother: "Mother", guardian: "Guardian" };
const PARENT_PARTS: [string, string, (p: string) => string[]][] = [
  ["name", "name", (p) => [`${p}name`, `${p}sname`, p, `nameof${p}`, `${p}fullname`, `${p}sfullname`]],
  ["phone", "phone", (p) => ["mobile", "mobileno", "mobilenumber", "phone", "phoneno", "phonenumber", "contact", "contactno", "contactnumber"].flatMap((w) => [p + w, `${p}s${w}`])],
  ["email", "email", (p) => [`${p}email`, `${p}emailid`, `${p}semail`, `${p}semailid`, `${p}emailaddress`]],
  ["occupation", "occupation", (p) => [`${p}occupation`, `${p}soccupation`, `${p}profession`, `${p}sprofession`]],
  ["organisation", "organisation", (p) => [`${p}organisation`, `${p}organization`, `${p}company`, `${p}employer`, `${p}office`]],
  ["income", "annual income", (p) => [`${p}income`, `${p}sincome`, `${p}annualincome`, `${p}sannualincome`]],
];
const PARENT_FIELDS: Field[] = PARENTS.flatMap((p) => PARENT_PARTS.map(([part, word, names]) => ({ key: `${p}.${part}`, label: `${PARENT_WORD[p]} ${word}`, aliases: names(p) })));

// the parents' names fill their own fields above; a parent's occupation goes to the student's main parent
const SKIP = new Set(["profile.mother_name", "profile.father_name"]);
const DETAIL_FIELDS: Field[] = [
  ...TARGETS.filter((t) => !SKIP.has(`${t.table}.${t.key}`)).map((t) => ({
    key: t.table === "guardian" ? `parent.${t.key}` : `${t.table}.${t.key}`,
    label: t.table === "guardian" ? { occupation: "Parent occupation", organisation: "Parent organisation", income_band: "Parent annual income" }[t.key]! : PROFILE_LABEL[t.key] ?? t.key,
    aliases: t.aliases,
  })),
  { key: "university_reg_no", label: "University registration no", aliases: ["universityregistrationno", "universityregno", "universityregistrationnumber", "universityrollno"] },
  { key: "profile.prev_result", label: "Last year result", aliases: ["lastyearresult", "previousresult"] },
  { key: "profile.facilities", label: "Free facilities", aliases: ["facilities", "freefacilities"] },
];

const NAME_PARTS: Field[] = [
  { key: "@first", label: "First name", aliases: ["firstname", "studentfirstname", "fname", "givenname"] },
  { key: "@middle", label: "Middle name", aliases: ["middlename", "mname"] },
  { key: "@last", label: "Last name", aliases: ["lastname", "surname", "studentlastname", "lname", "familyname"] },
];
const CLASS_PARTS: Field[] = [
  { key: "@class", label: "Class (joined with section)", aliases: ["class", "std", "stdname", "standard", "grade", "batch", "course", "classname", "currentclass"] },
  { key: "@section", label: "Section (joined with class)", aliases: ["section", "sec", "division", "div", "sectionname", "batchname"] },
];
const nameKeyOf = (spec: KindSpec) => spec.columns.find((x) => x.key === "fullName" || x.key === "full_name")?.key;

/** Every field a column of this kind can go to. */
export function fieldsFor(spec: KindSpec): Field[] {
  const own: Field[] = [...spec.columns, ...(spec.more ?? [])].map((x: Col) => ({ key: x.key, label: x.label, required: x.required, aliases: x.aliases }));
  const names = nameKeyOf(spec) ? NAME_PARTS : [];
  return spec.kind === "students" ? [...own, ...names, ...CLASS_PARTS, ...PARENT_FIELDS, ...DETAIL_FIELDS] : [...own, ...names];
}

export type Sheet = { headings: string[]; data: { line: number; cells: string[] }[] };

/** The file as headings and rows. Every column that has a heading or any value is here, each under its own heading. */
export function readSheet(cells: string[][]): Sheet {
  const headerRow = cells.findIndex((r) => r && r.some((x) => tidy(x) !== ""));
  if (headerRow < 0) return { headings: [], data: [] };
  const rows = cells.map((r, i) => ({ line: i + 1, cells: r ?? [] })).slice(headerRow + 1).filter((r) => r.cells.some((x) => tidy(x) !== ""));
  let width = cells[headerRow].length;
  for (const r of rows) width = Math.max(width, r.cells.length);
  const at: number[] = [];
  for (let i = 0; i < width; i++) if (tidy(cells[headerRow][i]) !== "" || rows.some((r) => tidy(r.cells[i]) !== "")) at.push(i);
  const seen = new Map<string, number>();
  const headings = at.map((i) => {
    const h = tidy(cells[headerRow][i]).slice(0, 110) || `Column ${i + 1}`;
    const n = (seen.get(h.toLowerCase()) ?? 0) + 1;
    seen.set(h.toLowerCase(), n);
    return n > 1 ? `${h} (${n})` : h;
  });
  return { headings, data: rows.map((r) => ({ line: r.line, cells: at.map((i) => String(r.cells[i] ?? "").trim()) })) };
}

const SECRET = /passw|\bpwd\b|\botp\b|\bcvv\b/i;
const PRIVATE = /a?adh?a+r|\buid(ai)?\b|caste|categor|religion|minority|income|bpl|salary|bank|account|ifsc|\bpan\b|passport|disab|medical|health|disease|fee|paid|amount|\bdues?\b|concession|scholarship|receipt/i;
export const isSecret = (heading: string) => SECRET.test(heading);
export const isPrivate = (heading: string) => PRIVATE.test(heading);
/** Aadhaar is never kept in full, whatever column it comes in; a password is never kept at all. */
export function safeValue(heading: string, value: string): string {
  if (isSecret(heading)) return "";
  return /a?adh?a+r|\buid(ai)?\b/i.test(heading) && !/name/i.test(heading) ? value.replace(/\d(?=(?:[ -]?\d){4})/g, "X") : value;
}

/** Where each column goes by itself: what was remembered for this institution, then our names, the usual spellings and the
 *  chosen software's names. A field is used once; whatever is left is kept. */
export function autoMatch(spec: KindSpec, headings: string[], source: Source, remembered: Record<string, string> = {}): string[] {
  const fields = fieldsFor(spec);
  const header = headings.map((h) => squash(h));
  const out: (string | null)[] = headings.map((h) => (isSecret(h) ? OUT : null));
  const used = new Set<string>();
  const claim = (i: number, key: string) => { out[i] = key; used.add(key); };
  header.forEach((h, i) => {
    const t = remembered[h];
    if (out[i] !== null || !t) return;
    if (t === EXTRA || t === OUT) out[i] = t;
    else if (!used.has(t) && fields.some((f) => f.key === t)) claim(i, t);
  });
  const extra = source === "generic" ? {} : PRESET_ALIASES[source][spec.kind] ?? {};
  const parentKeys = new Set(PARENT_FIELDS.map((f) => f.key));
  const run = (keys: Field[], names: (f: Field) => string[]) => {
    for (const f of keys) {
      if (used.has(f.key)) continue;
      const list = names(f);
      const i = header.findIndex((h, n) => out[n] === null && h !== "" && list.includes(h));
      if (i >= 0) claim(i, f.key);
    }
  };
  const own = fields.filter((f) => [...spec.columns, ...(spec.more ?? [])].some((x) => x.key === f.key));
  // with a Class column beside it, "Section" alone is the other half of the class-section, not the whole of it
  const twoColumns = spec.kind === "students" && header.some((h) => CLASS_PARTS[0].aliases.includes(h));
  run(own, (f) => [squash(f.label), squash(f.key)].filter((n) => !(twoColumns && f.key === "section" && n === "section")));
  if (spec.kind === "students") run(fields.filter((f) => parentKeys.has(f.key)), (f) => [squash(f.label), ...f.aliases]);
  run(own, (f) => f.aliases);
  run(own, (f) => extra[f.key] ?? []);
  // First / Middle / Last name, and Class + Section in two columns
  const nameKey = nameKeyOf(spec);
  if (nameKey && !used.has(nameKey)) run(fields.filter((f) => NAME_PARTS.includes(f)), (f) => f.aliases);
  if (spec.kind === "students" && !used.has("section")) run(CLASS_PARTS, (f) => f.aliases);
  if (spec.kind === "students") run(DETAIL_FIELDS, (f) => [squash(f.label), ...f.aliases]);
  return out.map((t) => t ?? EXTRA);
}

export type Counted = { matched: number; extra: number; out: number };
export function countTargets(targets: string[]): Counted {
  const extra = targets.filter((t) => t === EXTRA).length, out = targets.filter((t) => t === OUT).length;
  return { matched: targets.length - extra - out, extra, out };
}

export type Extra = { heading: string; value: string; restricted: boolean };
export type Row = {
  line: number;
  /** by field key; joined names and class-section are already put together */
  v: Record<string, string>;
  /** the heading each field's value came from */
  from: Record<string, string>;
  extras: Extra[];
  /** the cells as received (Aadhaar cut to four digits, passwords blank) */
  raw: string[];
};
export const extraOf = (heading: string, value: string, restricted = false): Extra => ({ heading, value: safeValue(heading, value).slice(0, 4000), restricted: restricted || isPrivate(heading) });

export type Built = { rows: Row[]; problem: string | null };
export function buildRows(spec: KindSpec, sheet: Sheet, targets: string[]): Built {
  if (!sheet.headings.length) return { rows: [], problem: "The file is empty." };
  const has = (k: string) => targets.includes(k);
  const nameKey = nameKeyOf(spec);
  const missing = spec.columns.filter((c) => c.required && !has(c.key)
    && !(c.key === nameKey && NAME_PARTS.some((p) => has(p.key))) && !(c.key === "section" && has("@class")));
  if (missing.length) return { rows: [], problem: `Choose the column for: ${missing.map((m) => m.label).join(", ")}.` };
  if (!sheet.data.length) return { rows: [], problem: "The file has headings but no rows under them." };
  const rows = sheet.data.map(({ line, cells }) => {
    const row: Row = { line, v: {}, from: {}, extras: [], raw: cells.map((x, i) => safeValue(sheet.headings[i], x)) };
    targets.forEach((t, i) => {
      const value = tidy(cells[i]);
      if (t === OUT || !value) return;
      if (t === EXTRA) row.extras.push(extraOf(sheet.headings[i], value));
      else { row.v[t] = value; row.from[t] = sheet.headings[i]; }
    });
    if (nameKey && !row.v[nameKey]) {
      const joined = NAME_PARTS.map((p) => row.v[p.key]).filter(Boolean).join(" ");
      if (joined) row.v[nameKey] = joined;
    }
    if (spec.kind === "students" && !row.v.section && row.v["@class"]) row.v.section = [row.v["@class"], row.v["@section"]].filter(Boolean).join("-");
    return row;
  });
  return { rows, problem: null };
}

// ---------------------------------------------------------------- one student's row, split by where it is saved
export type ParentRow = { relation: string; full_name: string; phone: string; email: string; occupation: string; organisation: string; income_band: string };
export type StudentParts = {
  /** the twelve columns of the usual sheet, in its order */
  base: string[];
  more: { admission_no: string; university_reg_no?: string; profile: Record<string, string | boolean | string[]>; identity: Record<string, string | boolean>; parents: ParentRow[] };
  hasMore: boolean;
  extras: Extra[];
  /** where a parent's or a detail's value came from, to keep it if it cannot be saved */
  sources: Record<string, Extra[]>;
  notes: string[];
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESULT: Record<string, string> = { promoted: "promoted", pass: "passed", passed: "passed", fail: "failed", failed: "failed", detained: "detained", new: "new" };
const FACILITY: Record<string, string> = { freetextbooks: "free_textbooks", freeuniform: "free_uniform", freetransport: "free_transport", freeescort: "free_escort", freehostel: "free_hostel", freebicycle: "free_bicycle", freelaptop: "free_laptop", scholarship: "scholarship", middaymeal: "mid_day_meal" };
const YES_NO: Record<string, boolean> = { yes: true, y: true, true: true, "1": true, no: false, n: false, false: false, "0": false };

export function studentParts(spec: KindSpec, row: Row): StudentParts {
  const v = { ...row.v };
  const parts: StudentParts = { base: [], more: { admission_no: v.admissionNo ?? "", profile: {}, identity: {}, parents: [] }, hasMore: false, extras: [...row.extras], sources: {}, notes: [] };
  const keep = (key: string, why?: string) => {
    if (!row.v[key]) return;
    parts.extras.push(extraOf(row.from[key], row.v[key], /^identity\.|medical|income/.test(key)));
    if (why) parts.notes.push(`${row.from[key]}: ${why}, kept as an extra detail`);
  };
  const source = (group: string, key: string) => { if (row.v[key]) (parts.sources[group] ??= []).push(extraOf(row.from[key], row.v[key], /^identity\./.test(key))); };

  // parents named as father, mother or guardian
  const named = PARENTS.filter((p) => v[`${p}.name`]);
  if (named.length) {
    // a plain "Mobile" or "Email" (no parent named in its own column) belongs to the first of them who has none
    if (!v.parentName) {
      for (const [plain, part] of [["phone", "phone"], ["email", "email"]] as const) {
        if (!v[plain]) continue;
        const who = named.find((p) => !v[`${p}.${part}`]);
        if (who) { v[`${who}.${part}`] = v[plain]; row.from[`${who}.${part}`] = row.from[plain]; row.v[`${who}.${part}`] = v[plain]; }
        else keep(plain);
        delete v[plain];
      }
      if (v.relation) { keep("relation"); delete v.relation; }
    }
  }
  const main = named[0];
  for (const p of PARENTS) {
    if (!v[`${p}.name`]) {
      for (const [part] of PARENT_PARTS.slice(1)) keep(`${p}.${part}`, "the parent's name is missing");
      continue;
    }
    const rec: ParentRow = { relation: PARENT_WORD[p], full_name: v[`${p}.name`], phone: "", email: "", occupation: "", organisation: "", income_band: "" };
    const phone = v[`${p}.phone`] ?? "", email = (v[`${p}.email`] ?? "").toLowerCase();
    if (phone && phoneProblem(phone)) keep(`${p}.phone`, "not a phone number"); else rec.phone = savedPhone(phone) ?? "";
    if (email && !EMAIL.test(email)) keep(`${p}.email`, "not an email"); else rec.email = email;
    for (const [part, field, max] of [["occupation", "occupation", 80], ["organisation", "organisation", 120], ["income", "income_band", 40]] as const) {
      const val = v[`${p}.${part}`] ?? (p === main ? v[`parent.${field}`] : undefined);
      if (!val) continue;
      if (val.length > max) keep(v[`${p}.${part}`] ? `${p}.${part}` : `parent.${field}`, "too long"); else rec[field] = val;
    }
    parts.more.parents.push(rec);
    for (const [part] of PARENT_PARTS) source(`parent.${p}`, `${p}.${part}`);
    if (p !== "guardian") parts.more.profile[`${p}_name`] = v[`${p}.name`].slice(0, 80);
  }
  // occupation and the like with only "Parent name": the same parent, matched by name
  if (!named.length && (v["parent.occupation"] || v["parent.organisation"] || v["parent.income_band"])) {
    if (v.parentName) {
      const rel = /mother/i.test(v.relation ?? "") ? "Mother" : /father/i.test(v.relation ?? "") ? "Father" : "Guardian";
      parts.more.parents.push({ relation: rel, full_name: v.parentName, phone: v.phone && !phoneProblem(v.phone) ? savedPhone(v.phone) ?? "" : "", email: "",
        occupation: (v["parent.occupation"] ?? "").slice(0, 80), organisation: (v["parent.organisation"] ?? "").slice(0, 120), income_band: (v["parent.income_band"] ?? "").slice(0, 40) });
      for (const k of ["parent.occupation", "parent.organisation", "parent.income_band"]) source(`parent.${rel.toLowerCase()}`, k);
    } else for (const k of ["parent.occupation", "parent.organisation", "parent.income_band"]) keep(k, "no parent name in the file");
  }

  for (const t of TARGETS) {
    if (t.table === "guardian" || SKIP.has(`${t.table}.${t.key}`)) continue;
    const key = `${t.table}.${t.key}`, raw = v[key];
    if (!raw) continue;
    let value: string | boolean | null = raw;
    if (DATES.has(t.key)) { const d = parseDate(raw); value = d === "bad" ? null : d; }
    else if (BOOLEANS.has(t.key)) value = YES_NO[raw.toLowerCase()] ?? null;
    else if (t.check?.(raw)) value = null;
    else value = t.map ? t.map(raw) : raw;
    if (value !== null && NUMBERS.has(t.key) && !Number.isFinite(Number(value))) value = null;
    if (value === null) { keep(key, "not understood"); continue; }
    if (typeof value === "string" && value.length > (MAX[t.key] ?? 300)) { keep(key, "too long"); continue; }
    (t.table === "profile" ? parts.more.profile : parts.more.identity)[t.key] = value as string;
    source(t.table, key);
    // the full text of an Aadhaar is never carried; only its last four digits are saved
  }
  if (v["profile.prev_result"]) {
    const r = RESULT[squash(v["profile.prev_result"])];
    if (r) { parts.more.profile.prev_result = r; source("profile", "profile.prev_result"); } else keep("profile.prev_result", "not understood");
  }
  if (v["profile.facilities"]) {
    const list = v["profile.facilities"].split(/[,;|/]/).map(squash).filter(Boolean);
    if (list.every((x) => FACILITY[x])) { parts.more.profile.facilities = list.map((x) => FACILITY[x]); source("profile", "profile.facilities"); } else keep("profile.facilities", "not understood");
  }
  const p = parts.more.profile;
  if (Object.keys(p).some((k) => k.startsWith("perm_") && k !== "perm_same") && p.perm_same === undefined) p.perm_same = false;
  if (v.university_reg_no) {
    if (v.university_reg_no.length > 40) keep("university_reg_no", "too long"); else { parts.more.university_reg_no = v.university_reg_no; source("university_reg_no", "university_reg_no"); }
  }

  // the usual sheet's columns. With father, mother or guardian named, the parents are saved from those alone.
  parts.base = spec.columns.map((c) => (named.length && ["parentName", "relation", "phone", "email"].includes(c.key) ? "" : v[c.key] ?? ""));
  if (named.length && v.parentName) keep("parentName", "father, mother or guardian is used");
  if (named.length && v.parentName) for (const k of ["phone", "email"]) keep(k);
  parts.hasMore = parts.more.parents.length > 0 || Object.keys(p).length > 0 || Object.keys(parts.more.identity).length > 0 || !!parts.more.university_reg_no;
  return parts;
}

/** What the database could not save for this person, as extra details. */
export const unsavedExtras = (parts: StudentParts, unsaved: string[]): Extra[] => unsaved.flatMap((u) => parts.sources[u] ?? []);

// ---------------------------------------------------------------- staff words
const QUAL: Record<string, string> = { phd: "phd", doctorate: "phd", mphil: "mphil", net: "net", set: "set", slet: "set", pg: "pg", postgraduate: "pg", ma: "pg", msc: "pg", mcom: "pg", med: "pg", mtech: "pg", mca: "pg", mba: "pg", ug: "ug", graduate: "ug", ba: "ug", bsc: "ug", bcom: "ug", bed: "ug", btech: "ug", bca: "ug", diploma: "diploma" };
const APPT: Record<string, string> = { permanent: "permanent", regular: "permanent", contract: "contract", contractual: "contract", guest: "guest", visiting: "visiting", adhoc: "adhoc", temporary: "adhoc" };
export function staffMore(row: Row): { qualification: string; appointment: string; joined_on: string; extras: Extra[] } {
  const extras = [...row.extras];
  const pick = (key: string, value: string | null | undefined) => {
    if (!row.v[key]) return "";
    if (!value) { extras.push(extraOf(row.from[key], row.v[key])); return ""; }
    return value;
  };
  const d = parseDate(row.v.joinedOn ?? "");
  const q = QUAL[squash(row.v.qualification ?? "")];
  // the exact degree is worth keeping beside our broad word for it
  if (q && squash(row.v.qualification) !== q) extras.push(extraOf(row.from.qualification, row.v.qualification));
  return { qualification: pick("qualification", q), appointment: pick("appointment", APPT[squash(row.v.appointment ?? "")]), joined_on: pick("joinedOn", d === "bad" ? null : d), extras };
}

/** A short mark of a row's content, so two lines about one student stay two entries and the same file twice stays one. */
export function rowMark(cells: string[]): string {
  let h = 2166136261;
  for (const ch of cells.join("\u0001")) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  return (h >>> 0).toString(36);
}

/** Parts small enough for one request: at most `most` rows and about half a megabyte. */
export function inParts<T>(items: T[], most: number, size = 500_000): T[][] {
  const parts: T[][] = [];
  let part: T[] = [], bytes = 0;
  for (const item of items) {
    const n = JSON.stringify(item).length * 2;
    if (part.length && (part.length >= most || bytes + n > size)) { parts.push(part); part = []; bytes = 0; }
    part.push(item); bytes += n;
  }
  if (part.length) parts.push(part);
  return parts;
}
