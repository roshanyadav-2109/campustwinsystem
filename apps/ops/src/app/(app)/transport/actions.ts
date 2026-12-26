"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { wordsFor } from "@/lib/words";
import { revalidatePath } from "next/cache";
import { dbError, intOrNull, isDay, numOrNull, str } from "@/lib/act";
import type { ActionResult } from "@/components/action-form";
import { getTransport } from "@/lib/transport/data";

// Transport actions. Each runs in the signed-in person's own session: row security (0024/0257/0317) and the 0317
// functions decide what is allowed (route-group staff: their groups only). Checks here only give clearer messages.

const ok = (msg: string, path = "/transport"): ActionResult => {
  revalidatePath(path, "layout");
  return { ok: msg };
};
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const clean = (s: string, max: number) => s.replace(/\s+/g, " ").slice(0, max);
const code = (s: string) => s.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12);
const NO = { error: "You do not have access to change transport here." };

async function writer() {
  const t = await getTransport();
  return t.canWrite ? t : null;
}
// row security refuses an update silently (0 rows): treat that as no access
const none = (data: any[] | null | undefined) => !data || data.length === 0;

// ---------------------------------------------------------------- routes and stops
export async function saveRoute(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  const id = intOrNull(str(f, "id"));
  const c = code(str(f, "code")); const name = clean(str(f, "name"), 80);
  if (!c) return { error: "Give the route a short code, like R1." };
  if (!name) return { error: "Give the route a name, like Baner and Aundh." };
  const fee = numOrNull(str(f, "annual_fee"));
  if (fee !== null && (fee < 0 || fee > 1_000_000)) return { error: "Enter the transport fee for the year in rupees, or leave it empty." };
  const group = intOrNull(str(f, "group"));
  if (!group || !t.writeGroups.some((g) => g.id === group)) return { error: "Choose a route group you work in." };
  const row: Record<string, unknown> = { code: c, name, notes: clean(str(f, "notes"), 300) || null, ops_unit_id: group, is_active: str(f, "active") !== "off" };
  if (fee !== null) row.annual_fee = Math.round(fee * 100) / 100;
  const { data: clash } = await t.ldb.schema("ops").from("route").select("id").eq("school_id", t.school.id).eq("code", c);
  if ((clash ?? []).some((r: any) => r.id !== id)) return { error: `Route ${c} already exists.` };
  const res = id ? await t.ldb.schema("ops").from("route").update(row).eq("id", id).select("id") : await t.ldb.schema("ops").from("route").insert(row).select("id");
  if (res.error) return { error: dbError(res.error, "The route could not be saved.") };
  if (none(res.data)) return NO;
  if (!id) return { ok: "Route added.", go: `/transport/routes/${res.data[0].id}` };
  return ok("Route saved.");
}

export async function saveStop(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  const routeId = intOrNull(str(f, "route_id")); const id = intOrNull(str(f, "id"));
  if (!routeId) return { error: "Route missing." };
  const name = clean(str(f, "name"), 80);
  if (!name) return { error: "Give the stop a name." };
  let lat = numOrNull(str(f, "lat")); let lng = numOrNull(str(f, "lng"));
  // a pasted Google Maps / OpenStreetMap link or "lat, lng" in the latitude box
  const m = /(-?\d{1,2}\.\d{3,})\s*[, /]\s*(-?\d{1,3}\.\d{3,})/.exec(str(f, "lat"));
  if (m) { lat = Number(m[1]); lng = Number(m[2]); }
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
    return { error: `Set the location of ${name}: latitude and longitude, or paste "lat, lng" from a map.` };
  }
  const am = str(f, "am"); const pm = str(f, "pm");
  if (am && !TIME.test(am)) return { error: "The morning time should look like 07:15." };
  if (pm && !TIME.test(pm)) return { error: "The afternoon time should look like 14:40." };
  const fence = intOrNull(str(f, "geofence")) ?? 120;
  if (fence < 30 || fence > 1000) return { error: "The stop radius should be 30 to 1000 metres." };
  const row: Record<string, unknown> = { name, landmark: clean(str(f, "landmark"), 120) || null, lat, lng, sched_am: am || null, sched_pm: pm || null, geofence_m: fence };
  if (id) {
    const { data, error } = await t.ldb.schema("ops").from("route_stop").update(row).eq("id", id).eq("route_id", routeId).select("id");
    if (error) return { error: dbError(error, "The stop could not be saved.") };
    if (none(data)) return NO;
    return ok("Stop saved.");
  }
  const { data: last } = await t.ldb.schema("ops").from("route_stop").select("seq").eq("route_id", routeId).order("seq", { ascending: false }).limit(1);
  const seq = Number(last?.[0]?.seq ?? 0) + 1;
  if (seq > 80) return { error: "A route can have at most 80 stops." };
  const { error } = await t.ldb.schema("ops").from("route_stop").insert({ ...row, route_id: routeId, seq, school_id: t.school.id });
  if (error) return { error: dbError(error, "The stop could not be added.") };
  return ok("Stop added.");
}

