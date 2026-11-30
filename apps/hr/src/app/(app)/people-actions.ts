"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { friendly } from "@/lib/format";
import { DOC_KINDS, DOC_MAX_BYTES, DOC_TYPES, IMPORT_COLUMNS } from "@/lib/people";
import { deleteOrQueue, noteUpload } from "@/lib/r2-queue";
import { discardIssued, documentKey, headObject, issuedTo, keyBelongsTo, presignPut, sealKey, storageReady } from "@/lib/r2";
import type { ActionResult } from "@/components/action-form";

// Employee master actions. Like the others they run in the signed-in person's
// own database session, so row security and the database functions decide what
// is allowed; the checks here only give clearer messages. Actions never call
// redirect(): they return { go } and the browser navigates.

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const intOrNull = (s: string) => (s && /^\d+$/.test(s) ? Number(s) : null);
const done = (ok: string): ActionResult => {
  revalidatePath("/", "layout");
  return { ok };
};

// The signed-in person, and whether they keep employee records (HR head or executive).
async function editor() {
  const ctx = await getCtx();
  const { data } = await ctx.db.rpc("can_edit_records", { p_org: ctx.org.id });
  return { ...ctx, canEdit: data === true };
}

// ------------------------------------------------------------ employee record
function jobFields(f: FormData) {
  return {
    code: str(f, "code"),
    full_name: str(f, "full_name"),
    email: str(f, "email").toLowerCase() || null,
    phone: str(f, "phone") || null,
    department_id: intOrNull(str(f, "department_id")),
    designation_id: intOrNull(str(f, "designation_id")),
    manager_id: intOrNull(str(f, "manager_id")),
    location_id: intOrNull(str(f, "location_id")),
    employment_type: str(f, "employment_type") || "permanent",
    staff_category: str(f, "staff_category") || null,
    post_type: str(f, "post_type") || null,
    grade: str(f, "grade") || null,
    date_of_joining: str(f, "date_of_joining") || null,
    probation_end: str(f, "probation_end") || null,
    confirmation_date: str(f, "confirmation_date") || null,
    notice_days: intOrNull(str(f, "notice_days")),
    gender: str(f, "gender") || null,
    date_of_birth: str(f, "date_of_birth") || null,
    pf_applicable: f.get("pf_applicable") === "on",
    esi_applicable: f.get("esi_applicable") === "on",
    pt_applicable: f.get("pt_applicable") === "on",
    gratuity_applicable: f.get("gratuity_applicable") === "on",
  };
}

function checkJob(e: ReturnType<typeof jobFields>): string | null {
  if (!e.code) return "Add an employee number.";
  if (!e.full_name) return "Add the employee's name.";
  if (e.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e.email)) return "The email does not look right.";
  for (const [v, name] of [[e.date_of_joining, "joining date"], [e.date_of_birth, "date of birth"], [e.probation_end, "probation end date"], [e.confirmation_date, "confirmation date"]] as const) {
    if (v && !isDay(v)) return `Check the ${name}.`;
  }
  if (e.date_of_joining && e.date_of_birth && e.date_of_joining < e.date_of_birth) return "The joining date is before the date of birth.";
  if (e.notice_days !== null && e.notice_days > 365) return "Notice period can be at most 365 days.";
  return null;
}

export async function createEmployee(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canEdit } = await editor();
  if (!canEdit) return { error: "Only HR can add employees." };
  const e = jobFields(f);
  const bad = checkJob(e);
  if (bad) return { error: bad };
  const { data, error } = await db.from("employee").insert({ org_id: org.id, ...e }).select("id").single();
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { go: `/employees/${data.id}?added=1` };
}

export async function saveEmployee(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canEdit } = await editor();
  if (!canEdit) return { error: "Only HR can edit employees." };
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Employee not found." };
  const e = jobFields(f);
  const bad = checkJob(e);
  if (bad) return { error: bad };
  if (e.manager_id === id) return { error: "An employee cannot report to themselves." };
  const status = str(f, "status");
  const leaving = str(f, "date_of_leaving") || null;
  if (!["active", "on_notice", "left"].includes(status)) return { error: "Choose a status." };
  if (leaving && !isDay(leaving)) return { error: "Check the leaving date." };
  const { error } = await db.from("employee").update({ ...e, status, date_of_leaving: leaving }).eq("org_id", org.id).eq("id", id);
  return error ? { error: friendly(error.message) } : done("Saved.");
}

