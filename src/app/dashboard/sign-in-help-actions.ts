"use server";
import { headers } from "next/headers";
import { getSession } from "@/lib/session";
import { isConsoleEmail, isOwnerEmail } from "@/lib/owner";
import { gate } from "@/lib/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { coreClient } from "@/lib/auth/core-client";
import { findRecords, resolveLogin } from "@/lib/auth/resolve-login";
import { customHost } from "@/lib/web-address";

// Sign-in help for a person on the institution's records (no email is ever sent):
//   * a one-time "set your password" link for a NEW person who has no password yet (24 hours, single use), and
//   * "reset 2-step" for someone who lost their device: removes their passkeys, authenticator and backup codes, and
//     signs their other devices out, so they set up again at their next password sign-in.
// Who: the institution's head, office or IT coordinator (for their own people), and the platform owner in the
// console (for anyone). The head and the IT coordinator are helped by the head only; the office by the head or the
// IT coordinator (owner, 10 Dec 2026: the IT coordinator helps everyone except the head, the main admin and other
// coordinators; the database says who those are, 0970 it_may_help). Every use is written to the institution's access log.

export type Kind = "staff" | "student" | "guardian";
type Via = "school" | "console";
type Fail = { ok: false; error: string };
type Target = { kind: Kind; id: number; name: string; email: string; schoolId: number; top: boolean; office: boolean };

const TABLE = { staff: "staff", student: "student", guardian: "guardian" } as const;

async function load(kind: Kind, id: number): Promise<Target | null> {
  if (!Number.isInteger(id) || id <= 0 || !(kind in TABLE)) return null;
  const admin = createAdminClient();
  const cols = kind === "staff" ? "id, full_name, email, school_id, role, erp_coordinator" : "id, full_name, email, school_id";
  const { data } = await admin.from(TABLE[kind]).select(cols as never).eq("id", id).maybeSingle();
  const r = data as unknown as { id: number; full_name: string; email: string | null; school_id: number; role?: string; erp_coordinator?: boolean } | null;
  if (!r) return null;
  return { kind, id: r.id, name: r.full_name, email: (r.email ?? "").trim().toLowerCase(), schoolId: Number(r.school_id),
    top: kind === "staff" && (["principal", "management"].includes(r.role ?? "") || !!r.erp_coordinator || (await isCoordinatorStaff(r.id))),
    office: kind === "staff" && r.role === "office" };
}

// an IT coordinator by position (colleges and universities)
async function isCoordinatorStaff(staffId: number): Promise<boolean> {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (createAdminClient() as any).from("staff_position").select("id, ends_on, starts_on, position_title!inner(access_type)")
    .eq("staff_id", staffId).eq("position_title.access_type", "erp_coordinator").lte("starts_on", today);
  return ((data ?? []) as unknown as { ends_on: string | null }[]).some((p) => !p.ends_on || p.ends_on >= today);
}

// Who is acting, and may they act on this person?
async function authorise(t: Target, via: Via): Promise<{ actor: string | null; error?: string }> {
  if (via === "console") {
    if (!(await gate("inst.manage", "institutions", "sign-in help", t.email ?? null))) return { actor: null, error: "Not allowed." };
    return { actor: null };
  }
  const s = await getSession();
  if (!s) return { actor: null, error: "Sign in again." };
  const may = s.isHead || s.erpCoordinator || s.baseStaffRole === "office" || s.staffRole === "office";
  if (!may) return { actor: null, error: "Only the head, office or IT coordinator can do this." };
  const here = t.schoolId === s.schoolId || (s.isUniversityAdmin && s.campuses.some((c) => c.id === t.schoolId));
  if (!here) return { actor: null, error: "This person is not at your institution." };
  if (t.top && !s.isHead) return { actor: null, error: "Only the head can help the head or the IT coordinator." };
  if (t.office && !s.isHead && !s.erpCoordinator) return { actor: null, error: "Only the head or the IT coordinator can help the office." };
  // the IT coordinator never helps the main admin, an owner login or another coordinator (the database knows them all)
  if (s.erpCoordinator && !s.isHead && t.email) {
    const admin = createAdminClient();
    const [{ data: uid }, { data: sc }] = await Promise.all([
      admin.rpc("auth_user_for_email" as never, { p_email: t.email } as never),
      admin.from("school").select("org_id").eq("id", t.schoolId).maybeSingle(),
    ]);
    const org = (sc as { org_id: string | null } | null)?.org_id;
    if (uid && org) {
      const { createClient } = await import("@/lib/supabase/server");
      const { data: ok } = await (await createClient()).rpc("it_may_help" as never, { p_org: org, p_user: uid } as never);
      const err = (ok as { error?: string } | null)?.error;
      if (err) return { actor: null, error: err };
    }
  }
  return { actor: s.userId };
}

// The person's login must belong to this institution alone (or its university): an office must not be able to take
// over a login that also opens another institution, nor an owner's or support officer's.
async function ownLoginOnly(t: Target, via: Via): Promise<string | null> {
  if (!t.email) return "This person has no email on record. Add one first.";
  if (via === "console") return null;
  if ((await isOwnerEmail(t.email)) || (await isConsoleEmail(t.email))) return "This account signs in with Google or Microsoft.";
  const admin = createAdminClient();
  const recs = await findRecords(admin, t.email);
  const ids = [...new Set(recs.map((r) => r.schoolId))];
  if (ids.length > 1 || (ids.length === 1 && ids[0] !== t.schoolId)) {
    const { data } = await admin.from("school").select("id, university_id").in("id", [...ids, t.schoolId]);
    const uni = new Set(((data ?? []) as { university_id: number | null }[]).map((r) => r.university_id));
    if (uni.size !== 1 || uni.has(null)) return "This email is also on another institution's records. Ask them to sign in with Google or Microsoft.";
  }
  return null;
}

