import { headers } from "next/headers";
import { slugFromHost } from "@/lib/host-slug";
import { cache } from "react";
import { editionOf, isHigherEd, type Edition } from "@/core/edition";
import { relationGender } from "@/lib/gender";
import { createClient, getVerifiedClaims } from "@/lib/supabase/server";
import type { Database } from "@/lib/database.types";
import { getReference } from "@/lib/data/reference";

// "management" (0249): the institution's top head; reads everything, changes only owner settings.
export type StaffRole = Database["public"]["Enums"]["staff_role"];
export type ProfileRole = Database["public"]["Enums"]["profile_role"];
export type NavRole = "student" | "guardian" | "subject_teacher" | "class_teacher" | "principal" | "office" | "transport" | "management" | "support";

export type Session = {
  userId: string;
  role: ProfileRole;
  fullName: string;
  /** Picks the default picture: the staff or student record's gender, or a parent's relation. */
  gender?: string | null;
  /** The signed-in student's own picture. */
  photo?: string | null;
  locale: string;
  schoolId: number;
  staffId: number | null;
  guardianId: number | null;
  studentId: number | null;
  staffRole: StaffRole | null;
  // the staff record's own role, before positions (Principal, Registrar...) are added
  baseStaffRole: StaffRole | null;
  // campus-wide access types from current positions (colleges and universities)
  accessTypes: string[];
  // the head (principal record or head position, not a deputy), and a deputy head with nothing more
  isHead: boolean;
  deputyOnly: boolean;
  // effective role for labels (from staff.role)
  effectiveRole: StaffRole | "student" | "guardian";
  isAdminScope: boolean; // principal or office
  /** principal, office, or Management (0249): may read everything here; Management still writes nothing ordinary. */
  seesAll: boolean;
  /** Transport in-charge (0257): runs the transport module only. */
  transportHead: boolean;
  /** Teaches at least one section this year (allotments). */
  teaches: boolean;
  medicalOfficer: boolean;
  /** IT Coordinator (0263): runs the institution's setup (logins, records, classes, allotments, calendar); no fees, marks or medical. */
  erpCoordinator: boolean;
  /** The institution account's main (or backup) admin (core.account_main_admin), working at one of its campuses. */
  mainAdmin?: boolean;
  /** May do the institution's set-up (app.can_set_up): the office, the main admin or the IT coordinator (owner, 13 Dec 2026). */
  canSetUp?: boolean;
  isClassTeacher: boolean; // holds a class-teacher allotment this year (dynamic)
  // role used to build nav/quick-links: a staff member who class-teaches a
  // section is treated as class_teacher regardless of their static staff.role.
  navRole: NavRole;
  // The institution's registry: branding + which paid modules are switched on.
  school: SchoolBrand;
  // Multi-campus: set when this profile is a central university admin. The admin
  // works inside one "active" campus at a time (schoolId above already reflects
  // it, because current_school_id() returns the active campus), and can switch
  // between the university's campuses or see the cross-campus roll-up.
  isUniversityAdmin: boolean;
  university: UniversityBrand | null;
  activeCampusId: number | null;
  campuses: CampusLite[];
  /** Staff who are also a parent here (0271): the other view they can switch to, else null. */
  switchView: "staff" | "guardian" | null;
  /** Eternity Operations (0430): has an Operations role here (staff only); then menus show one "Operations" link. */
  opsAccess: boolean;
  /** Operations areas this person works in here (hostel, transport, library, front_desk, gate, inventory ...); their
   *  CampusTwin staff screens for these send them to ops.campustwin.org. Never changes navRole. */
  opsAreas: string[];
  /** Eternity Finance (0867): when this school's fees are kept in Finance (after its cut-over), the fee areas this staff member works in
   *  there ('fees' counter and lists, 'fee_setup', 'gateway') and the Finance organisation; the office's CampusTwin fee screens for these
   *  send them to finance.campustwin.org. Empty for everyone else, and for every school still on CampusTwin. */
  financeAreas?: string[];
  financeOrg?: string | null;
  /** CampusTwin Support working here under the institution's "can make changes" grant (0273); else absent. */
  support?: { officer: string; expiresAt: string; grantedBy: string };
};

