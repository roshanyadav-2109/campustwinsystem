// Eternity Operations menu check: every address the menu or a tab had before the simple menu still has its page, and everyone
// who had it in a menu or a tab can still reach it from the menu. Run: node --experimental-strip-types scripts/test-ops-menu.mjs
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

const SRC = "apps/ops/src";
const read = (p) => readFileSync(join(SRC, p), "utf8").replace(/\r\n/g, "\n");
const bare = (s) => s.replace(/^import [^;]*;\n/gm, "").replace(/^export \* from [^\n]*\n/gm, "");
const context = read("lib/context.ts");
const helpers = ["seesArea", "writesArea", "headsArea", "unitsOf", "has"].map((n) => {
  const m = context.match(new RegExp(`export const ${n} = [\\s\\S]*?;\\n`));
  if (!m) throw new Error(`lib/context.ts has no ${n}`);
  return m[0];
}).join("");
const types = "type OpsCtx = any; type OpsArea = string; type UnitKind = string; type IconName = string;\n";
const dir = mkdtempSync(join(process.env.OPS_MENU_TMP || tmpdir(), "ops-menu-"));
writeFileSync(join(dir, "nav.ts"), types + helpers + bare(read("lib/device-signin.ts")) + bare(read("lib/frontdesk/scope.ts")) + bare(read("lib/closed.ts")) + bare(read("lib/nav.ts")));
const { menuFor, pagesOf, seesArea, writesArea, unitsOf, has, seesDesk, seesGate, tabletPathOk } = await import(pathToFileURL(join(dir, "nav.ts")).href);
rmSync(dir, { recursive: true, force: true });

// What the menu and the tabs showed before, by address.
const sees = (a) => (c) => seesArea(c, a);
const all = (when, base, list) => list.map((p) => [base + p, when]);
const zoneDesk = (c) => seesArea(c, "facilities") && !c.readOnly && unitsOf(c, "facility_zone").some((z) => z.myRole !== "viewer");
const crew = (c) => c.modules.transport && has(c, "crew");
const admin = (c) => c.admin;
const OLD = [
  ["/home", (c) => !c.itOnly],
  ["/university", (c) => !!c.school.universityId && (c.universityAdmin || c.readAreas.length > 0)],
  ["/group", (c) => c.trustGroups.length > 0],
  ["/units", (c) => c.admin || c.writeAreas.length > 0 || has(c, "management") || (!c.readOnly && c.units.some((u) => u.myRole === "head"))],
  ["/people", (c) => c.admin || has(c, "management")],
  ["/requests", (c) => c.admin || c.writeAreas.length > 0], ["/tablets", (c) => c.admin || c.writeAreas.length > 0],
  ["/audit", (c) => (c.admin && !c.itOnly) || c.readAreas.length > 0],
  ...all(admin, "", ["/settings", "/settings/developer", "/settings/linked", "/settings/campuses", "/settings/group", "/settings/admins", "/machines"]),
  ...all((c) => c.it, "", ["/it", "/it/sign-in-help", "/it/issues", "/it/tickets", "/settings/campuses"]),
  ...all(sees("hostel"), "/hostel", ["", "/rooms", "/passes", "/roll", "/desk", "/complaints", "/booking"]),
  ["/clearance", (c) => ["hostel", "mess", "transport"].some((a) => seesArea(c, a))],
  ...all(sees("mess"), "/mess", ["", "/menu", "/meals", "/feedback", "/counts", "/members", "/coupons", "/closures", "/sick", "/stock", "/bills", "/caterer"]),
  ...all(sees("transport"), "/transport", ["", "/live", "/routes", "/buses", "/riders", "/roster", "/records", "/passes"]),
  ["/transport/devices", (c) => !c.readOnly && c.modules.transport && (c.writeAreas.includes("transport") || unitsOf(c, "route_group").some((u) => u.myRole === "head"))],
  ["/transport/conductor", (c) => crew(c) || writesArea(c, "transport")],
  ["/transport/check-pass", (c) => crew(c) && !seesArea(c, "transport")],
  ...all(sees("library"), "/library", ["", "/desk", "/loans", "/catalogue", "/holds", "/door", "/rfid", "/stock-check", "/reports", "/cards", "/eresources", "/usage", "/public"]),
  ...all(sees("inventory"), "/inventory", ["", "/items", "/moves", "/requests", "/count", "/consumption", "/orders", "/vendors", "/issues", "/reorder", "/reports", "/purchase-rules"]),
  ...all(seesDesk, "/front-desk", ["", "/log", "/day"]), ["/front-desk/passes", (c) => seesDesk(c) && !c.school.higherEd],
  ...all(seesGate, "/gate", ["", "/log"]),
  ...all(sees("facilities"), "", ["/facilities", "/facilities/bookings", "/maintenance", "/maintenance/work", "/maintenance/preventive", "/maintenance/sla"]),
  ["/facilities/approvals", zoneDesk],
  ["/assets", (c) => seesArea(c, "assets") || seesArea(c, "facilities")],
];
// always reached from the account menu (top right), so not needed in the menu itself
const ACCOUNT = ["/devices"];