// Contact details: HR for anyone, the person for themselves.
export async function savePersonal(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const id = intOrNull(str(f, "employee_id"));
  if (!id) return { error: "Employee not found." };
  const keys = ["phone", "personal_email", "blood_group", "marital_status", "address_current", "address_permanent", "pincode",
    "emergency_name", "emergency_phone", "emergency_relation"];
  const data: Record<string, string> = {};
  for (const k of keys) data[k] = str(f, k);
  const { error } = await db.rpc("save_personal", { p_employee: id, p_data: data });
  return error ? { error: friendly(error.message) } : done("Saved.");
}

// ------------------------------------------------------------ statutory details
export async function saveStatutory(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, canEdit } = await editor();
  if (!canEdit) return { error: "Only HR can change statutory details." };
  const id = intOrNull(str(f, "employee_id"));
  if (!id) return { error: "Employee not found." };
  const data: Record<string, string> = {
    uan: str(f, "uan"), esi_ip: str(f, "esi_ip"), aadhaar_last4: str(f, "aadhaar_last4"),
    aadhaar_verified: f.get("aadhaar_verified") === "on" ? "true" : "false",
    bank_name: str(f, "bank_name"), account_holder: str(f, "account_holder"),
  };
  // PAN and bank numbers are never shown back, so a blank box means "keep what is stored".
  const clear = f.get("clear_secret") === "on";
  for (const k of ["pan", "bank_account", "ifsc"]) {
    const v = str(f, k);
    if (v) data[k] = v;
    else if (clear) data[k] = "";
  }
  const { error } = await db.rpc("save_statutory", { p_employee: id, p_data: data });
  return error ? { error: friendly(error.message) } : done("Saved.");
}

export type Revealed = { error: string } | { pan: string | null; account: string | null; ifsc: string | null };

// PAN and bank details in full, for the people allowed. Each opening is logged by the database.
export async function revealStatutory(employeeId: number): Promise<Revealed> {
  const { db } = await getCtx();
  if (!Number.isInteger(employeeId) || employeeId <= 0) return { error: "Employee not found." };
  const { data, error } = await db.rpc("reveal_statutory", { p_employee: employeeId });
  if (error) return { error: friendly(error.message) };
  const r = data?.[0];
  return { pan: r?.o_pan ?? null, account: r?.o_account ?? null, ifsc: r?.o_ifsc ?? null };
}

// The person asks to change their own PAN or bank details; HR approves.
export async function requestStatutoryChange(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const data: Record<string, string> = {};
  for (const k of ["pan", "bank_account", "ifsc", "bank_name", "account_holder"]) {
    const v = str(f, k);
    if (v) data[k] = v;
  }
  const { error } = await db.rpc("request_private_change", { p_org: org.id, p_data: data });
  return error ? { error: friendly(error.message) } : done("Sent to HR for approval.");
}

export async function decideStatutoryChange(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const id = intOrNull(str(f, "id"));
  const decision = str(f, "decision");
  if (!id || !["approve", "reject"].includes(decision)) return { error: "Choose approve or decline." };
  const { error } = await db.rpc("decide_private_change", { p_request: id, p_approve: decision === "approve", p_note: str(f, "note") || undefined });
  return error ? { error: friendly(error.message) } : done(decision === "approve" ? "Approved and applied." : "Declined.");
}

// ------------------------------------------------------------ family, qualifications, past jobs
export async function addFamily(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const employee = intOrNull(str(f, "employee_id"));
  const name = str(f, "name");
  const dob = str(f, "date_of_birth");
  const share = Number(str(f, "nominee_share") || "0");
  if (!employee) return { error: "Employee not found." };
  if (!name) return { error: "Add the name." };
  if (dob && !isDay(dob)) return { error: "Check the date of birth." };
  if (!Number.isFinite(share) || share < 0 || share > 100) return { error: "The nominee share must be 0 to 100." };
  const { error } = await db.from("family_member").insert({
    org_id: org.id, employee_id: employee, name, relation: str(f, "relation"), date_of_birth: dob || null,
    nominee_share: share, nominee_for: str(f, "nominee_for") || "all",
  });
  return error ? { error: friendly(error.message) } : done("Added.");
}