export type UniversityBrand = {
  id: number;
  name: string;
  slug: string;
  shortName: string | null;
  logoUrl: string | null;
  primaryColor: string;
};
export type CampusLite = {
  id: number;
  name: string;
  slug: string;
  status: string;
  students: number;
  staff: number;
};

export type SchoolModules = Record<string, boolean>;
export type SchoolBrand = {
  slug: string;
  name: string;
  shortName: string | null;
  place: string | null;
  monogram: string | null;
  logoUrl: string | null;
  loginImageUrl: string | null;
  loginVideoId: string | null;
  primaryColor: string;
  modules: SchoolModules;
  status: string;
  /** School, college or university: decides menus, words and rules. */
  edition: Edition;
  /** College or university campus: higher-education features apply. */
  higherEd: boolean;
  /** The institution's TALK forum name ("TALK SNU"); null where there is none (schools). */
  talkName: string | null;
  /** TALK's own address label ("talksnu" for talksnu.campustwin.org). */
  talkHost: string | null;
};

// Load the signed-in user's profile (RLS: self-read). Returns null if signed out.
// Cached per request so the profile query runs once even though layout, page and
// data helpers all ask for the session. The identity comes from getClaims(),
// which verifies the JWT locally against the cached signing key — no auth-server
// round trip (the proxy has already refreshed the cookie if it had expired).
// The school, staff, parent and student details read with a login or membership.
// "none" means the institution chose to show no logo (the monogram is shown instead).
const realLogo = (u: string | null | undefined): string | null => (u && u.trim() && u.trim() !== "none" ? u.trim() : null);
const PROFILE_JOINS = "school:school_id(slug, name, short_name, place, monogram, logo_url, login_image_url, login_video_id, primary_color, modules, status, institution_type, university_id, talk_name, talk_host), staff:staff_id(role, email, gender, transport_head, medical_officer, erp_coordinator, left_on, teacher_allotment(academic_year_id, is_class_teacher), staff_position(school_id, starts_on, ends_on, title:title_id(access_type, scope_level), school:school_id(university_id))), guardian:guardian_id(email, relation), student:student_id(email, gender, photo_path)";

export const getSession = cache(async (): Promise<Session | null> => designKind(await readSession()));

// Design-time only (owner, 5 Dec): the School / College switcher in the top bar lets a demo STUDENT see the whole app
// (menu, pages, home) as it would be at the other kind of institution. Never in production; nothing is saved.
async function designKind(s: Session | null): Promise<Session | null> {
  if (!s || process.env.NODE_ENV === "production" || s.navRole !== "student") return s;
  const { cookies } = await import("next/headers");
  const k = (await cookies()).get("ct-design-kind")?.value;
  if (k !== "college" && k !== "school") return s;
  const edition: Edition = k;
  return { ...s, school: { ...s.school, edition, higherEd: isHigherEd(edition) } };
}

