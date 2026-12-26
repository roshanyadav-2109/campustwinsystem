import type { NavEntry } from "@/lib/nav";

// Files (e-office) and Tasks. Everyone on the team reads them; the database decides who may change what.
const staff = (c: Parameters<NavEntry["show"]>[0]) => c.setUp && (c.isAdmin || c.hasAny(["owner", "desk_admin", "team_lead", "agent", "viewer"]));

export const navG: NavEntry[] = [
  { href: "/files", icon: "institution", label: "Files", group: "Files and tasks", show: staff },
  // committee members get actions from meetings (1091), so they need their tasks too
  { href: "/tasks", icon: "attendance", label: "Tasks", group: "Files and tasks", show: (c) => staff(c) || (c.setUp && c.hasAny(["committee_member", "ombudsperson"])) },
];