export async function addQualification(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canEdit } = await editor();
  if (!canEdit) return { error: "Only HR can change qualifications." };
  const employee = intOrNull(str(f, "employee_id"));
  const title = str(f, "title");
  const year = intOrNull(str(f, "year_passed"));
  if (!employee || !title) return { error: "Add what the qualification is." };
  const { error } = await db.from("qualification").insert({
    org_id: org.id, employee_id: employee, level: str(f, "level"), title, institution: str(f, "institution") || null,
    year_passed: year, result: str(f, "result") || null, verified: f.get("verified") === "on",
  });
  return error ? { error: friendly(error.message) } : done("Added.");
}

export async function addPastJob(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canEdit } = await editor();
  if (!canEdit) return { error: "Only HR can change past employment." };
  const employee = intOrNull(str(f, "employee_id"));
  const employer = str(f, "employer");
  const from = str(f, "from_date");
  const to = str(f, "to_date");
  if (!employee || !employer) return { error: "Add the employer." };
  if ((from && !isDay(from)) || (to && !isDay(to))) return { error: "Check the dates." };
  if (from && to && to < from) return { error: "The last day cannot be before the first day." };
  const { error } = await db.from("past_employment").insert({
    org_id: org.id, employee_id: employee, employer, designation: str(f, "designation") || null,
    from_date: from || null, to_date: to || null, is_teaching: f.get("is_teaching") === "on", reason_left: str(f, "reason_left") || null,
  });
  return error ? { error: friendly(error.message) } : done("Added.");
}

// Remove a row from one of the small lists.
export async function removeRow(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canEdit } = await editor();
  const table = str(f, "table");
  const id = intOrNull(str(f, "id"));
  if (!id || !["family_member", "qualification", "past_employment"].includes(table)) return { error: "Not found." };
  if (table !== "family_member" && !canEdit) return { error: "Only HR can change this." };
  const { error } = await db.from(table as "family_member").delete().eq("org_id", org.id).eq("id", id);
  return error ? { error: friendly(error.message) } : done("Removed.");
}

// ------------------------------------------------------------ service book
export async function addServiceEvent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, canEdit } = await editor();
  if (!canEdit) return { error: "Only HR can add to the service book." };
  const employee = intOrNull(str(f, "employee_id"));
  const effective = str(f, "effective_on");
  const until = str(f, "until_on");
  if (!employee) return { error: "Employee not found." };
  if (!isDay(effective)) return { error: "Choose the date it takes effect." };
  if (until && !isDay(until)) return { error: "Check the end date." };
  const { error } = await db.rpc("add_service_event", {
    p_employee: employee, p_kind: str(f, "kind"), p_effective: effective,
    p_title: str(f, "title") || undefined, p_note: str(f, "note") || undefined,
    p_from: str(f, "from_value") || undefined, p_to: str(f, "to_value") || undefined,
    p_until: until || undefined, p_order_ref: str(f, "order_ref") || undefined,
    p_designation: intOrNull(str(f, "designation_id")) ?? undefined,
    p_department: intOrNull(str(f, "department_id")) ?? undefined,
    p_location: intOrNull(str(f, "location_id")) ?? undefined,
  });
  return error ? { error: friendly(error.message) } : done("Added to the service book.");
}

// ------------------------------------------------------------ documents
export type Prepared = { error: string } | { url: string; key: string };

export async function prepareUpload(employeeId: number, contentType: string, size: number): Promise<Prepared> {
  const { db: ctx_db, org, canEdit, employeeId: mine, userId } = await editor();
  if (!storageReady()) return { error: "File storage is not set up yet." };
  if (!canEdit && mine !== employeeId) return { error: "You cannot add files here." };
  if (!DOC_TYPES.includes(contentType)) return { error: "Upload a PDF, Word file or image (JPEG, PNG, WebP)." };
  if (!Number.isFinite(size) || size <= 0 || size > DOC_MAX_BYTES) return { error: "A file can be up to 10 MB." };
  const key = await sealKey(documentKey(org.id, employeeId, contentType), userId);
  await noteUpload(ctx_db, org.id, key);
  return { key, url: await presignPut(key, contentType, size) };
}

