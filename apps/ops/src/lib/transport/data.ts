/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getOpsCtx, has, headsArea, seesArea, unitsOf, writesArea, type OpsCtx } from "@/lib/context";
import { loose, type Loose } from "@/lib/loose";

// Transport (package C). Every read here runs in the signed-in person's own session: row security (0317) decides
// which routes, buses, riders, trips and records come back (route-group staff: their groups; heads: everything).
// The flags below only decide what the pages offer.

export type TransportCtx = OpsCtx & {
  ldb: Loose;
  /** Sees transport pages (head or route-group staff/viewer). */
  desk: boolean;
  /** May change things in at least one route group (or every group as head). */
  canWrite: boolean;
  /** Heads transport: every group, trackers, passes for all. */
  head: boolean;
  /** Driver or conductor (CampusTwin staff role "transport"). */
  crew: boolean;
  /** Route groups visible to this person, and those they may write in. */
  groups: { id: number; name: string; myRole: string }[];
  writeGroups: { id: number; name: string }[];
  /** Route groups this person runs as unit head (may add trackers there). */
  headGroups: number[];
  yearId: number | null;
};

export const getTransport = cache(async (): Promise<TransportCtx> => {
  const c = await getOpsCtx();
  const ldb = loose(c.db);
  const groups = unitsOf(c, "route_group").map((u) => ({ id: u.id, name: u.name, myRole: u.myRole }));
  const head = headsArea(c, "transport");
  const canWrite = writesArea(c, "transport");
  const { data: yr } = await ldb.from("academic_year").select("id").eq("is_current", true).eq("school_id", c.school.id).maybeSingle();
  return {
    ...c, ldb, desk: seesArea(c, "transport"), canWrite, head, crew: has(c, "crew"), groups,
    writeGroups: c.readOnly ? [] : groups.filter((g) => head || g.myRole !== "viewer"),
    headGroups: c.readOnly ? [] : groups.filter((g) => head || g.myRole === "head").map((g) => g.id),
    yearId: yr?.id ?? null,
  };
});

/** Desk pages (routes, buses, riders, roster, records, passes, live): heads and route-group staff. Crew go to the console. */
export async function requireDesk(): Promise<TransportCtx> {
  const t = await getTransport();
  if (!t.modules.transport) redirect("/home");
  if (!t.desk) redirect(t.crew ? "/transport/conductor" : "/home");
  return t;
}

export const SHIFT_LABEL: Record<string, string> = { morning: "Morning", afternoon: "Afternoon" };
export const DOC_KIND: Record<string, string> = {
  registration: "Registration (RC)", insurance: "Insurance", fitness: "Fitness certificate", permit: "Permit", pollution: "Pollution (PUC)",
  road_tax: "Road tax", driving_licence: "Driving licence", badge: "Driver / conductor badge", police_verification: "Police verification", other: "Other",
};
export const BUS_DOC_KINDS = ["registration", "insurance", "fitness", "permit", "pollution", "road_tax", "other"];
export const CREW_DOC_KINDS = ["driving_licence", "badge", "police_verification", "other"];
export const SERVICE_KIND: Record<string, string> = { service: "Service", repair: "Repair", tyres: "Tyres", battery: "Battery", inspection: "Inspection", other: "Other" };
export const PASS_RESULT: Record<string, string> = {
  ok: "Valid pass", wrong_route: "Not this bus's route", revoked: "Pass withdrawn", expired: "Pass expired", inactive: "No longer a rider", unknown: "No such pass",
};

export const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : "");
export const money = (n: number | string | null | undefined) =>
  n === null || n === undefined || n === "" ? "" : "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
/** "4 min" / "1 h 5 min" from seconds. */
export function mins(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return "";
  const m = Math.max(0, Math.round(sec / 60));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
/** Seconds since an ISO time, against the server clock. */
export const ageSec = (iso: string | null | undefined) => (iso ? Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)) : null);
export const osm = (lat: number, lng: number) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;

export type RouteRow = { id: number; code: string; name: string; notes: string | null; is_active: boolean; annual_fee: number | null; ops_unit_id: number | null };
export type BusRow = { id: number; code: string; registration_no: string | null; capacity: number | null; is_active: boolean; ops_unit_id: number | null };
export type StopRow = { id: number; route_id: number; seq: number; name: string; landmark: string | null; lat: number; lng: number; sched_am: string | null; sched_pm: string | null; geofence_m: number; cum_distance_m: number };
export type RunRow = { id: number; bus_id: number; route_id: number; driver_staff_id: number | null; conductor_staff_id: number | null; is_active: boolean };

/** Routes and buses this person may see (route and bus rows are readable campus-wide, so filter to my groups here). */
export async function fleet(t: TransportCtx) {
  const ids = t.groups.map((g) => g.id);
  const [{ data: routes }, { data: buses }, { data: runs }] = await Promise.all([
    t.ldb.schema("ops").from("route").select("id, code, name, notes, is_active, annual_fee, ops_unit_id").eq("school_id", t.school.id).order("code"),
    t.ldb.schema("ops").from("bus").select("id, code, registration_no, capacity, is_active, ops_unit_id").eq("school_id", t.school.id).order("code"),
    t.yearId
      ? t.ldb.schema("ops").from("bus_assignment").select("id, bus_id, route_id, driver_staff_id, conductor_staff_id, is_active").eq("academic_year_id", t.yearId).order("id")
      : Promise.resolve({ data: [] }),
  ]);
  const mineRoute = (r: RouteRow) => t.head || t.readAreas.includes("transport") || (r.ops_unit_id !== null && ids.includes(r.ops_unit_id));
  const rs = ((routes ?? []) as RouteRow[]).filter(mineRoute);
  const routeIds = new Set(rs.map((r) => r.id));
  const rn = ((runs ?? []) as RunRow[]).filter((a) => routeIds.has(a.route_id));
  const runBuses = new Set(rn.filter((a) => a.is_active).map((a) => a.bus_id));
  const bs = ((buses ?? []) as BusRow[]).filter(
    (b) => t.head || t.readAreas.includes("transport") || (b.ops_unit_id !== null && ids.includes(b.ops_unit_id)) || runBuses.has(b.id));
  return { routes: rs, buses: bs, runs: rn };
}

/** Staff to choose crew from (any current staff of the campus; drivers and conductors first). */
export async function staffOptions(t: TransportCtx): Promise<{ id: number; name: string; role: string }[]> {
  if (!t.canWrite) return [];
  const { data } = await t.ldb.rpc("ops_transport_staff_options");
  return ((data ?? []) as any[]).map((s) => ({ id: Number(s.staff_id), name: s.full_name, role: s.role }));
}

export const groupName = (t: TransportCtx, id: number | null) => t.groups.find((g) => g.id === id)?.name ?? "";
