import { isClosed } from "@/lib/closed";
import type { Ctx } from "@/lib/context";
import type { IconName } from "@/components/icons";

// The side menu: one line per kind of work, most used first, never a line the person cannot use. Everything that is set up
// once lives on the Settings page (SETTINGS below), so the menu stays short.
// `also`: other pages of the same area, so the line stays selected there.
export type NavEntry = { href: string; icon: IconName; label: string; exact?: boolean; also?: string[]; show: (c: Ctx) => boolean };

const has = (c: Ctx, roles: string[]) => c.setUp && c.hasAny(roles);
// the office staff of the desk; a person who only sits on a committee is not one of them
const STAFF = ["owner", "desk_admin", "team_lead", "agent", "viewer"];
const staff = (c: Ctx) => c.setUp && (c.isAdmin || c.hasAny(STAFF));
const everyRole = [...STAFF, "committee_member", "ombudsperson"];
const admin = (c: Ctx) => c.setUp && (c.isOwner || c.isDeskAdmin || c.isAdmin);
const anyAdmin = (c: Ctx) => c.isOwner || c.isDeskAdmin || c.isAdmin;
const itSetUp = (c: Ctx) => c.it && c.setUp;

const LINES: NavEntry[] = [
  { href: "/home", icon: "home", label: "Home", exact: true, show: (c) => !c.itOnly },
  { href: "/it", icon: "home", label: "Home", exact: true, show: (c) => c.itOnly },
  { href: "/tickets", icon: "announcements", label: "Requests", also: ["/queues", "/canned", "/mail"], show: staff },
  // Certificates asked for in CampusTwin, issued here; the register (0946)
  { href: "/certificates", icon: "classes", label: "Certificates", show: (c) => has(c, STAFF) },
  { href: "/cases", icon: "access", label: "Cases", show: (c) => has(c, everyRole) },
  // committee meetings (1090): each person sees only the meetings of their committees
  { href: "/meetings", icon: "team", label: "Meetings", also: ["/committees"], show: (c) => has(c, everyRole) },
  { href: "/files", icon: "briefcase", label: "Files", show: staff },
  // committee members get actions from meetings (1091), so they need their tasks too
  { href: "/tasks", icon: "attendance", label: "Tasks", show: (c) => staff(c) || has(c, ["committee_member", "ombudsperson"]) },
  { href: "/articles", icon: "library", label: "Help articles", show: staff },
  { href: "/reports", icon: "overview", label: "Reports", also: ["/group"], show: (c) => staff(c) || c.groups.length > 0 },
  // The IT coordinator with no Desk role (0976): settings and fixes, never data
  { href: "/it/sign-in-help", icon: "access", label: "Sign-in help", show: (c) => c.itOnly },
  { href: "/it/issues", icon: "alert", label: "Problems", show: (c) => c.itOnly },
  { href: "/it/tickets", icon: "announcements", label: "Ask Eternity", show: (c) => c.itOnly },
  { href: "/settings", icon: "settings", label: "Settings", also: ["/audit", "/import", "/console"], show: (c) => anyAdmin(c) || c.it },
  // Eternity's own team, when they hold no Desk role here and so have no Settings line
  { href: "/console", icon: "briefcase", label: "Eternity console", show: (c) => c.billing.platformOwner && !anyAdmin(c) && !c.it },
];