export async function finishUpload(input: {
  employeeId: number; key: string; kind: string; title: string; expiresOn: string; contentType: string; size: number;
}): Promise<ActionResult> {
  const { db, org, userId, canEdit, employeeId: mine } = await editor();
  const { employeeId, key, kind, title, expiresOn } = input;
  if (!canEdit && mine !== employeeId) return { error: "You cannot add files here." };
  if (!keyBelongsTo(key, org.id, employeeId) || !(await issuedTo(key, userId))) return { error: "That file does not belong here." };
  if (!DOC_KINDS.some(([k]) => k === kind)) return { error: "Choose what kind of document it is." };
  if (expiresOn && !isDay(expiresOn)) return { error: "Check the expiry date." };
  const head = await headObject(key);
  if (!head || head.size <= 0 || head.size > DOC_MAX_BYTES) {
    return { error: "The file did not arrive. Please try again." + (await discardIssued(key, userId)) };
  }
  const { error } = await db.from("document").insert({
    org_id: org.id, employee_id: employeeId, kind, title: title.slice(0, 200) || null, storage_key: key,
    content_type: input.contentType.slice(0, 100), size_bytes: head.size, expires_on: expiresOn || null,
  });
  if (error) {
    return { error: friendly(error.message) + (await discardIssued(key, userId)) };
  }
  return done("File added.");
}

export async function removeDocument(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { data: doc } = await db.from("document").select("id, storage_key").eq("org_id", org.id).eq("id", id).maybeSingle();
  if (!doc) return { error: "Not found." };
  const { error, count } = await db.from("document").delete({ count: "exact" }).eq("org_id", org.id).eq("id", id);
  if (error) return { error: friendly(error.message) };
  if (!count) return { error: "You cannot remove this file." };
  const gone = await deleteOrQueue(db, org.id, doc.storage_key);
  if (!gone) return { ok: "Removed. The stored file will be cleared automatically shortly." };
  return done("Removed.");
}

export async function verifyDocument(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, userId, canEdit } = await editor();
  if (!canEdit) return { error: "Only HR can verify documents." };
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const on = str(f, "verified") === "1";
  const { error } = await db.from("document").update(on ? { verified_by: userId, verified_at: new Date().toISOString() } : { verified_by: null, verified_at: null })
    .eq("org_id", org.id).eq("id", id);
  return error ? { error: friendly(error.message) } : done(on ? "Marked as verified." : "Verification removed.");
}

// ------------------------------------------------------------ letters
export async function issueLetter(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, canEdit } = await editor();
  if (!canEdit) return { error: "Only HR can issue letters." };
  const employee = intOrNull(str(f, "employee_id"));
  const template = intOrNull(str(f, "template_id"));
  const on = str(f, "issued_on");
  if (!employee || !template) return { error: "Choose a letter." };
  if (on && !isDay(on)) return { error: "Check the date." };
  const extras: Record<string, string> = {};
  for (const [k, v] of f.entries()) {
    if (k.startsWith("x_") && typeof v === "string" && v.trim()) extras[k.slice(2)] = v.trim().slice(0, 500);
  }
  const { data, error } = await db.rpc("issue_letter", { p_employee: employee, p_template: template, p_extras: extras, p_issued_on: on || undefined });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { go: `/print/letter/${data}` };
}

export async function seedTemplates(): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await db.rpc("seed_letter_templates", { p_org: org.id });
  return error ? { error: friendly(error.message) } : done(data ? "Standard letters added." : "Standard letters are already there.");
}

export async function saveTemplate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canEdit } = await editor();
  if (!canEdit) return { error: "Only HR can change letter templates." };
  const id = intOrNull(str(f, "id"));
  const row = { kind: str(f, "kind") || "other", name: str(f, "name"), subject: str(f, "subject") || null, body: String(f.get("body") ?? "").replace(/\r\n/g, "\n").trim() };
  if (!row.name) return { error: "Give the template a name." };
  if (!row.body) return { error: "Write the letter." };
  if (row.body.length > 12000) return { error: "Keep the letter under 12,000 characters." };
  const q = id
    ? db.from("letter_template").update({ ...row, active: f.get("active") === "on", updated_at: new Date().toISOString() }).eq("org_id", org.id).eq("id", id)
    : db.from("letter_template").insert({ org_id: org.id, ...row });
  const { error } = await q;
  if (error) return { error: /letter_template_org_id_name_key/.test(error.message) ? "A template with this name already exists." : friendly(error.message) };
  return done("Saved.");
}

