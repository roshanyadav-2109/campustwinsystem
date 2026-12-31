"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { consoleCanWrite, gate, getConsoleUser, logActivity, logSupport, type Perm } from "@/lib/support";
import { refreshBrand } from "@/lib/brand-server";
import { wwwAddressesLater } from "@/lib/console/www-addresses";
import { SOON_MODULES } from "@/core/routes";
import { deleteObject, presignPut, publicUrl, tenantPrefixForSchool, universityPrefix, urlUnderPrefix } from "@/lib/r2";

// The Indian academic year runs April to March: from April it is this year to
// next year, before April it is last year to this year.
function currentAcademicYear(today = new Date()) {
  const y = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
  return { name: `${y}-${String((y + 1) % 100).padStart(2, "0")}`, start_date: `${y}-04-01`, end_date: `${y + 1}-03-31` };
}
const DEFAULT_MODULES = { twin: false, fees: true, library: true, homework: true, admissions: true, hr: true, transport: true };

// Owner / Admin changes (institutions) and Billing changes (plans), checked and written to the activity log (1001).
async function guard(perm: Perm, what: string, target?: string | null) {
  const u = await gate(perm, perm.startsWith("billing") ? "billing" : "institutions", what, target);
  if (!u) throw new Error("Not authorized");
  return createAdminClient();
}
// School-scoped changes: Owner / Admin, Onboarding at an assigned institution, or Customer success whose grant from that
// school allows changes (0265). A scoped person's changes also go into the school's own access log.
async function guardSchool(schoolId: number, what: string) {
  const user = await consoleCanWrite(schoolId);
  await logActivity(user ?? (await getConsoleUser()), "institutions", user ? what : `refused: ${what}`, `school ${schoolId}`, null, !!user);
  if (!user) throw new Error("Not authorized");
  if (user.scoped) await logSupport(user.email, schoolId, "change", what);
  return createAdminClient();
}
const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export async function createSchool(formData: FormData) {
  const admin = await guard("inst.manage", "created school");
  const name = String(formData.get("name") || "").trim();
  const slug = slugify(String(formData.get("slug") || "") || name);
  const place = String(formData.get("place") || "").trim() || null;
  if (!name || !slug) return;
  const { data: school, error } = await admin.from("school").insert({ name, slug, code: slug.toUpperCase(), place, modules: DEFAULT_MODULES }).select("id").single();
  if (error || !school) throw new Error(error?.message || "create failed");
  await admin.from("academic_year").insert({ ...currentAcademicYear(), is_current: true, school_id: school.id });
  wwwAddressesLater();
  refreshBrand();
  revalidatePath("/console");
}