const readSession = async (): Promise<Session | null> => {
  const supabase = await createClient();
  const claims = await getVerifiedClaims();
  const userId = claims?.sub;
  if (!userId) return null;
  const user = { id: userId };

  // The profile and the current year do not depend on each other, and the year
  // is wanted by nearly every page anyway (getCurrentYear caches it per request),
  // so fetch them together rather than one after the other.
  const [{ data: profileRow }, year, { data: myRoles }] = await Promise.all([
    supabase
      .from("profile")
      .select(`id, role, full_name, locale, school_id, staff_id, guardian_id, student_id, university_id, active_campus_id, ${PROFILE_JOINS}`)
      .eq("id", user.id)
      .single(),
    getCurrentYear(),
    // memberships (0078), for the staff/parent view switch (0271)
    supabase.from("person_membership" as never).select("role, school_id").eq("user_id", user.id),
  ]);
  // No record of their own: CampusTwin Support working here under the institution's grant (0273), else nobody.
  if (!profileRow) return supportSession(supabase, userId);
  let data = profileRow;

  // One person may belong to several institutions (0078). On an institution's
  // own website they act as their membership there: staff before parent before
  // student. University central admins keep their campus switching instead.
  const hostSlug = slugFromHost((await headers()).get("host"));
  const homeSlug = (data.school as { slug?: string } | null)?.slug;
  if (hostSlug && hostSlug !== "console" && hostSlug !== homeSlug && !data.university_id) {
    const { data: mems } = await supabase
      .from("person_membership" as never)
      .select(`role, school_id, staff_id, guardian_id, student_id, ${PROFILE_JOINS}`)
      .eq("user_id", user.id);
    const order: Record<string, number> = { staff: 1, guardian: 2, student: 3 };
    const here = ((mems ?? []) as unknown as (typeof data & { school: { slug: string } | null })[])
      .filter((m) => m.school?.slug === hostSlug)
      .sort((a, b) => (order[a.role as string] ?? 9) - (order[b.role as string] ?? 9))[0];
    if (here) {
      data = { ...data, role: here.role, school_id: here.school_id, staff_id: here.staff_id, guardian_id: here.guardian_id, student_id: here.student_id,
        active_campus_id: null, school: here.school, staff: here.staff, guardian: here.guardian, student: here.student } as typeof data;
      // Remember it as the last used, so background work follows too.
      await supabase.rpc("use_membership" as never, { p_school: here.school_id } as never);
    }
  }

  // A staff member who has left (left_on before today) has no CampusTwin access any more (0660 ends the membership in
  // the database the same day; this stops the screens for a profile still pointing at the old staff record).
  const leftOn = data.role === "staff" ? (data.staff as { left_on?: string | null } | null)?.left_on ?? null : null;
  if (leftOn && leftOn < new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10)) return null;

  // Eternity Operations areas (0430), staff only; asked now so it runs alongside the position checks below
  const opsP = data.role === "staff" && data.staff_id ? opsAccessFor(`${user.id}:${data.school_id}:${(data as { active_campus_id: number | null }).active_campus_id ?? 0}`, supabase) : Promise.resolve(null);
  // Eternity Finance fee areas (0867), staff only: null until the school's fees move to Finance
  const finP = data.role === "staff" && data.staff_id ? financeAccessFor(`${user.id}:${data.school_id}:${(data as { active_campus_id: number | null }).active_campus_id ?? 0}`, supabase) : Promise.resolve(null);
  // the account's main admin does the set-up of a new institution (1005), asked alongside the rest
  const mainAdminP = data.role === "staff" && data.staff_id
    ? Promise.resolve(supabase.rpc("am_main_admin" as never)).then(({ data: d }) => d === true, () => false) : Promise.resolve(false);

  // Google sign-in follows the email on the school record: once the office
  // changes or removes it, a Google login stops working straight away.
  const providers = (claims?.app_metadata as { providers?: string[] } | undefined)?.providers ?? [];
  if (providers.includes("google")) {
    const recordEmail =
      (data.staff as { email: string | null } | null)?.email ??
      (data.guardian as { email: string | null } | null)?.email ??
      (data.student as { email: string | null } | null)?.email ?? null;
    const signedInAs = typeof claims?.email === "string" ? claims.email : "";
    if (!recordEmail || recordEmail.trim().toLowerCase() !== signedInAs.trim().toLowerCase()) return null;
  }

  const baseStaffRole = (data.staff as { role: StaffRole } | null)?.role ?? null;
  // Positions held now at this campus add to the base role, as in app.my_staff_role():
  // head or deputy head -> principal, registrar -> office (the database applies the same rule).
  const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const positions = (data.staff as { staff_position?: { school_id: number; starts_on: string; ends_on: string | null; title: { access_type: string; scope_level: string } | null; school: { university_id: number | null } | null }[] } | null)?.staff_position ?? [];
  const hereUni = (data.school as { university_id?: number | null } | null)?.university_id ?? null;
  // campus-wide and university-wide types: the database decides (app.my_access_types), so menus and checks agree
  const { data: dbTypes } = baseStaffRole && positions.length ? await supabase.rpc("my_access_types" as never) : { data: null };
  const scopedHere = [...new Set(positions
    .filter((p) => p.title && (p.school_id === ((data as { active_campus_id: number | null }).active_campus_id ?? data.school_id) || (p.title.scope_level === "university" && !!hereUni && p.school?.university_id === hereUni)) && (["campus", "university"].includes(p.title.scope_level) || ["dean", "dept_head", "programme_coord"].includes(p.title.access_type)) && p.starts_on <= todayIST && (!p.ends_on || p.ends_on >= todayIST))
    .map((p) => p.title!.access_type))];
  // the Hostel menu: wardens, residents and their families (the database decides, app-wide one check, only where hostels are on)
  const hostelOn = !!((data.school as { modules?: Record<string, boolean> | null } | null)?.modules?.hostel);
  const { data: inHostel } = hostelOn && !["principal", "office"].includes(baseStaffRole ?? "") ? await supabase.rpc("in_hostel" as never) : { data: false };
  // Transport in-charge (0257): a college position (transport_head, in dbTypes) or, at a school, a tick on the staff record
  const transportTick = !!(data.staff as { transport_head?: boolean; left_on?: string | null } | null)?.transport_head && !(data.staff as { left_on?: string | null } | null)?.left_on;
  // School nurse (0260): a tick on the staff record, schools only (the database checks the edition too)
  const scIsSchool = (data.school as { institution_type?: string | null; university_id?: number | null } | null)?.institution_type === "school" && !hereUni;
  const medicalTick = scIsSchool && !!(data.staff as { medical_officer?: boolean } | null)?.medical_officer && !(data.staff as { left_on?: string | null } | null)?.left_on;
  // IT Coordinator (0263): a college position (erp_coordinator, in dbTypes) or, at a school, a tick on the staff record
  const erpTick = scIsSchool && !!(data.staff as { erp_coordinator?: boolean } | null)?.erp_coordinator && !(data.staff as { left_on?: string | null } | null)?.left_on;
  const accessTypes = [...new Set([...(((dbTypes ?? []) as unknown as string[]) || []), ...scopedHere.filter((t) => ["dean", "dept_head", "programme_coord"].includes(t)), ...(inHostel === true ? ["hostel"] : []), ...(transportTick ? ["transport_head"] : []), ...(medicalTick ? ["medical_officer"] : []), ...(erpTick ? ["erp_coordinator"] : [])])];
  // Management first (0249): a governing position never picks up office powers from the staff record.
  const staffRole: StaffRole | null = baseStaffRole === "management" ? baseStaffRole
    : accessTypes.includes("governing") && baseStaffRole !== "principal" ? "management"
    : baseStaffRole === "principal" ? baseStaffRole
    : accessTypes.some((t) => t === "head" || t === "deputy_head") ? "principal"
    : baseStaffRole === "office" ? baseStaffRole
    : accessTypes.includes("registrar") ? "office" : baseStaffRole;
  const upgraded = staffRole !== baseStaffRole;
  const isHead = baseStaffRole === "principal" || accessTypes.includes("head");
  const deputyOnly = accessTypes.includes("deputy_head") && !isHead && baseStaffRole !== "office" && !accessTypes.includes("registrar");
  const effectiveRole: Session["effectiveRole"] =
    data.role === "staff" ? (staffRole ?? "office") : data.role;

  // Is this staff member a class teacher of any section in the current year?
  // Their allotments come with the profile, so this costs no extra trip.
  const allots = (data.staff as { teacher_allotment?: { academic_year_id: number; is_class_teacher: boolean }[] } | null)?.teacher_allotment ?? [];
  const isClassTeacher = !!year && allots.some((a) => a.is_class_teacher && a.academic_year_id === year.id);
  // Does this person teach this year at all? (allotments come with the profile, no extra trip)
  const teaches = !!year && allots.some((a) => a.academic_year_id === year.id);
  // College/university: someone on the teacher role who teaches nothing this year but holds a position
  // (Controller of Examinations, Librarian, Warden, Dean...) gets only that position's pages, not the teacher's.
  const scHE = isHigherEd(editionOf({ institution_type: (data.school as { institution_type?: string | null } | null)?.institution_type, university_id: hereUni }));
  const nonTeachingHolder = scHE && !upgraded && (staffRole === "subject_teacher" || staffRole === "class_teacher") && !teaches && accessTypes.length > 0;

  // A position that makes someone principal or office opens those menus even if they also class-teach.
  const navRole: NavRole = staffRole === "management" ? "management" : upgraded ? (staffRole as NavRole) : nonTeachingHolder ? "support" : isClassTeacher ? "class_teacher" : (effectiveRole as NavRole);

  const sc = data.school as unknown as {
    slug: string; name: string; short_name: string | null; place: string | null; monogram: string | null;
    logo_url: string | null; login_image_url: string | null; login_video_id: string | null;
    primary_color: string; modules: SchoolModules | null; status: string;
    institution_type?: string | null; university_id?: number | null; talk_name?: string | null; talk_host?: string | null;
  } | null;
  let school: SchoolBrand = {
    slug: sc?.slug ?? "",
    name: sc?.name ?? "",
    shortName: sc?.short_name ?? null,
    place: sc?.place ?? null,
    monogram: sc?.monogram ?? null,
    logoUrl: realLogo(sc?.logo_url),
    loginImageUrl: sc?.login_image_url ?? null,
    loginVideoId: sc?.login_video_id ?? null,
    primaryColor: sc?.primary_color ?? "#2a5ee0",
    modules: (sc?.modules as SchoolModules) ?? {},
    status: sc?.status ?? "active",
    edition: editionOf({ institution_type: sc?.institution_type, university_id: sc?.university_id }),
    higherEd: isHigherEd(editionOf({ institution_type: sc?.institution_type, university_id: sc?.university_id })),
    talkName: sc?.talk_name ?? null,
    talkHost: sc?.talk_host ?? null,
  };

  const universityId = (data as { university_id: number | null }).university_id ?? null;
  const activeCampusId = (data as { active_campus_id: number | null }).active_campus_id ?? null;

  // A central admin working inside a campus: both the data scope (current_school_id
  // = active campus) and the displayed brand follow that campus, not their home
  // school. Fetch the active campus's brand to keep the shell consistent.
  if (activeCampusId && activeCampusId !== data.school_id) {
    const { data: ac } = await supabase
      .from("school")
      .select("slug, name, short_name, place, monogram, logo_url, login_image_url, login_video_id, primary_color, modules, status, institution_type, university_id, talk_name, talk_host")
      .eq("id", activeCampusId)
      .maybeSingle();
    const a = ac as unknown as typeof sc;
    if (a) {
      school = {
        slug: a.slug, name: a.name, shortName: a.short_name, place: a.place, monogram: a.monogram,
        logoUrl: realLogo(a.logo_url), loginImageUrl: a.login_image_url, loginVideoId: a.login_video_id,
        primaryColor: a.primary_color ?? "#2a5ee0", modules: (a.modules as SchoolModules) ?? {}, status: a.status ?? "active",
        edition: editionOf(a),
        higherEd: isHigherEd(editionOf(a)),
        talkName: a.talk_name ?? null,
        talkHost: a.talk_host ?? null,
      };
    }
  }

  // Central university admin: load the university brand and the campus list
  // (via the SECURITY DEFINER roll-up, which returns all of this university's
  // campuses even though normal RLS only exposes the active one).
  let university: UniversityBrand | null = null;
  let campuses: CampusLite[] = [];
  if (universityId) {
    const [{ data: uni }, { data: rollup }] = await Promise.all([
      supabase.from("university").select("id, name, slug, short_name, logo_url, primary_color").eq("id", universityId).maybeSingle(),
      supabase.rpc("university_overview"),
    ]);
    if (uni) {
      university = {
        id: uni.id,
        name: uni.name,
        slug: uni.slug,
        shortName: uni.short_name ?? null,
        logoUrl: realLogo(uni.logo_url),
        primaryColor: uni.primary_color ?? "#2a5ee0",
      };
    }
    campuses = ((rollup as { campus_id: number; campus_name: string; slug: string; status: string; students: number; staff: number }[] | null) ?? [])
      .map((c) => ({ id: c.campus_id, name: c.campus_name, slug: c.slug, status: c.status, students: Number(c.students), staff: Number(c.staff) }));
  }

  const [ops, fin, mainAdmin] = await Promise.all([opsP, finP, mainAdminP]);
  const heldHere = (r: string) => ((myRoles ?? []) as unknown as { role: string; school_id: number }[]).some((m) => m.role === r && m.school_id === data.school_id);
  return {
    userId: data.id,
    role: data.role,
    fullName: data.full_name,
    gender: data.role === "staff" ? (data.staff as { gender?: string | null } | null)?.gender ?? null
      : data.role === "student" ? (data.student as { gender?: string | null } | null)?.gender ?? null
      : relationGender((data.guardian as { relation?: string | null } | null)?.relation),
    photo: data.role === "student" ? (data.student as { photo_path?: string | null } | null)?.photo_path ?? null : null,
    locale: data.locale,
    schoolId: activeCampusId ?? data.school_id,
    staffId: data.staff_id,
    guardianId: data.guardian_id,
    studentId: data.student_id,
    staffRole,
    baseStaffRole,
    // the account's main admin opens the set-up pages (routes list "main_admin" in their types, 1005); never a database access type
    accessTypes: mainAdmin && staffRole !== "management" && !accessTypes.includes("main_admin") ? [...accessTypes, "main_admin"] : accessTypes,
    isHead,
    deputyOnly,
    effectiveRole,
    isAdminScope: staffRole === "principal" || staffRole === "office",
    seesAll: staffRole === "principal" || staffRole === "office" || staffRole === "management",
    transportHead: accessTypes.includes("transport_head"),
    medicalOfficer: accessTypes.includes("medical_officer"),
    erpCoordinator: accessTypes.includes("erp_coordinator"),
    mainAdmin,
    canSetUp: staffRole !== "management" && (staffRole === "office" || accessTypes.includes("erp_coordinator") || mainAdmin),
    isClassTeacher,
    teaches,
    navRole,
    school,
    isUniversityAdmin: !!university,
    university,
    activeCampusId,
    campuses,
    opsAccess: !!ops,
    opsAreas: ops?.areas ?? [],
    financeAreas: fin?.areas ?? [],
    financeOrg: fin?.org ?? null,
    switchView: data.university_id ? null
      : data.role === "staff" && heldHere("guardian") ? "guardian"
      : data.role === "guardian" && heldHere("staff") ? "staff" : null,
  };
};