export async function deleteStop(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  const id = intOrNull(str(f, "id")); if (!id) return null;
  const { data: used } = await t.ldb.schema("ops").from("student_transport").select("id").eq("is_active", true).or(`pickup_stop_id.eq.${id},drop_stop_id.eq.${id}`).limit(1);
  if ((used ?? []).length) return { error: "Riders still board or leave at this stop. Move them to another stop first." };
  const { data, error } = await t.ldb.schema("ops").from("route_stop").delete().eq("id", id).select("id");
  if (error) return { error: dbError(error, "The stop could not be removed (past trips may use it).") };
  if (none(data)) return NO;
  return ok("Stop removed.");
}

/** Move a stop one place up or down (swaps seq with its neighbour; seq is unique per route, so via a free number). */
export async function moveStop(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  const id = intOrNull(str(f, "id")); const dir = str(f, "dir") === "up" ? -1 : 1;
  const { data: me } = await t.ldb.schema("ops").from("route_stop").select("id, route_id, seq").eq("id", id).maybeSingle();
  if (!me) return NO;
  const { data: nb } = await t.ldb.schema("ops").from("route_stop").select("id, seq").eq("route_id", me.route_id)
    .filter("seq", dir < 0 ? "lt" : "gt", me.seq).order("seq", { ascending: dir > 0 }).limit(1);
  const other = nb?.[0];
  if (!other) return null;
  const r1 = await t.ldb.schema("ops").from("route_stop").update({ seq: 999 }).eq("id", me.id).select("id");
  if (r1.error || none(r1.data)) return r1.error ? { error: dbError(r1.error, "The stops could not be reordered.") } : NO;
  const r2 = await t.ldb.schema("ops").from("route_stop").update({ seq: me.seq }).eq("id", other.id).select("id");
  const r3 = await t.ldb.schema("ops").from("route_stop").update({ seq: other.seq }).eq("id", me.id).select("id");
  if (r2.error || r3.error) return { error: "The stops could not be reordered. Try again." };
  return ok("Order changed.");
}

// ---------------------------------------------------------------- buses and runs (crew)
export async function saveBus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  const id = intOrNull(str(f, "id"));
  const c = code(str(f, "code"));
  if (!c) return { error: "Give the bus a short number, like B1." };
  const cap = intOrNull(str(f, "capacity"));
  if (cap !== null && (cap < 1 || cap > 120)) return { error: "Seats should be between 1 and 120." };
  const group = intOrNull(str(f, "group"));
  if (!group || !t.writeGroups.some((g) => g.id === group)) return { error: "Choose a route group you work in." };
  const row = { code: c, registration_no: clean(str(f, "registration_no"), 20).toUpperCase() || null, capacity: cap, ops_unit_id: group, is_active: str(f, "active") !== "off" };
  const { data: clash } = await t.ldb.schema("ops").from("bus").select("id").eq("school_id", t.school.id).eq("code", c);
  if ((clash ?? []).some((b: any) => b.id !== id)) return { error: `Bus ${c} already exists.` };
  const res = id ? await t.ldb.schema("ops").from("bus").update(row).eq("id", id).select("id") : await t.ldb.schema("ops").from("bus").insert(row).select("id");
  if (res.error) return { error: dbError(res.error, "The bus could not be saved.") };
  if (none(res.data)) return NO;
  return ok(id ? "Bus saved." : "Bus added.");
}

