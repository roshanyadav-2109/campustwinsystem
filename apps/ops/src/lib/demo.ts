// Demo logins for Operations: made-up people on the sample institutions, made by scripts/demo-ops.mjs (removed by
// scripts/demo-ops-remove.mjs). The browser only names a role key; the server maps it to the email, checks the login
// belongs to the demo institution, and signs in with the DEMO_PASSWORD secret (the same secret CampusTwin's demo buttons
// use, since these are CampusTwin logins). Demo logins cannot change who has access (0314 guard, like 0255).

export type DemoRole = { key: string; email: string; label: string; note: string; group: string };

const W = (local: string) => `${local}@westbridge.kv.demo`;

/** Westbridge University, North Campus (westbridge-north): several hostels, two libraries, gates, stores. */
export const DEMO_SLUG = "westbridge-north";
/** Demo School (snm): the school's own transport logins, mapped into Operations. */
export const SCHOOL_DEMO_SLUG = "snm";

export const DEMO_ROLES: DemoRole[] = [
  { key: "ops-head", email: W("ops-head"), label: "Operations Head", note: "Every area and unit, units and head roles", group: "Heads" },
  { key: "chiefwarden", email: W("chiefwarden"), label: "Chief Warden", note: "All hostels", group: "Hostels and mess" },
  { key: "warden-a", email: W("warden-a"), label: "Warden, Boys Hostel A", note: "Only Hostel A (and its block)", group: "Hostels and mess" },
  { key: "warden-b", email: W("warden-b"), label: "Warden, Boys Hostel B", note: "Only Hostel B", group: "Hostels and mess" },
  { key: "messmanager", email: W("messmanager"), label: "Mess Manager", note: "Central Mess", group: "Hostels and mess" },
  { key: "librarian-main", email: W("librarian-main"), label: "Head Librarian", note: "Every library branch", group: "Library" },
  { key: "librarian-branch", email: W("librarian-branch"), label: "Branch librarian", note: "Only the Engineering Branch Library", group: "Library" },
  { key: "transport-head", email: W("transport-head"), label: "Transport head", note: "All routes, buses and crew", group: "Transport" },
  { key: "conductor", email: W("conductor"), label: "Bus conductor", note: "WB-BUS-01, Route N1", group: "Transport" },
  { key: "frontdesk", email: W("frontdesk"), label: "Front Desk Officer", note: "Reception: visitors and gate passes", group: "Front desk and gate" },
  { key: "gatekeeper", email: W("gatekeeper"), label: "Gatekeeper", note: "Main Gate only", group: "Front desk and gate" },
  { key: "stores", email: W("stores"), label: "Stores Officer", note: "Central Store (in charge)", group: "Stores and facilities" },
  { key: "facilities", email: W("facilities"), label: "Facilities Manager", note: "Facilities, maintenance and assets", group: "Stores and facilities" },
  { key: "technician", email: W("technician"), label: "Maintenance technician", note: "Academic Block zone only", group: "Stores and facilities" },
  { key: "school-transport", email: "transport@kv.demo", label: "School transport in-charge", note: "Demo School: buses and routes", group: "Demo School" },
  { key: "school-conductor", email: "conductor@kv.demo", label: "School bus conductor", note: "Demo School: BUS-03, Route R3", group: "Demo School" },
];

export const demoRole = (key: string): DemoRole | null => DEMO_ROLES.find((r) => r.key === key) ?? null;
export const demoSlugFor = (r: DemoRole) => (r.group === "Demo School" ? SCHOOL_DEMO_SLUG : DEMO_SLUG);

// The section shows only where the secret is set, so a local or fresh deployment never shows dead buttons.
export const demoOn = (): boolean => !!process.env.DEMO_PASSWORD;