// Eternity Operations access (0430): null = none here. Kept a minute per person and campus in this Worker copy
// (unit assignments change rarely); a failed read counts as "none" and is not kept.
type OpsAccess = { areas: string[]; admin: boolean };
const opsCache = new Map<string, { at: number; value: Promise<OpsAccess | null> }>();
function opsAccessFor(key: string, supabase: Awaited<ReturnType<typeof createClient>>): Promise<OpsAccess | null> {
  const hit = opsCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const value = Promise.resolve(supabase.rpc("ops_my_access" as never)).then(({ data, error }) => {
    if (error) { opsCache.delete(key); return null; }
    const d = data as { areas?: unknown; admin?: unknown } | null;
    return d ? { areas: Array.isArray(d.areas) ? d.areas.filter((a): a is string => typeof a === "string") : [], admin: d.admin === true } : null;
  }, () => { opsCache.delete(key); return null; });
  opsCache.set(key, { at: Date.now(), value });
  if (opsCache.size > 500) opsCache.delete(opsCache.keys().next().value as string);
  return value;
}

// Eternity Finance fee areas (0867 fin_my_access): null = the school's fees are still in CampusTwin, or this person has no Finance role
// there. Kept a minute per person and campus, as Operations access; a failed read counts as "none" and is not kept.
type FinanceAccess = { org: string; areas: string[] };
const finCache = new Map<string, { at: number; value: Promise<FinanceAccess | null> }>();
function financeAccessFor(key: string, supabase: Awaited<ReturnType<typeof createClient>>): Promise<FinanceAccess | null> {
  const hit = finCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const value = Promise.resolve(supabase.rpc("fin_my_access" as never)).then(({ data, error }) => {
    if (error) { finCache.delete(key); return null; }
    const d = data as { org?: unknown; areas?: unknown } | null;
    if (!d || typeof d.org !== "string") return null;
    return { org: d.org, areas: Array.isArray(d.areas) ? d.areas.filter((a): a is string => typeof a === "string") : [] };
  }, () => { finCache.delete(key); return null; });
  finCache.set(key, { at: Date.now(), value });
  if (finCache.size > 500) finCache.delete(finCache.keys().next().value as string);
  return value;
}