export async function saveRun(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  if (!t.yearId) return { error: wordsFor(t.school)("No school year is open yet.") };
  const id = intOrNull(str(f, "id"));
  const bus = intOrNull(str(f, "bus_id")); const route = intOrNull(str(f, "route_id"));
  if (!bus || !route) return { error: "Choose the bus and the route." };
  const driver = intOrNull(str(f, "driver")); const conductor = intOrNull(str(f, "conductor"));
  if (driver && driver === conductor) return { error: "The driver and the conductor should be different people." };
  const active = str(f, "active") !== "off";
  if (active) {
    const { data: busy } = await t.ldb.schema("ops").from("bus_assignment").select("id").eq("bus_id", bus).eq("academic_year_id", t.yearId).eq("is_active", true);
    if ((busy ?? []).some((b: any) => b.id !== id)) return { error: "That bus already runs another route this year. Switch that run off first." };
  }
  const row = { bus_id: bus, route_id: route, driver_staff_id: driver, conductor_staff_id: conductor, is_active: active };
  const res = id
    ? await t.ldb.schema("ops").from("bus_assignment").update(row).eq("id", id).select("id")
    : await t.ldb.schema("ops").from("bus_assignment").insert({ ...row, academic_year_id: t.yearId }).select("id");
  if (res.error) return { error: res.error.code === "23505" ? "That bus is already set for this route this year." : dbError(res.error, "The run could not be saved.") };
  if (none(res.data)) return NO;
  return ok("Run saved.");
}

// ---------------------------------------------------------------- riders
export async function allotRider(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  if (!t.yearId) return { error: wordsFor(t.school)("No school year is open yet.") };
  const student = intOrNull(str(f, "student_id")); const route = intOrNull(str(f, "route_id"));
  const pick = intOrNull(str(f, "pickup")); const drop = intOrNull(str(f, "drop")) ?? pick;
  if (!student || !route || !pick || !drop) return { error: "Choose the route and the stops." };
  const { data: stops } = await t.ldb.schema("ops").from("route_stop").select("id").eq("route_id", route).in("id", [pick, drop]);
  if ((stops ?? []).length !== new Set([pick, drop]).size) return { error: "Those stops are not on this route." };
  const { data, error } = await t.ldb.schema("ops").from("student_transport")
    .upsert({ student_id: student, academic_year_id: t.yearId, route_id: route, pickup_stop_id: pick, drop_stop_id: drop, is_active: true },
            { onConflict: "student_id,academic_year_id" }).select("id");
  if (error) return { error: dbError(error, "The rider could not be saved. If the pupil rides a route of another group, that group must change it.") };
  if (none(data)) return NO;
  return ok("Rider saved.");
}

export async function removeRider(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  const id = intOrNull(str(f, "id")); if (!id) return null;
  const { data, error } = await t.ldb.schema("ops").from("student_transport").update({ is_active: false }).eq("id", id).select("id");
  if (error) return { error: dbError(error) };
  if (none(data)) return NO;
  return ok("Taken off the bus.");
}