export async function createUniversity(formData: FormData) {
  const admin = await guard("inst.manage", "created university");
  const name = String(formData.get("name") || "").trim();
  const slug = slugify(String(formData.get("slug") || "") || name);
  const campusLines = String(formData.get("campuses") || "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!name || !slug) return;
  const { data: uni, error } = await admin.from("university").insert({ name, slug, modules: DEFAULT_MODULES }).select("id, modules").single();
  if (error || !uni) throw new Error(error?.message || "create failed");
  for (const line of campusLines) {
    const idx = line.lastIndexOf(":");
    const cName = (idx >= 0 ? line.slice(0, idx) : line).trim();
    const cSlug = slugify(idx >= 0 ? line.slice(idx + 1) : line);
    if (!cName || !cSlug) continue;
    const { data: campus } = await admin.from("school").insert({ name: cName, slug: cSlug, code: cSlug.toUpperCase(), university_id: uni.id, modules: uni.modules }).select("id").single();
    if (campus) await admin.from("academic_year").insert({ ...currentAcademicYear(), is_current: true, school_id: campus.id });
  }
  wwwAddressesLater();
  refreshBrand();
  revalidatePath("/console");
}

export async function addCampus(formData: FormData) {
  const admin = await guard("inst.manage", "added campus");
  const universityId = Number(formData.get("universityId"));
  const name = String(formData.get("name") || "").trim();
  const slug = slugify(String(formData.get("slug") || "") || name);
  if (!universityId || !name || !slug) return;
  const { data: uni } = await admin.from("university").select("modules").eq("id", universityId).single();
  const { data: campus } = await admin.from("school").insert({ name, slug, code: slug.toUpperCase(), university_id: universityId, modules: uni?.modules ?? DEFAULT_MODULES }).select("id").single();
  if (campus) await admin.from("academic_year").insert({ ...currentAcademicYear(), is_current: true, school_id: campus.id });
  wwwAddressesLater();
  refreshBrand();
  revalidatePath("/console");
}

export async function setSchoolStatus(formData: FormData) {
  const admin = await guard("inst.manage", "changed school status");
  const id = Number(formData.get("id"));
  const status = String(formData.get("status"));
  if (!id || !["active", "suspended"].includes(status)) return;
  await admin.from("school").update({ status }).eq("id", id);
  refreshBrand();
  revalidatePath("/console");
}

export async function setUniversityStatus(formData: FormData) {
  const admin = await guard("inst.manage", "changed university status");
  const id = Number(formData.get("id"));
  const status = String(formData.get("status"));
  if (!id || !["active", "suspended"].includes(status)) return;
  await admin.from("university").update({ status }).eq("id", id);
  // Cascade to all campuses so suspension actually blocks access (enforcement is
  // per-school), and reactivation restores them.
  await admin.from("school").update({ status }).eq("university_id", id);
  refreshBrand();
  revalidatePath("/console");
}

// On or Coming soon for one institution: recorded as an exception on top of its plan (the database recomputes
// modules = plan + exceptions; a campus follows its university). Matching the plan again drops the exception.
// Coming soon = the module off: its menu line stays and says so (src/core/routes.ts).
export async function setModuleState(formData: FormData) {
  const id = Number(formData.get("id")), key = String(formData.get("key")), state = String(formData.get("state"));
  const kind = String(formData.get("kind") || "school") === "university" ? "university" : "school";
  if (!id || !(key in SOON_MODULES) || !["on", "soon"].includes(state)) return;
  const admin = kind === "university" ? await guard("inst.manage", `set ${key} to ${state}`, `university ${id}`) : await guardSchool(id, `Set ${key} to ${state}`);
  const { data } = await admin.from(kind).select("module_overrides, plan").eq("id", id).single();
  if (!data) return;
  const { data: planMods } = await admin.rpc("plan_modules" as never, { p_plan: data.plan ?? "" } as never);
  const inPlan = !!(planMods as Record<string, boolean> | null)?.[key];
  const overrides = { ...((data.module_overrides as Record<string, boolean> | null) ?? {}) };
  if ((state === "on") === inPlan) delete overrides[key]; else overrides[key] = state === "on";
  await admin.from(kind).update({ module_overrides: overrides }).eq("id", id);
  refreshBrand();
  revalidatePath("/console");
}

// Back to exactly what the plan includes.
export async function resetModules(formData: FormData) {
  const admin = String(formData.get("kind") || "school") === "university" ? await guard("inst.manage", "reset university modules", `university ${formData.get("id")}`) : await guardSchool(Number(formData.get("id")), "Reset modules to the plan");
  const id = Number(formData.get("id"));
  const kind = String(formData.get("kind") || "school") === "university" ? "university" : "school";
  if (!id) return;
  // the features switched off one by one (1181) stay as they are: they have their own page
  const { data: now } = await admin.from(kind).select("module_overrides").eq("id", id).single();
  const keep = Object.fromEntries(Object.entries((now?.module_overrides as Record<string, boolean> | null) ?? {}).filter(([k]) => k.startsWith("closed:")));
  await admin.from(kind).update({ module_overrides: keep }).eq("id", id);
  refreshBrand();
  revalidatePath("/console");
}

// Moving an institution to another plan switches its modules at once (and a
// university's campuses follow it).
export async function setPlan(formData: FormData) {
  const admin = await guard("billing.manage", "moved institution to a plan");
  const id = Number(formData.get("id"));
  const plan = String(formData.get("plan") || "").trim();
  const kind = String(formData.get("kind"));
  if (!id || !plan) return;
  const { data: exists } = await admin.schema("core" as never).from("plan" as never).select("code").eq("product_code", "campustwin").eq("code", plan).maybeSingle();
  if (!exists) return;
  await admin.from(kind === "university" ? "university" : "school").update({ plan }).eq("id", id);
  refreshBrand();
  revalidatePath("/console");
}

// ------------------------------------------------------------------ plans
const PLAN_MODULES = ["fees", "library", "homework", "admissions", "hr", "transport"] as const;
export type PlanResult = { ok: boolean; message: string } | null;

// Create or change a CampusTwin plan. Changing which modules it includes
// updates every institution on the plan immediately (database trigger).
export async function savePlan(_prev: PlanResult, formData: FormData): Promise<PlanResult> {
  const admin = await guard("billing.manage", "saved plan");
  const id = String(formData.get("planId") || "");
  const name = String(formData.get("name") || "").replace(/\s+/g, " ").trim().slice(0, 40);
  const code = (String(formData.get("code") || "") || name).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
  const rupees = Number(formData.get("price") || 0);
  if (!name) return { ok: false, message: "Give the plan a name." };
  if (!/^[a-z][a-z0-9_-]{1,40}$/.test(code)) return { ok: false, message: "The plan code should start with a letter, like premium." };
  if (!Number.isFinite(rupees) || rupees < 0) return { ok: false, message: "The price should be a number of rupees." };
  const modules: Record<string, boolean> = { twin: false };
  for (const m of PLAN_MODULES) modules[m] = formData.get(`m_${m}`) === "on";
  const core = admin.schema("core" as never);
  if (id) {
    const { data: cur } = await core.from("plan" as never).select("features").eq("id", id).single();
    const features = { ...((cur as { features?: Record<string, unknown> } | null)?.features ?? {}), modules, unit: "student" };
    const { error } = await core.from("plan" as never).update({ name, price_paise: Math.round(rupees * 100), features, active: formData.get("active") === "on" } as never).eq("id", id);
    if (error) return { ok: false, message: "The plan could not be saved." };
  } else {
    const { error } = await core.from("plan" as never).insert({ product_code: "campustwin", code, name, price_paise: Math.round(rupees * 100), period: "year", features: { modules, unit: "student" }, active: true } as never);
    if (error) return { ok: false, message: error.code === "23505" ? `A plan with the code ${code} already exists.` : "The plan could not be added." };
  }
  refreshBrand();
  revalidatePath("/console");
  return { ok: true, message: id ? `${name} saved. Every institution on it now has these modules.` : `${name} added.` };
}

export async function updateBranding(formData: FormData) {
  const admin = String(formData.get("kind") || "school") === "university" ? await guard("inst.manage", "changed university branding", `university ${formData.get("id")}`) : await guardSchool(Number(formData.get("id")), "Changed branding");
  const id = Number(formData.get("id"));
  const kind = String(formData.get("kind"));
  if (!id) return;
  const patch: Record<string, string | null> = {
    name: String(formData.get("name") || "").trim(),
    primary_color: String(formData.get("primary_color") || "").trim() || "#0F6CBD",
  };
  if (kind !== "university") patch.place = String(formData.get("place") || "").trim() || null;
  const type = String(formData.get("institution_type") || "");
  if (kind !== "university" && (type === "school" || type === "college")) patch.institution_type = type;
  await admin.from(kind === "university" ? "university" : "school").update(patch as never).eq("id", id);
  refreshBrand();
  revalidatePath("/console");
}

// The logo: a picture uploaded in the console, never a typed address (owner, 28 Dec 2026). Each upload gets its own name, so
// the new logo shows at once and not an old saved copy.
type LogoKind = "school" | "university";
async function logoPrefix(kind: LogoKind, id: number, what: string) {
  if (!Number.isInteger(id) || id <= 0 || (kind !== "school" && kind !== "university")) throw new Error("Not authorized");
  const admin = kind === "university" ? await guard("inst.manage", what, `university ${id}`) : await guardSchool(id, what);
  if (kind === "school") return { admin, prefix: await tenantPrefixForSchool(id) };
  const { data } = await admin.from("university").select("slug").eq("id", id).single();
  return { admin, prefix: universityPrefix(data!.slug) };
}
export async function signLogo(kind: LogoKind, id: number, contentType: string, what: "logo" | "drawing" = "logo"): Promise<{ ok: true; uploadUrl: string; publicUrl: string } | { ok: false; error: string }> {
  if (!/^image\/(png|jpeg|webp)$/.test(contentType)) return { ok: false, error: "Choose a PNG or JPEG picture." };
  const { prefix } = await logoPrefix(kind, id, what === "drawing" ? "started a sign-in drawing upload" : "started a logo upload");
  const key = `${prefix}/brand/${what === "drawing" ? "drawing" : "logo"}-${crypto.randomUUID()}.${contentType.slice(6).replace("jpeg", "jpg")}`;
  return { ok: true, uploadUrl: await presignPut(key, 300, contentType), publicUrl: publicUrl(key) };
}
/** url null: no logo, the short name shows instead */
export async function saveLogo(kind: LogoKind, id: number, url: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const { admin, prefix } = await logoPrefix(kind, id, url ? "changed the logo" : "removed the logo");
  if (url && !urlUnderPrefix(url, `${prefix}/brand`)) return { ok: false, error: "That logo could not be saved." };
  const table = kind === "university" ? "university" : "school";
  const { data: cur } = await admin.from(table).select("logo_url").eq("id", id).maybeSingle();
  const { error } = await admin.from(table).update({ logo_url: url ?? "none" } as never).eq("id", id);
  if (error) return { ok: false, error: "That logo could not be saved." };
  const old = cur?.logo_url;
  if (old && old !== url && urlUnderPrefix(old, `${prefix}/brand`)) await deleteObject(old);
  refreshBrand();
  revalidatePath("/console");
  return { ok: true };
}
/** The drawing at the bottom of the sign-in screens (1163); url null: the built-in one shows */
export async function saveDrawing(kind: LogoKind, id: number, url: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const { admin, prefix } = await logoPrefix(kind, id, url ? "changed the sign-in drawing" : "removed the sign-in drawing");
  if (url && !urlUnderPrefix(url, `${prefix}/brand`)) return { ok: false, error: "That drawing could not be saved." };
  const table = kind === "university" ? "university" : "school";
  const { data: cur } = await admin.from(table).select("login_art_url" as never).eq("id", id).maybeSingle();
  const { error } = await admin.from(table).update({ login_art_url: url } as never).eq("id", id);
  if (error) return { ok: false, error: "That drawing could not be saved." };
  const old = (cur as { login_art_url: string | null } | null)?.login_art_url;
  if (old && old !== url && urlUnderPrefix(old, `${prefix}/brand`)) await deleteObject(old);
  refreshBrand();
  revalidatePath("/console");
  return { ok: true };
}

// Make an existing account the central admin of a university (gives cross-campus
// access). The person must already have an account (a profile).
export async function assignCentralAdmin(formData: FormData): Promise<void> {
  const admin = await guard("inst.manage", "made a central admin");
  const universityId = Number(formData.get("universityId"));
  const email = String(formData.get("email") || "").trim().toLowerCase();
  if (!universityId || !email) return;
  const { data: list } = await admin.auth.admin.listUsers();
  const user = list?.users?.find((u) => (u.email ?? "").toLowerCase() === email);
  if (!user) return;
  const { data: profile } = await admin.from("profile").select("id, school_id").eq("id", user.id).maybeSingle();
  if (!profile) return;
  await admin.from("profile").update({ university_id: universityId, active_campus_id: profile.school_id }).eq("id", user.id);
  revalidatePath(`/console/university/${universityId}`);
}

// Give a school its first leader login (principal or office) without any
// script: the person then signs in with Google using this email.
export type LoginResult = { ok: boolean; message: string } | null;
export async function grantSchoolLogin(_prev: LoginResult, formData: FormData): Promise<LoginResult> {
  const admin = await guardSchool(Number(formData.get("schoolId")), "Gave a leader login");
  const schoolId = Number(formData.get("schoolId"));
  const name = String(formData.get("name") || "").replace(/\s+/g, " ").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const role = String(formData.get("role") || "");
  if (!schoolId) return { ok: false, message: "School not found." };
  if (!name) return { ok: false, message: "Type the person's full name." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: "Type a proper email address, like name@gmail.com." };
  if (!["principal", "office"].includes(role)) return { ok: false, message: "Choose Principal or School office." };
  const exact = email.replace(/[\\%_]/g, (c) => `\\${c}`);
  // An email can open only one record anywhere, or sign-in would be ambiguous.
  const [st, gu, su] = await Promise.all([
    admin.from("staff").select("full_name, school_id").ilike("email", exact).limit(1),
    admin.from("guardian").select("full_name, school_id").ilike("email", exact).limit(1),
    admin.from("student").select("full_name, school_id").ilike("email", exact).limit(1),
  ]);
  const taken = st.data?.[0] ?? gu.data?.[0] ?? su.data?.[0];
  if (taken) return { ok: false, message: `${email} already signs in as ${taken.full_name}${taken.school_id === schoolId ? " at this school" : " at another school"}. Use a different email.` };
  const { error } = await admin.from("staff").insert({ school_id: schoolId, full_name: name, email, role: role as never });
  if (error) return { ok: false, message: "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath(`/console/school/${schoolId}/access`);
  return { ok: true, message: `${name} can now sign in with Google as ${email}.` };
}

// ------------------------------------------------------------------ upgrade requests
// Approving moves the school (or, for a campus, its university) to the
// requested plan; the database then switches the modules.
export async function decidePlanRequest(formData: FormData) {
  const admin = await guard("billing.manage", "decided plan request");
  const id = Number(formData.get("id"));
  const decision = String(formData.get("decision")) === "approve" ? "approved" : "declined";
  if (!id) return;
  const { data: req } = await admin.from("plan_request" as never).select("id, school_id, requested_plan, status").eq("id", id).maybeSingle();
  const r = req as { id: number; school_id: number; requested_plan: string; status: string } | null;
  if (!r || r.status !== "pending") return;
  if (decision === "approved") {
    const { data: s } = await admin.from("school").select("university_id").eq("id", r.school_id).single();
    if (s?.university_id) await admin.from("university").update({ plan: r.requested_plan }).eq("id", s.university_id);
    else await admin.from("school").update({ plan: r.requested_plan }).eq("id", r.school_id);
  }
  await admin.from("plan_request" as never).update({ status: decision, decided_at: new Date().toISOString() } as never).eq("id", id);
  refreshBrand();
  revalidatePath("/console");
}