// CampusTwin Support (0273): a company support officer with no record here, working on the institution's own
// website while it has granted "can make changes" access. The database decides (my_support_access reads the
// signed-in email and the website's institution); they work as the IT coordinator, with no staff record.
async function supportSession(supabase: Awaited<ReturnType<typeof createClient>>, userId: string): Promise<Session | null> {
  const { data: acc } = await supabase.rpc("my_support_access" as never);
  const a = acc as { school_id: number; officer: string; expires_at: string; granted_by: string } | null;
  if (!a?.school_id) return null;
  const { data: row } = await supabase.from("school")
    .select("slug, name, short_name, place, monogram, logo_url, login_image_url, login_video_id, primary_color, modules, status, institution_type, university_id, talk_name, talk_host")
    .eq("id", a.school_id).maybeSingle();
  const sc = row as unknown as {
    slug: string; name: string; short_name: string | null; place: string | null; monogram: string | null; logo_url: string | null;
    login_image_url: string | null; login_video_id: string | null; primary_color: string | null; modules: SchoolModules | null; status: string | null;
    institution_type: string | null; university_id: number | null; talk_name: string | null; talk_host: string | null;
  } | null;
  if (!sc) return null;
  const edition = editionOf({ institution_type: sc.institution_type, university_id: sc.university_id });
  return {
    userId, role: "staff", fullName: `CampusTwin Support: ${a.officer}`, locale: "en", schoolId: a.school_id,
    staffId: null, guardianId: null, studentId: null, staffRole: "support", baseStaffRole: "support",
    accessTypes: ["erp_coordinator"], isHead: false, deputyOnly: false, effectiveRole: "support",
    isAdminScope: false, seesAll: false, transportHead: false, teaches: false, medicalOfficer: false, erpCoordinator: true,
    canSetUp: true, isClassTeacher: false, navRole: "support",
    school: {
      slug: sc.slug, name: sc.name, shortName: sc.short_name, place: sc.place, monogram: sc.monogram, logoUrl: realLogo(sc.logo_url),
      loginImageUrl: sc.login_image_url, loginVideoId: sc.login_video_id, primaryColor: sc.primary_color ?? "#2a5ee0",
      modules: sc.modules ?? {}, status: sc.status ?? "active", edition, higherEd: isHigherEd(edition),
      talkName: sc.talk_name, talkHost: sc.talk_host,
    },
    isUniversityAdmin: false, university: null, activeCampusId: null, campuses: [], switchView: null, opsAccess: false, opsAreas: [],
    support: { officer: a.officer, expiresAt: a.expires_at, grantedBy: a.granted_by },
  };
}

