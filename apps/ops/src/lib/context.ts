/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";
import { closedPages, stopIfClosed } from "@/lib/features";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient, ORG_COOKIE, SLUG_RE } from "@/lib/supabase";
import { loose } from "@/lib/loose";
import { requireStrong } from "@/lib/strong";
import { claimInfo } from "@/lib/second-step";

// ---------------------------------------------------------------------------------------------------------------
// SHARED CONTRACT (package A). Packages B-E read this; only A changes it, and only by adding fields.
// The database decides everything (0314: app.ops_head_areas, app.my_ops_unit_ids, row security); these values only
// decide what the menu and pages show.
// ---------------------------------------------------------------------------------------------------------------
import { AREAS, type OpsArea, type UnitKind, type UnitRole } from "@/lib/ops-labels";
export * from "@/lib/ops-labels";

export type OpsUnit = {
  id: number; kind: UnitKind; area: OpsArea; name: string; code: string | null; parentId: number | null; active: boolean;
  /** What this person may do in the unit: head (run it), staff (work in it), viewer (read). */
  myRole: UnitRole;
};
export type School = {
  id: number; slug: string; name: string; shortName: string | null; monogram: string | null; logoUrl: string | null;
  colour: string; institutionType: string | null; universityId: number | null; higherEd: boolean;
};
export type Institution = { schoolId: number; slug: string; name: string };

export type OpsCtx = {
  /** Pages our console has switched off here (1181); menus leave them out, src/lib/features.ts stops them. */
  closed: string[];
  db: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  email: string | null;
  staff: { id: number; name: string; role: string };
  school: School;
  /** Operations roles (0314 app.ops_roles): grant roles (ops_head, hostel_head ...), position types (warden, librarian ...),
   *  office, principal, management, erp, crew (driver/conductor), unit_staff. */
  roles: string[];
  /** Manages units, unit staff and head roles (office, principal, IT coordinator, Operations Head). */
  admin: boolean;
  /** Areas where every unit can be read / changed. */
  readAreas: OpsArea[];
  writeAreas: OpsArea[];
  /** Every unit this person can see (heads: every unit of their areas), archived ones included (u.active). */
  units: OpsUnit[];
  /** Area switched on for the institution (hostel/transport/library follow CampusTwin's flags; the rest are on unless off). */
  modules: Record<OpsArea, boolean>;
  /** Management (and anyone with only viewer access): can look, never change. */
  readOnly: boolean;
  /** University central admin: works in one campus at a time (campus switch in the top bar). */
  universityAdmin: boolean;
  campuses: { id: number; name: string; slug: string }[];
  institutions: Institution[];
  /** Finance trust groups this person may see group-wide Operations figures for (0879); empty for almost everyone. */
  trustGroups: GroupRef[];
  /** The institution's IT coordinator at this campus (0975): settings and fixes, never data. */
  it: boolean;
  /** The IT coordinator with no other standing here (not office, principal, management, Operations Head): the IT pages only. */
  itOnly: boolean;
  /** The campus's organisation (the IT pages: issues, tickets, sign-in help). */
  orgId: string | null;
  /** A registered tablet's session (0986): the tablet and person it is tied to. null for ordinary logins. */
  device: { id: string; name: string; kind: string; staffName: string; idle: number } | null;
};
export type GroupRef = { id: number; name: string; owner: string };

export class LookupFailed extends Error {
  constructor() { super("The institution lookup failed. Try again."); this.name = "LookupFailed"; }
}

async function lookup<T = any>(call: () => PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await call();
      if (!r.error) return r.data;
    } catch {
      /* network failure: tried again below */
    }
  }
  throw new LookupFailed();
}

const HIGHER_ED = new Set(["college", "university"]);

