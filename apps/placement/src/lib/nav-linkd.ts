import type { NavEntry } from "@/lib/nav";

// LINK-D: the placement office's Requests inbox (Eternity Desk link, 0590) and alumni referral offers (Eternity Alumni link,
// 0593). The pages explain when a link is off.
export const navLinkD: NavEntry[] = [
  { href: "/requests", icon: "announcements", label: "Requests", group: "Organisation", show: (c) => c.isStaff },
  { href: "/office/alumni-referrals", icon: "briefcase", label: "Alumni referrals", group: "Companies", show: (c) => c.isStaff },
];