// ------------------------------------------------------------ saved list views
const VIEW_KEYS = ["q", "dept", "loc", "cat", "status", "type"];

export async function saveView(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const name = str(f, "name");
  if (!name || name.length > 60) return { error: "Name the view (up to 60 characters)." };
  const incoming = new URLSearchParams(str(f, "query"));
  const clean = new URLSearchParams();
  for (const k of VIEW_KEYS) {
    const v = incoming.get(k);
    if (v) clean.set(k, v.slice(0, 80));
  }
  const query = clean.toString();
  if (!query) return { error: "Choose some filters first, then save the view." };
  const { error } = await db.from("saved_view").insert({ org_id: org.id, name, query });
  return error ? { error: /saved_view_org_id_user_id_name_key/.test(error.message) ? "You already have a view with this name." : friendly(error.message) } : done("View saved.");
}

export async function deleteView(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await db.from("saved_view").delete().eq("org_id", org.id).eq("id", id);
  return error ? { error: friendly(error.message) } : done("Removed.");
}

// ------------------------------------------------------------ Excel / CSV import
// The browser reads the file and sends rows in chunks; the database checks and
// saves them set-based.
type SheetRow = Record<string, string>;
export type ImportErrors = { row: number; message: string }[];

function cleanRows(rows: unknown): SheetRow[] | null {
  if (!Array.isArray(rows) || rows.length > 200) return null;
  const keys = IMPORT_COLUMNS.map((c) => c.key);
  return rows.map((r) => {
    const o: SheetRow = { _row: String(Number((r as Record<string, unknown>)?._row) || 0) };
    for (const k of keys) {
      const v = (r as Record<string, unknown>)?.[k];
      if (v !== undefined && v !== null && String(v).trim() !== "") o[k] = String(v).slice(0, 300);
    }
    return o;
  });
}
// jsonb_to_recordset wants _row as a number
const forDb = (rows: SheetRow[]) => rows.map((r) => ({ ...r, _row: Number(r._row) }));

export async function checkImport(rows: unknown, codes: unknown): Promise<{ error?: string; rows?: number; ok?: number; errors?: ImportErrors }> {
  const { db, org } = await getCtx();
  const clean = cleanRows(rows);
  if (!clean) return { error: "Send up to 200 rows at a time." };
  const known = Array.isArray(codes) ? codes.filter((c): c is string => typeof c === "string").slice(0, 5000).map((c) => c.slice(0, 30)) : [];
  const { data, error } = await db.rpc("import_check", { p_org: org.id, p_rows: forDb(clean), p_codes: known });
  if (error) return { error: friendly(error.message) };
  const v = data as { rows: number; ok: number; errors: ImportErrors };
  return { rows: v.rows, ok: v.ok, errors: v.errors };
}

export async function startImport(file: string, total: number): Promise<{ error?: string; job?: number }> {
  const { db, org } = await getCtx();
  const { data, error } = await db.rpc("import_start", { p_org: org.id, p_file: String(file).slice(0, 200), p_total: Math.max(0, Math.min(Number(total) || 0, 20000)) });
  return error ? { error: friendly(error.message) } : { job: data as number };
}

export async function importChunk(job: number, rows: unknown): Promise<{ error?: string; imported?: number; failed?: number; errors?: ImportErrors }> {
  const { db } = await getCtx();
  const clean = cleanRows(rows);
  if (!clean || !Number.isInteger(job)) return { error: "Send up to 200 rows at a time." };
  const { data, error } = await db.rpc("import_chunk", { p_job: job, p_rows: forDb(clean) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  const v = data as { imported: number; failed: number; errors: ImportErrors };
  return { imported: v.imported, failed: v.failed, errors: v.errors };
}