// Everything a page needs: who, which campus, what they may see. Two database calls in parallel (the shell RPC and the
// institution list), cached for the request.
export const getOpsCtx = cache(async (): Promise<OpsCtx> => {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/login");
  await requireStrong(claims?.claims);
  // a tablet session: kept awake on every page; locked, ended or revoked sessions go back to the tablet's sign-in screen
  let device: OpsCtx["device"] = null;
  if (claimInfo(claims?.claims).device) {
    const { data: sc } = await loose(db).rpc("ops_dev_touch");
    if (!sc?.device_id) redirect("/device?locked=1");
    device = { id: String(sc.device_id), name: String(sc.name ?? ""), kind: String(sc.kind ?? ""), staffName: String(sc.staff_name ?? ""), idle: Number(sc.idle ?? 5) };
  }

  const chosen = ((await cookies()).get(ORG_COOKIE)?.value ?? "").toLowerCase();
  // Group view (0879): asked for everyone alongside the menu (no extra wait), so a head-office
  // person whose only link is a trust-group role still sees Group; a failure just hides it.
  const [nav, instRaw, groupsRaw] = await Promise.all([
    lookup(() => loose(db).rpc("ops_nav")),
    lookup(() => loose(db).rpc("ops_my_institutions")),
    loose(db).rpc("ops_group_mine").then((x) => x.data, () => null),
  ]);
  const institutions: Institution[] = ((instRaw ?? []) as any[]).map((r) => ({ schoolId: Number(r.school_id), slug: String(r.slug), name: String(r.name) }));
  // Several institutions and none chosen yet: ask which one (university central admins switch campus instead).
  if (!SLUG_RE.test(chosen) && institutions.length > 1 && !nav?.university_admin) redirect("/org");
  const roles: string[] = nav?.roles ?? [];
  if (!nav || !roles.length) {
    // staff at one institution whose CampusTwin profile currently points elsewhere (a parent login, say): choose it once
    if (institutions.length === 1 && chosen !== institutions[0].slug && !nav?.university_admin) redirect("/org");
    redirect(institutions.length > 1 && !nav?.university_admin ? "/org?none=1" : "/no-access");
  }

  const s = nav.school ?? {};
  const units: OpsUnit[] = ((nav.units ?? []) as any[]).map((u) => ({
    id: Number(u.id), kind: u.kind, area: u.area, name: u.name, code: u.code ?? null, parentId: u.parent_id ?? null, active: !!u.active, myRole: u.my_role ?? "viewer",
  }));
  const modules = Object.fromEntries(AREAS.map((a) => [a, nav.modules?.[a] !== false])) as Record<OpsArea, boolean>;
  const trustGroups: GroupRef[] = Array.isArray(groupsRaw) ? (groupsRaw as GroupRef[]) : [];
  const closed = await closedPages(typeof nav.org_id === "string" ? nav.org_id : null);
  await stopIfClosed(closed);
  return {
    closed,
    db,
    userId,
    email: (claims?.claims?.email as string | undefined) ?? null,
    staff: { id: Number(nav.staff?.id), name: nav.staff?.name ?? "", role: nav.staff?.role ?? "" },
    school: {
      id: Number(s.id), slug: s.slug, name: s.name, shortName: s.short_name ?? null, monogram: s.monogram ?? null,
      logoUrl: typeof s.logo_url === "string" && /^https:\/\//.test(s.logo_url) ? s.logo_url : null,
      colour: typeof s.primary_color === "string" && /^#[0-9a-fA-F]{6}$/.test(s.primary_color) ? s.primary_color : "#0a0a0a",
      institutionType: s.institution_type ?? null, universityId: s.university_id ?? null,
      higherEd: HIGHER_ED.has(s.institution_type ?? "") || !!s.university_id,
    },
    roles,
    admin: !!nav.admin,
    readAreas: nav.read_areas ?? [],
    writeAreas: nav.write_areas ?? [],
    units,
    modules,
    readOnly: !!nav.read_only,
    universityAdmin: !!nav.university_admin,
    campuses: ((nav.campuses ?? []) as any[]).map((c) => ({ id: Number(c.id), name: c.name, slug: c.slug })),
    institutions,
    trustGroups,
    it: !!nav.it,
    itOnly: !!nav.it_only,
    orgId: typeof nav.org_id === "string" ? nav.org_id : null,
    device,
  };
});

// ---- helpers for pages and menus (pure; no database calls) ----
/** Area is switched on and this person heads it or works in one of its units. */
export const seesArea = (c: OpsCtx, a: OpsArea) => c.modules[a] && (c.readAreas.includes(a) || c.units.some((u) => u.area === a));
/** May change things in the area (every unit, or at least one unit as staff/head). The database checks each unit. */
export const writesArea = (c: OpsCtx, a: OpsArea) =>
  !c.readOnly && c.modules[a] && (c.writeAreas.includes(a) || c.units.some((u) => u.area === a && u.myRole !== "viewer"));
/** Heads the whole area (may change every unit of it). */
export const headsArea = (c: OpsCtx, a: OpsArea) => c.writeAreas.includes(a);
export const unitsOf = (c: OpsCtx, kind: UnitKind, activeOnly = true) => c.units.filter((u) => u.kind === kind && (!activeOnly || u.active));
export const unitsIn = (c: OpsCtx, a: OpsArea, activeOnly = true) => c.units.filter((u) => u.area === a && (!activeOnly || u.active));
export const has = (c: OpsCtx, role: string) => c.roles.includes(role);

/** For an area's pages: sends people who do not work in it home. */
export async function requireArea(a: OpsArea): Promise<OpsCtx> {
  const c = await getOpsCtx();
  if (!seesArea(c, a)) redirect("/home");
  return c;
}
/** Units, unit staff and head roles: admins, area heads, and management (read only). */
export async function requireAdminOrHead(): Promise<OpsCtx> {
  const c = await getOpsCtx();
  if (!c.admin && !c.writeAreas.length && !c.roles.includes("management")) redirect("/home");
  return c;
}