const AREAS = ["hostel", "mess", "transport", "library", "front_desk", "gate", "inventory", "facilities", "assets"];
const KINDS = [["hostel", "hostel"], ["hostel_block", "hostel"], ["mess", "mess"], ["route_group", "transport"], ["library", "library"], ["gate", "gate"], ["store", "inventory"], ["facility_zone", "facilities"]];
const on = Object.fromEntries(AREAS.map((a) => [a, true]));
const person = (over) => ({ roles: [], admin: false, readAreas: [], writeAreas: [], units: [], modules: on, readOnly: false, universityAdmin: false, trustGroups: [], it: false, itOnly: false, device: null, school: { universityId: null, higherEd: false }, ...over });
const unit = ([kind, area], myRole) => ({ id: 1, kind, area, name: "Unit", active: true, myRole });
const people = [
  ["office", person({ roles: ["office"], admin: true, readAreas: AREAS, writeAreas: AREAS })],
  ["office of a university campus", person({ roles: ["office"], admin: true, readAreas: AREAS, writeAreas: AREAS, universityAdmin: true, trustGroups: [{ id: 1 }], school: { universityId: 1, higherEd: true } })],
  ["management", person({ roles: ["management"], readAreas: AREAS, readOnly: true })],
  ["IT coordinator", person({ roles: ["erp"], admin: true, it: true, itOnly: true })],
  ["office and IT", person({ roles: ["office", "erp"], admin: true, it: true, readAreas: AREAS, writeAreas: AREAS })],
  ["bus crew", person({ roles: ["crew"] })],
  ["bus crew with a route group", person({ roles: ["crew"], units: [unit(["route_group", "transport"], "staff")] })],
  ...AREAS.map((a) => [`head of ${a}`, person({ roles: [`${a}_head`], readAreas: [a], writeAreas: [a] })]),
  ...KINDS.flatMap((k) => ["head", "staff", "viewer"].map((r) => [`${r} of a ${k[0]}`, person({ roles: ["unit_staff"], readOnly: r === "viewer", units: [unit(k, r)] })])),
  ...KINDS.flatMap((k, i) => KINDS.slice(i + 1).map((l) => [`${k[0]} and ${l[0]}`, person({ roles: ["unit_staff"], units: [unit(k, "staff"), unit(l, "head")] })])),
  ...[["hostel_desk", 0], ["mess", 2], ["transport", 3], ["gate", 5]].map(([kind, i]) => [`tablet, ${kind}`, person({ roles: ["unit_staff"], units: [unit(KINDS[i], "staff")], device: { kind } })]),
  ...AREAS.map((a) => [`office, ${a} switched off`, person({ roles: ["office"], admin: true, readAreas: AREAS, writeAreas: AREAS, modules: { ...on, [a]: false } })]),
];

const problems = [];
const page = (href) => existsSync(join(SRC, "app/(app)", href.slice(1), "page.tsx"));
for (const href of [...new Set([...OLD.map(([h]) => h), ...ACCOUNT])]) if (!page(href)) problems.push(`${href} has no page`);
const known = new Set([...OLD.map(([h]) => h), ...ACCOUNT]);
for (const [name, c] of people) {
  const now = pagesOf(menuFor(c)).map((p) => p.href);
  if (new Set(now).size !== now.length) problems.push(`${name}: a page is in the menu twice`);
  for (const h of now) if (!known.has(h)) problems.push(`${name}: ${h} is not on the list of addresses`);
  const before = OLD.filter(([h, show]) => show(c) && (!c.device || tabletPathOk(c.device.kind, h))).map(([h]) => h);
  for (const h of new Set(before)) if (!now.includes(h)) problems.push(`${name}: ${h} was in the menu and is not any more`);
  for (const h of now) if (!before.includes(h) && !ACCOUNT.includes(h)) problems.push(`${name}: ${h} was not shown before`);
  if (process.env.SHOW) console.log(`${name}: ${menuFor(c).areas.length} lines${menuFor(c).groups.map((g) => `, ${g.label} (${g.areas.length})`).join("")}: ${menuFor(c).areas.map((a) => a.label).join(", ")}`);
}
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
console.log(`Operations menu: ${known.size} addresses, ${people.length} kinds of people, all as before.`);
