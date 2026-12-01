import type { NavEntry } from "@/lib/nav/types";
import { seesArea, type OpsCtx } from "@/lib/context";

// Menu lines for inventory / stores (owned by package D).
const sees = (c: OpsCtx) => seesArea(c, "inventory");

export const nav: NavEntry[] = [
  { href: "/inventory", icon: "briefcase", label: "Stores", group: "Stores", order: 1, exact: true, show: sees },
  { href: "/inventory/items", icon: "classes", label: "Items and stock", group: "Stores", order: 2, show: sees },
  { href: "/inventory/moves", icon: "pulse", label: "Stock in and out", group: "Stores", order: 3, show: sees },
  { href: "/inventory/requests", icon: "fees", label: "Purchase requests", group: "Stores", order: 4, show: sees },
  { href: "/inventory/count", icon: "overview", label: "Stock check", group: "Stores", order: 5, show: sees },
  { href: "/inventory/consumption", icon: "exams", label: "Consumption", group: "Stores", order: 6, show: sees },
];
