import type { NavEntry } from "@/lib/nav";

// The institution's IT coordinator (0973): settings and fixes, never data. Someone with Finance roles as well sees these under
// "IT" beside their normal menu; the coordinator alone sees only these (every other line needs a Finance role).
// Issues and Tickets to Eternity also open for the account owner login (core.it_access).
export const navIt: NavEntry[] = [
  { href: "/it", icon: "overview", label: "IT home", group: "IT", exact: true, show: (c) => c.it },
  { href: "/settings/roles", icon: "team", label: "Roles", group: "IT", show: (c) => c.it && !c.isOwner && !c.isHead },
  { href: "/it/sign-in-help", icon: "access", label: "Sign-in help", group: "IT", show: (c) => c.it },
  { href: "/settings/developer", icon: "settings", label: "API keys and webhooks", group: "IT", show: (c) => c.it && !c.isOwner && !c.isHead },
  { href: "/it/gateways", icon: "fees", label: "Payment gateway setup", group: "IT", show: (c) => c.it },
  { href: "/settings/campuses", icon: "campuses", label: "Campus links", group: "IT", show: (c) => c.it && !c.isOwner && !c.isHead },
  { href: "/it/issues", icon: "alert", label: "Issues", group: "IT", show: (c) => c.it || c.isOwner },
  { href: "/it/tickets", icon: "classes", label: "Tickets to Eternity", group: "IT", show: (c) => c.it || c.isOwner },
];