// ---------------------------------------------------------------- roster
export async function saveDuty(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  const run = intOrNull(str(f, "run")); const day = str(f, "day"); const shift = str(f, "shift");
  if (!run || !isDay(day) || !["morning", "afternoon"].includes(shift)) return { error: "Choose the run, day and shift." };
  const mode = str(f, "mode");
  // "Same for the rest of the week": the later days of the shown week on which this run has this shift (sent by the page)
  const more = f.get("rest") ? [...new Set(f.getAll("later").map(String).filter((d) => isDay(d) && d > day))].slice(0, 6) : [];
  const days = [day, ...more];
  const also = more.length ? ` (${days.length} days)` : "";
  if (mode === "regular") {
    const { error } = await t.ldb.schema("ops").from("transport_duty").delete().eq("bus_assignment_id", run).in("on_date", days).eq("shift", shift);
    if (error) return { error: dbError(error) };
    return ok(`Back to the regular crew${also}.`);
  }
  const driver = intOrNull(str(f, "driver")); const conductor = intOrNull(str(f, "conductor"));
  if (mode !== "cancel" && driver && driver === conductor) return { error: "The driver and the conductor should be different people." };
  const rows = days.map((d) => ({
    bus_assignment_id: run, on_date: d, shift, status: mode === "cancel" ? "cancelled" : "planned",
    driver_staff_id: mode === "cancel" ? null : driver, conductor_staff_id: mode === "cancel" ? null : conductor,
    note: clean(str(f, "note"), 300) || null,
  }));
  const { data, error } = await t.ldb.schema("ops").from("transport_duty").upsert(rows, { onConflict: "bus_assignment_id,on_date,shift" }).select("id");
  if (error) return { error: dbError(error, "The roster could not be saved.") };
  if (none(data)) return NO;
  return ok((mode === "cancel" ? "Run marked as not running" : "Crew for the run saved") + `${also}.`);
}

// ---------------------------------------------------------------- records: documents, service, fuel
export async function saveDocument(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  const id = intOrNull(str(f, "id"));
  const bus = intOrNull(str(f, "bus_id")); const staff = intOrNull(str(f, "staff_id"));
  if (!bus === !staff) return { error: "Choose a bus or a crew member." };
  const kind = str(f, "kind");
  const issued = str(f, "issued_on"); const expires = str(f, "expires_on");
  if ((issued && !isDay(issued)) || (expires && !isDay(expires))) return { error: "Dates should be full dates." };
  if (issued && expires && expires < issued) return { error: "The expiry is before the issue date." };
  const row = { bus_id: bus, staff_id: staff, kind, doc_no: clean(str(f, "doc_no"), 60) || null, issued_on: issued || null, expires_on: expires || null, notes: clean(str(f, "notes"), 300) || null };
  const res = id ? await t.ldb.schema("ops").from("bus_document").update(row).eq("id", id).select("id") : await t.ldb.schema("ops").from("bus_document").insert(row).select("id");
  if (res.error) return { error: dbError(res.error, "The document could not be saved.") };
  if (none(res.data)) return NO;
  return ok("Document saved.");
}

export async function deleteRecord(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  const table = str(f, "table"); const id = intOrNull(str(f, "id"));
  if (!id || !["bus_document", "bus_service", "bus_fuel_log"].includes(table)) return null;
  const { data, error } = await t.ldb.schema("ops").from(table).delete().eq("id", id).select("id");
  if (error) return { error: dbError(error) };
  if (none(data)) return NO;
  return ok("Removed.");
}

export async function saveService(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  const bus = intOrNull(str(f, "bus_id")); const done = str(f, "done_on"); const next = str(f, "next_due_on");
  if (!bus || !isDay(done)) return { error: "Choose the bus and the date." };
  if (next && !isDay(next)) return { error: "The next due date should be a full date." };
  const cost = numOrNull(str(f, "cost"));
  const row = {
    bus_id: bus, kind: str(f, "kind") || "service", done_on: done, odometer_km: intOrNull(str(f, "odometer_km")), cost: cost !== null && cost >= 0 ? cost : null,
    vendor: clean(str(f, "vendor"), 120) || null, notes: clean(str(f, "notes"), 500) || null, next_due_on: next || null, next_due_km: intOrNull(str(f, "next_due_km")),
  };
  const { data, error } = await t.ldb.schema("ops").from("bus_service").insert(row).select("id");
  if (error) return { error: dbError(error, "The service record could not be saved.") };
  if (none(data)) return NO;
  return ok("Service record saved.");
}