// The Settings page: every set-up page once, under plain headings. The label is also the title of the page it opens
// (components/settings-title.tsx), so the two can never differ. `show` says who sees the line; each page still guards itself.
export type SettingsItem = { href: string; label: string; what: string; show: (c: Ctx) => boolean };
const SETTING_LINES: { title: string; items: SettingsItem[] }[] = [
  { title: "Requests", items: [
    { href: "/settings/types", label: "Request types", what: "What people can ask for", show: (c) => admin(c) || itSetUp(c) },
    { href: "/settings/forms", label: "Forms", what: "Extra questions for a request type", show: (c) => admin(c) || itSetUp(c) },
    { href: "/settings/teams", label: "Teams", what: "Offices and who works in them", show: (c) => admin(c) || itSetUp(c) },
    { href: "/settings/rules", label: "Who gets what", what: "Send new requests to the right team or person", show: admin },
    { href: "/settings/sla", label: "Reply time limits", what: "Deadlines, reminders, working hours, holidays", show: (c) => admin(c) || itSetUp(c) },
    { href: "/settings/help-page", label: "Help page", what: "The public page where people ask", show: admin },
    { href: "/settings/email", label: "Email", what: "Addresses, sorting, sending, wording", show: (c) => admin(c) || itSetUp(c) },
  ] },
  { title: "Cases and committees", items: [
    { href: "/settings/statutory", label: "Case steps", what: "Steps and legal deadlines for each kind of case", show: admin },
    { href: "/settings/committees", label: "Committees", what: "Members, terms and what the public sees", show: admin },
    { href: "/settings/grievances", label: "Grievances", what: "Where complaints from CampusTwin go", show: admin },
  ] },
  { title: "People", items: [
    { href: "/settings/roles", label: "People and roles", what: "Who can do what in Desk", show: (c) => anyAdmin(c) || c.it },
    { href: "/settings/admins", label: "Main admin", what: "Who runs the institution's account", show: anyAdmin },
    { href: "/files/settings", label: "File posts", what: "Office posts that receive files", show: (c) => c.setUp && (c.isAdmin || c.isDeskAdmin) },
  ] },
  { title: "Institution", items: [
    { href: "/settings/branding", label: "Name and colour", what: "How the help page and emails look", show: anyAdmin },
    { href: "/settings/billing", label: "Plan and bills", what: "Your plan, invoices and payments", show: anyAdmin },
    { href: "/settings/campuses", label: "Campus links", what: "Which help desk serves each campus", show: (c) => anyAdmin(c) || c.it },
    { href: "/settings/group", label: "Group of campuses", what: "One head office for several campuses", show: anyAdmin },
  ] },
  { title: "Other software", items: [
    { href: "/settings/linked", label: "Linked products", what: "What Desk shares with other Eternity products", show: anyAdmin },
    { href: "/settings/developer", label: "Connect other software", what: "Keys and automatic messages for your own software", show: (c) => admin(c) || itSetUp(c) },
    { href: "/import", label: "Import old requests", what: "From a spreadsheet", show: admin },
  ] },
  { title: "Records", items: [
    { href: "/audit", label: "Change history", what: "Who changed what, and when", show: (c) => c.isAdmin || c.isOwner },
    { href: "/settings/access-log", label: "Who opened what", what: "Confidential requests, downloads and exports", show: anyAdmin },
  ] },
  // Problems and questions to Eternity also open for the owner; sign-in help is the IT coordinator's
  { title: "IT help", items: [
    { href: "/it", label: "IT summary", what: "Problems and open questions at a glance", show: (c) => (c.it || c.isOwner) && !c.itOnly },
    { href: "/it/sign-in-help", label: "Sign-in help", what: "Help a person who cannot sign in", show: (c) => c.it && !c.itOnly },
    { href: "/it/issues", label: "Problems", what: "What is not working now", show: (c) => (c.it || c.isOwner) && !c.itOnly },
    { href: "/it/tickets", label: "Ask Eternity", what: "Questions to Eternity's support team", show: (c) => (c.it || c.isOwner) && !c.itOnly },
  ] },
  { title: "Eternity", items: [
    { href: "/console", label: "Eternity console", what: "Desk customers, plans and invoices", show: (c) => c.billing.platformOwner },
  ] },
];

// A line switched off for the institution (1181) is left out.
const unlessClosed = <T extends { href: string; show: (c: Ctx) => boolean }>(e: T): T => ({ ...e, show: (c: Ctx) => !isClosed(c.closed, e.href) && e.show(c) });
export const NAV = LINES.map(unlessClosed);
export const SETTINGS = SETTING_LINES.map((g) => ({ ...g, items: g.items.map(unlessClosed) }));

/** Page titles under Settings, from the same list the Settings page shows. */
export const SETTINGS_TITLES: Record<string, string> = Object.fromEntries(SETTINGS.flatMap((g) => g.items.map((i) => [i.href, i.label])));
