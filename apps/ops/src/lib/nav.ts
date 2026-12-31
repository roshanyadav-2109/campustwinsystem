import { isClosed } from "@/lib/closed";
import { tabletPathOk } from "@/lib/device-signin";
import { has, seesArea, unitsOf, writesArea, type OpsCtx } from "@/lib/context";
import { seesDesk, seesGate } from "@/lib/frontdesk/scope";
import type { IconName } from "@/components/icons";

// The menu. A line in the menu is an area; the pages of an area are the tabs at the top of each of its pages. A page belongs
// to one area only, so it is found in one place. What a person sees depends on who they are:
//   one work area only (warden, mess manager, store, gate, bus crew)   the pages of that area, straight in the menu
//   several work areas (office, Operations Head, management)            one line for each area
//   IT coordinator                                                      the IT lines (alone, or under IT)
// The pages decide for themselves who may open them; this list only decides what is shown.
// `also` lists other addresses that belong to the page, `more` puts it under More.
export type NavPage = { href: string; label: string; icon: IconName; also?: string[]; more?: boolean };
export type NavArea = { icon: IconName; label: string; pages: NavPage[]; settings?: boolean };
export type NavGroupDef = { label: string; icon: IconName; areas: NavArea[] };
export type Menu = { areas: NavArea[]; groups: NavGroupDef[] };

type Rule = { href: string; label: string; icon: IconName; when?: boolean; also?: string[]; more?: boolean };