async function note(t: Target, actor: string | null, action: string, label: string) {
  const h = await headers();
  await createAdminClient().rpc("access_log_security" as never, {
    p_school: t.schoolId, p_actor: actor, p_target: t.name, p_action: action, p_label: label,
    p_ip: h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, p_ua: h.get("user-agent"), p_country: h.get("cf-ipcountry"),
  } as never);
}

export async function makePasswordLink(kind: Kind, id: number, via: Via = "school"): Promise<{ ok: true; url: string; name: string } | Fail> {
  const t = await load(kind, id);
  if (!t) return { ok: false, error: "Person not found." };
  const who = await authorise(t, via);
  if (who.error) return { ok: false, error: who.error };
  const problem = await ownLoginOnly(t, via);
  if (problem) return { ok: false, error: problem };
  const admin = createAdminClient();
  const { data: school } = await admin.from("school").select("slug").eq("id", t.schoolId).maybeSingle();
  const login = await resolveLogin(admin, t.email, (school as { slug: string } | null)?.slug ?? null);
  if (!login) return { ok: false, error: "No login could be made for this email." };
  const { data, error } = await coreClient().rpc("password_set_issue", { p_user: login.userId, p_by: who.actor, p_school: t.schoolId });
  if (error || !data) return { ok: false, error: /already has a password/.test(error?.message ?? "") ? "This person already has a password. If they lost their device, reset their 2-step instead." : "The link couldn't be made. Try again." };
  const h = await headers();
  let host = h.get("host") ?? "campustwin.org";
  // made on an institution's own address (0901): the link still goes through our fixed address, which sends the person
  // back to the institution's main address once the password is set
  const slug = (school as { slug: string } | null)?.slug;
  if (slug && (await customHost(host))) host = `${slug}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}`;
  const url = `${/^localhost/.test(host) ? "http" : "https"}://${host}/set-password/${data as string}`;
  await note(t, who.actor, "password link made", `Set-your-password link made for ${t.name} (valid 24 hours)`);
  return { ok: true, url, name: t.name };
}

export async function resetSecondStep(kind: Kind, id: number, via: Via = "school"): Promise<{ ok: true; removed: number; name: string } | Fail> {
  const t = await load(kind, id);
  if (!t) return { ok: false, error: "Person not found." };
  const who = await authorise(t, via);
  if (who.error) return { ok: false, error: who.error };
  const problem = await ownLoginOnly(t, via);
  if (problem) return { ok: false, error: problem };
  const admin = createAdminClient();
  const { data: uid } = await admin.rpc("auth_user_for_email" as never, { p_email: t.email } as never);
  if (!uid) return { ok: false, error: "This person has not signed in yet, so there is nothing to reset." };
  const { data, error } = await coreClient().rpc("mfa_reset", { p_user: uid as unknown as string });
  if (error) return { ok: false, error: "The reset didn't go through. Try again." };
  await note(t, who.actor, "2-step reset", `2-step reset for ${t.name}: fingerprints, authenticator and backup codes removed`);
  return { ok: true, removed: Number(data ?? 0), name: t.name };
}

// ---------------------------------------------------------------- devices of a position login (0298)
// The head / IT coordinator / office (as for the other help) see each device that has signed in to a person's login
// and may sign one out. Every sign-out is written to the access log.
export type PersonDevice = { id: string; name: string | null; browser: string | null; os: string | null; ip: string | null; city: string | null; region: string | null; first_seen: string; last_seen: string; signed_in: number };

async function loginOf(t: Target): Promise<string | null> {
  const { data } = await createAdminClient().rpc("auth_user_for_email" as never, { p_email: t.email } as never);
  return (data as unknown as string | null) ?? null;
}
export async function devicesOfPerson(kind: Kind, id: number, via: Via = "school"): Promise<{ ok: true; devices: PersonDevice[] } | Fail> {
  const t = await load(kind, id);
  if (!t) return { ok: false, error: "Person not found." };
  const who = await authorise(t, via);
  if (who.error) return { ok: false, error: who.error };
  const uid = t.email ? await loginOf(t) : null;
  if (!uid) return { ok: true, devices: [] };
  const { data } = await coreClient().rpc("device_list", { p_user: uid, p_this: "" });
  return { ok: true, devices: (data ?? []) as PersonDevice[] };
}
export async function signOutPersonDevice(kind: Kind, id: number, deviceId: string, via: Via = "school"): Promise<{ ok: true; name: string } | Fail> {
  const t = await load(kind, id);
  if (!t) return { ok: false, error: "Person not found." };
  const who = await authorise(t, via);
  if (who.error) return { ok: false, error: who.error };
  const uid = t.email ? await loginOf(t) : null;
  if (!uid) return { ok: false, error: "This person has no login yet." };
  const { data: list } = await coreClient().rpc("device_list", { p_user: uid, p_this: "" });
  const dev = ((list ?? []) as PersonDevice[]).find((d) => d.id === deviceId);
  if (!dev) return { ok: false, error: "That device isn't on this login." };
  const { error } = await coreClient().rpc("device_revoke", { p_user: uid, p_device: deviceId });
  if (error) return { ok: false, error: "The device couldn't be signed out. Try again." };
  await note(t, who.actor, "device signed out", `Device ${dev.name ?? dev.browser ?? "unnamed"} signed out of ${t.name}'s login`);
  return { ok: true, name: dev.name ?? dev.browser ?? "The device" };
}