// A student's identity card: gender, roll no, class-section label (e.g. "VIII-A")
// and the section's class teacher. Cached per request. Null if not enrolled.
export type Gender = Database["public"]["Enums"]["gender_type"];
export type StudentCard = { gender: Gender | null; roll: number | null; classSection: string | null; classTeacher: string | null };
export const getStudentCard = cache(async (studentId: number): Promise<StudentCard | null> => {
  const supabase = await createClient();
  const year = await getCurrentYear();
  if (!year) return null;
  const { data: enr } = await supabase
    .from("student_enrollment")
    .select("roll_no, section_id, section:section_id(name, class:class_id(name)), student:student_id(gender)")
    .eq("student_id", studentId)
    .eq("academic_year_id", year.id)
    .single();
  if (!enr) return null;
  const sec = enr.section as unknown as { name: string; class: { name: string } | null } | null;
  const classSection = sec ? (sec.class ? `${sec.class.name}-${sec.name}` : sec.name) : null;
  const gender = (enr.student as unknown as { gender: Gender | null } | null)?.gender ?? null;

  let classTeacher: string | null = null;
  if (enr.section_id) {
    const { data: ct } = await supabase
      .from("teacher_allotment")
      .select("staff:staff_id(full_name)")
      .eq("section_id", enr.section_id)
      .eq("academic_year_id", year.id)
      .eq("is_class_teacher", true)
      .limit(1)
      .maybeSingle();
    classTeacher = (ct?.staff as unknown as { full_name: string } | null)?.full_name ?? null;
  }
  return { gender, roll: enr.roll_no, classSection, classTeacher };
});

// Current academic year — from the shared reference copy (no database trip).
export const getCurrentYear = cache(async () => (await getReference()).currentYear);