/** Fuel fill: desk staff of the bus's group, or its crew (regular or rostered today). */
export async function saveFuel(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await getTransport();
  if (!t.canWrite && !t.crew) return NO;
  const bus = intOrNull(str(f, "bus_id")); const day = str(f, "filled_on");
  const litres = numOrNull(str(f, "litres"));
  if (!bus || !isDay(day)) return { error: "Choose the bus and the date." };
  if (!litres || litres <= 0 || litres > 1000) return { error: "Enter the litres filled." };
  const amount = numOrNull(str(f, "amount"));
  const row = {
    bus_id: bus, filled_on: day, litres, amount: amount !== null && amount >= 0 ? amount : null, odometer_km: intOrNull(str(f, "odometer_km")),
    full_tank: str(f, "full_tank") !== "off", station: clean(str(f, "station"), 120) || null, notes: clean(str(f, "notes"), 300) || null, created_by: t.userId,
  };
  const { data, error } = await t.ldb.schema("ops").from("bus_fuel_log").insert(row).select("id");
  if (error) return { error: dbError(error, "The fuel fill could not be saved.") };
  if (none(data)) return NO;
  return ok("Fuel fill saved.");
}

// ---------------------------------------------------------------- GPS trackers
export type TrackerResult = { error?: string; ok?: string; token?: string } | null;
export async function addTracker(_: TrackerResult, f: FormData): Promise<TrackerResult> {
  const t = await getTransport();
  const bus = intOrNull(str(f, "bus_id"));
  if (!bus) return { error: "Choose the bus." };
  const { data, error } = await t.ldb.rpc("ops_bus_device_add", { p_bus: bus, p_name: clean(str(f, "name"), 80), p_auto_trip: str(f, "auto_trip") === "on" });
  if (error) return { error: dbError(error, "The tracker could not be added.") };
  revalidatePath("/transport/devices");
  return { ok: "Tracker added.", token: data?.token };
}
export async function rotateTracker(_: TrackerResult, f: FormData): Promise<TrackerResult> {
  const t = await getTransport();
  const { data, error } = await t.ldb.rpc("ops_bus_device_rotate", { p_id: intOrNull(str(f, "id")) });
  if (error) return { error: dbError(error) };
  revalidatePath("/transport/devices");
  return { ok: "New secret made. The old one stops working now.", token: data as string };
}
export async function setTracker(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await getTransport();
  const { error } = await t.ldb.rpc("ops_bus_device_set", {
    p_id: intOrNull(str(f, "id")), p_name: clean(str(f, "name"), 80), p_active: str(f, "active") === "on",
    p_auto_trip: str(f, "auto_trip") === "on", p_bus: intOrNull(str(f, "bus_id")),
  });
  if (error) return { error: dbError(error) };
  return ok("Tracker saved.", "/transport/devices");
}
export async function removeTracker(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await getTransport();
  const { error } = await t.ldb.rpc("ops_bus_device_remove", { p_id: intOrNull(str(f, "id")) });
  if (error) return { error: dbError(error) };
  return ok("Tracker removed.", "/transport/devices");
}

// ---------------------------------------------------------------- passes
export async function issuePasses(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await getTransport();
  const valid = str(f, "valid_to");
  if (valid && !isDay(valid)) return { error: "The valid-until date should be a full date." };
  const { data, error } = await t.ldb.rpc("ops_bus_pass_issue", {
    p_route: intOrNull(str(f, "route_id")), p_student_transport: intOrNull(str(f, "rider")), p_valid_to: valid || null,
  });
  if (error) return { error: dbError(error) };
  return ok(Number(data) ? `${data} pass${Number(data) === 1 ? "" : "es"} issued.` : "Every rider already has a pass.", "/transport/passes");
}
export async function revokePass(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await getTransport();
  const { error } = await t.ldb.rpc("ops_bus_pass_revoke", { p_pass: intOrNull(str(f, "id")) });
  if (error) return { error: dbError(error) };
  return ok("Pass withdrawn.", "/transport/passes");
}
export type VerifyResult = { error?: string; result?: Record<string, any> } | null;
export async function verifyPass(_: VerifyResult, f: FormData): Promise<VerifyResult> {
  const t = await getTransport();
  const c = str(f, "code").replace(/[^0-9A-Za-z]/g, "");
  if (c.length < 6) return { error: "Type or scan the code on the pass." };
  const { data, error } = await t.ldb.rpc("ops_verify_bus_pass", { p_code: c, p_bus: intOrNull(str(f, "bus_id")) });
  if (error) return { error: dbError(error) };
  return { result: data };
}

