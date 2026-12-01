import type { NavEntry } from "@/lib/nav/types";
import { seesDesk } from "@/lib/frontdesk/scope";
import type { OpsCtx } from "@/lib/context";

// Menu lines for the front desk (owned by package D). Front desks are units of kind "gate" (a reception is a gate unit).
const passes = (c: OpsCtx) => seesDesk(c) && !c.school.higherEd;

export const nav: NavEntry[] = [
  { href: "/front-desk", icon: "guardians", label: "Visitors", group: "Front desk and gate", order: 1, exact: true, show: seesDesk },
  { href: "/front-desk/passes", icon: "access", label: "Early pick-up passes", group: "Front desk and gate", order: 2, show: passes },
  { href: "/front-desk/log", icon: "announcements", label: "Calls, couriers, keys", group: "Front desk and gate", order: 3, show: seesDesk },
];