export function menuFor(c: OpsCtx): Menu {
  const placed = new Set<string>();
  // An area with the pages this person may open; a page already placed elsewhere is left out. A tablet has only its own kind's pages.
  const area = (icon: IconName, label: string, rules: Rule[], settings?: boolean): NavArea | null => {
    const pages = rules.filter((r) => r.when !== false && !isClosed(c.closed, r.href) && !placed.has(r.href) && (!c.device || tabletPathOk(c.device.kind, r.href)))
      .map(({ href, label: l, icon: i, also, more }) => ({ href, label: l, icon: i, also, more }));
    pages.forEach((p) => placed.add(p.href));
    return pages.length ? { icon, label, pages, settings } : null;
  };
  const one = (icon: IconName, href: string, label: string, when = true): NavArea | null => area(icon, label, [{ href, label, icon, when }]);
  const keep = (list: (NavArea | null)[]) => list.filter((a): a is NavArea => !!a);

  const sees = { hostel: seesArea(c, "hostel"), mess: seesArea(c, "mess"), transport: seesArea(c, "transport"), library: seesArea(c, "library"), stores: seesArea(c, "inventory"), rooms: seesArea(c, "facilities"), assets: seesArea(c, "assets") };
  const management = c.roles.includes("management");

  const home = keep([
    area("home", c.itOnly ? "Requests" : "Home", [
      { href: "/home", label: "Today", icon: "home", when: !c.itOnly },
      { href: "/requests", label: "Requests", icon: "announcements", when: c.admin || c.writeAreas.length > 0 },
      { href: "/university", label: "All campuses", icon: "campuses", when: !!c.school.universityId && (c.universityAdmin || c.readAreas.length > 0) },
      { href: "/group", label: "Group", icon: "institution", when: c.trustGroups.length > 0 },
    ]),
  ]);

  // the desk work of each area; clearance (hostel, mess, transport) sits with the first of the three this person has
  const clearance: Rule = { href: "/clearance", label: "Clearance", icon: "access", more: true, when: sees.hostel || sees.mess || sees.transport };
  const crew = c.modules.transport && has(c, "crew");
  const desk = seesDesk(c), gate = seesGate(c);
  const zoneDesk = !c.readOnly && unitsOf(c, "facility_zone").some((z) => z.myRole !== "viewer");

  const work = keep([
    area("institution", "Hostels", !sees.hostel ? [] : [
      { href: "/hostel", label: "Overview", icon: "institution" },
      { href: "/hostel/passes", label: "Passes", icon: "access" },
      { href: "/hostel/roll", label: "Roll call", icon: "attendance" },
      { href: "/hostel/rooms", label: "Rooms and beds", icon: "overview" },
      { href: "/hostel/desk", label: "Hostel desk", icon: "search" },
      { href: "/hostel/complaints", label: "Complaints", icon: "alert" },
      { href: "/hostel/booking", label: "Booking", icon: "classes", more: true },
      clearance,
    ]),
    area("attendance", "Mess", !sees.mess ? [] : [
      { href: "/mess", label: "Overview", icon: "overview" },
      { href: "/mess/meals", label: "Meals", icon: "attendance" },
      { href: "/mess/counts", label: "Counts", icon: "pulse" },
      { href: "/mess/menu", label: "Menu", icon: "classes" },
      { href: "/mess/members", label: "Members", icon: "team" },
      { href: "/mess/bills", label: "Bills", icon: "fees" },
      { href: "/mess/coupons", label: "Coupons", icon: "access", more: true },
      { href: "/mess/sick", label: "Sick meals", icon: "alert", more: true },
      { href: "/mess/stock", label: "Stock", icon: "briefcase", more: true },
      { href: "/mess/closures", label: "Closures", icon: "attendance", more: true },
      { href: "/mess/feedback", label: "Feedback", icon: "announcements", more: true },
      { href: "/mess/caterer", label: "Caterer", icon: "staff", more: true },
      clearance,
    ]),
    area("transport", "Transport", [
      ...(!sees.transport ? [] : [
        { href: "/transport", label: "Overview", icon: "overview" },
        { href: "/transport/live", label: "Live buses", icon: "pulse" },
        { href: "/transport/routes", label: "Routes and stops", icon: "transport" },
        { href: "/transport/buses", label: "Buses and crew", icon: "briefcase" },
        { href: "/transport/riders", label: "Riders", icon: "students" },
        { href: "/transport/roster", label: "Duty roster", icon: "attendance" },
        { href: "/transport/records", label: "Papers, service, fuel", icon: "exams", more: true },
        { href: "/transport/passes", label: "Bus passes", icon: "access", more: true },
        { href: "/transport/devices", label: "GPS trackers", icon: "settings", more: true,
          when: !c.readOnly && (c.writeAreas.includes("transport") || unitsOf(c, "route_group").some((u) => u.myRole === "head")) },
      ] satisfies Rule[]),
      { href: "/transport/conductor", label: "Crew console", icon: "transport", more: sees.transport, when: crew || writesArea(c, "transport") },
      { href: "/transport/check-pass", label: "Check a pass", icon: "access", when: crew && !sees.transport },
      { ...clearance, when: sees.transport },
    ]),
    area("library", "Library", !sees.library ? [] : [
      { href: "/library", label: "Overview", icon: "library" },
      { href: "/library/desk", label: "Issue and return", icon: "search" },
      { href: "/library/loans", label: "Loans and fines", icon: "attendance" },
      { href: "/library/catalogue", label: "Catalogue", icon: "classes" },
      { href: "/library/holds", label: "Reservations", icon: "access" },
      { href: "/library/door", label: "Entry and exit", icon: "students" },
      { href: "/library/cards", label: "Member cards", icon: "staff", more: true },
      { href: "/library/rfid", label: "Tags and barcodes", icon: "settings", more: true },
      { href: "/library/stock-check", label: "Stock check", icon: "overview", more: true },
      { href: "/library/reports", label: "Reports", icon: "exams", more: true },
      { href: "/library/eresources", label: "E-resources", icon: "external", more: true },
      { href: "/library/usage", label: "Online use", icon: "pulse", more: true },
      { href: "/library/public", label: "Public catalogue", icon: "campuses", more: true },
    ]),
    area("briefcase", "Stores", !sees.stores ? [] : [
      { href: "/inventory", label: "Overview", icon: "overview" },
      { href: "/inventory/items", label: "Items and stock", icon: "briefcase" },
      { href: "/inventory/moves", label: "Stock in and out", icon: "pulse" },
      { href: "/inventory/issues", label: "Issue to staff", icon: "staff" },
      { href: "/inventory/requests", label: "Purchase requests", icon: "fees" },
      { href: "/inventory/orders", label: "Purchase orders", icon: "exams" },
      { href: "/inventory/count", label: "Stock check", icon: "overview", more: true },
      { href: "/inventory/reorder", label: "Reorder", icon: "alert", more: true },
      { href: "/inventory/vendors", label: "Vendors", icon: "team", more: true },
      { href: "/inventory/consumption", label: "Consumption", icon: "pulse", more: true },
      { href: "/inventory/reports", label: "Reports", icon: "exams", more: true },
      { href: "/inventory/purchase-rules", label: "Approval rules", icon: "settings", more: true },
    ]),
    area("guardians", desk && gate ? "Gate and visitors" : gate ? "Gate" : "Front desk", [
      { href: "/front-desk", label: "Visitors", icon: "guardians", when: desk },
      { href: "/gate", label: "Gate scan", icon: "search", when: gate },
      { href: "/gate/log", label: "Gate log", icon: "attendance", when: gate },
      { href: "/front-desk/passes", label: "Early pick-up passes", icon: "access", when: desk && !c.school.higherEd },
      { href: "/front-desk/log", label: "Calls, couriers, keys", icon: "announcements", when: desk },
      { href: "/front-desk/day", label: "Day report", icon: "exams", when: desk },
    ]),
    area(sees.rooms ? "alert" : "info", sees.rooms ? "Rooms and repairs" : "Assets", [
      { href: "/maintenance", label: "Repairs", icon: "alert", when: sees.rooms },
      { href: "/maintenance/work", label: "Work orders", icon: "briefcase", when: sees.rooms },
      { href: "/facilities", label: "Rooms and equipment", icon: "institution", when: sees.rooms },
      { href: "/facilities/bookings", label: "Bookings", icon: "attendance", when: sees.rooms },
      { href: "/facilities/approvals", label: "Bookings to approve", icon: "access", when: sees.rooms && zoneDesk },
      { href: "/assets", label: "Assets", icon: "info", when: sees.assets || sees.rooms },
      { href: "/maintenance/preventive", label: "Regular jobs", icon: "pulse", more: true, when: sees.rooms },
      { href: "/maintenance/sla", label: "Time to fix", icon: "settings", more: true, when: sees.rooms },
    ]),
  ]);

  const units = c.admin || c.writeAreas.length > 0 || management || (!c.readOnly && c.units.some((u) => u.myRole === "head"));
  const setup = area(c.admin ? "settings" : "team", c.admin ? "Settings" : "Units and staff", [
    { href: "/settings", label: "Settings", icon: "settings", when: c.admin },
    { href: "/units", label: "Units", icon: "campuses", when: units },
    { href: "/people", label: "Heads and staff", icon: "team", when: c.admin || management },
    { href: "/tablets", label: "Tablets", icon: "attendance", when: c.admin || c.writeAreas.length > 0 },
    { href: "/audit", label: "Activity", icon: "access", when: (c.admin && !c.itOnly) || c.readAreas.length > 0 },
    // 0910: biometric, card and face machines of the campus
    { href: "/machines", label: "Attendance machines", icon: "attendance", when: c.admin },
    { href: "/settings/linked", label: "Linked products", icon: "external", when: c.admin },
    { href: "/settings/campuses", label: "Campus links", icon: "campuses", when: c.admin || c.it },
    { href: "/settings/group", label: "Group settings", icon: "institution", when: c.admin },
    { href: "/settings/admins", label: "Main admin", icon: "admins", when: c.admin },
    { href: "/settings/developer", label: "Developer", icon: "external", when: c.admin },
    { href: "/devices", label: "My devices", icon: "settings", when: c.admin },
  ], c.admin);

  // The institution's IT coordinator (0975): settings and fixes, never data.
  const it = c.it ? keep([
    one("overview", "/it", "IT home"),
    one("access", "/it/sign-in-help", "Sign-in help"),
    one("alert", "/it/issues", "Issues"),
    one("announcements", "/it/tickets", "Tickets to Eternity"),
  ]) : [];

  const groups: NavGroupDef[] = [];
  let middle = work;
  // one work area: its pages are the menu, the rarer ones under More
  if (work.length === 1) {
    const line = (p: NavPage): NavArea => ({ icon: p.icon, label: p.label === "Overview" ? work[0].label : p.label, pages: [p] });
    middle = work[0].pages.filter((p) => !p.more).map(line);
    const rare = work[0].pages.filter((p) => p.more).map(line);
    if (rare.length === 1) middle = [...middle, ...rare];
    else if (rare.length) groups.push({ label: "More", icon: "overview", areas: rare });
  }
  const alone = c.itOnly;
  if (it.length && !alone) groups.push({ label: "IT", icon: "settings", areas: it });
  return { areas: alone ? [...it, ...home, ...middle, ...keep([setup])] : [...home, ...middle, ...keep([setup])], groups };
}

/** Every page of a menu, in order. */
export const pagesOf = (m: Menu): NavPage[] => [...m.areas, ...m.groups.flatMap((g) => g.areas)].flatMap((a) => a.pages);