// ---------------------------------------------------------------- crew console
export async function startTrip(run: number, shift: "morning" | "afternoon"): Promise<{ id?: number; error?: string }> {
  const t = await getTransport();
  const { data, error } = await t.ldb.rpc("ops_start_trip", { p_assignment: run, p_shift: shift });
  if (error) return { error: dbError(error, "The trip could not be started.") };
  revalidatePath("/transport", "layout");
  return { id: Number(data) };
}
export async function endTrip(trip: number): Promise<{ error?: string }> {
  const t = await getTransport();
  const { error } = await t.ldb.rpc("ops_end_trip", { p_trip: trip });
  if (error) return { error: dbError(error) };
  revalidatePath("/transport", "layout");
  return {};
}
type Ping = { lat: number; lng: number; speed_kmh: number | null; heading: number | null; accuracy_m: number | null; battery_pct: number | null; device_at: string };
/** Positions from the crew phone, in batches. closed = the trip is no longer running (stop sending). */
export async function sendPings(trip: number, batch: Ping[]): Promise<{ ok?: boolean; closed?: boolean; error?: string }> {
  if (!Number.isInteger(trip) || !Array.isArray(batch) || batch.length === 0 || batch.length > 200) return { error: "bad batch" };
  const rows = batch.filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180)
    .map((p) => ({
      trip_id: trip, lat: p.lat, lng: p.lng, speed_kmh: Number.isFinite(p.speed_kmh) ? p.speed_kmh : null, heading: Number.isFinite(p.heading) ? p.heading : null,
      accuracy_m: Number.isFinite(p.accuracy_m) ? p.accuracy_m : null, battery_pct: Number.isInteger(p.battery_pct) ? p.battery_pct : null,
      device_at: typeof p.device_at === "string" && !Number.isNaN(Date.parse(p.device_at)) ? p.device_at : null,
    }));
  if (!rows.length) return { ok: true };
  const t = await getTransport();
  const { error } = await t.ldb.schema("ops").from("trip_ping").insert(rows);
  if (error) return error.code === "42501" ? { closed: true } : { error: "not sent" };
  return { ok: true };
}
export async function markArrived(trip: number, stop: number): Promise<{ error?: string; arrived?: number[] }> {
  const t = await getTransport();
  const { error } = await t.ldb.schema("ops").from("trip_stop_event").insert({ trip_id: trip, route_stop_id: stop, event: "arrived", is_manual: true });
  if (error && error.code !== "23505") return { error: error.code === "42501" ? "This trip is closed." : "Not saved. Try again." };
  return pullArrived(trip);
}
export async function pullArrived(trip: number): Promise<{ arrived?: number[]; running?: boolean }> {
  const t = await getTransport();
  const [{ data }, { data: tr }] = await Promise.all([
    t.ldb.schema("ops").from("trip_stop_event").select("route_stop_id").eq("trip_id", trip).eq("event", "arrived"),
    t.ldb.schema("ops").from("trip").select("status").eq("id", trip).maybeSingle(),
  ]);
  return { arrived: (data ?? []).map((e: any) => Number(e.route_stop_id)), running: tr?.status === "running" };
}

// a student's (or school parent's) request for the bus (1127); accepting makes the rider row, once
export async function answerBusRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const t = await writer(); if (!t) return NO;
  const id = intOrNull(str(f, "id")); const step = str(f, "step");
  if (!id || (step !== "accept" && step !== "decline")) return null;
  const { error } = await t.ldb.rpc("ops_transport_request_step", { p_id: id, p_step: step, p_note: str(f, "note") || null });
  if (error) return { error: dbError(error) };
  return ok(step === "accept" ? "Added to the bus." : "Declined.");
}
