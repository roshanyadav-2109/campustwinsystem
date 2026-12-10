import type { OpsCtx } from "@/lib/context";
import type { IconName } from "@/components/icons";

// One sidebar line. `show` decides, for the signed-in person, whether it appears (use seesArea / writesArea / headsArea
// from @/lib/context). `group` is the heading it sits under; `order` sorts inside the group (lower first).
export type NavEntry = { href: string; icon: IconName; label: string; group: NavGroup; order?: number; exact?: boolean; show: (c: OpsCtx) => boolean };
export type NavGroup = "Overview" | "Hostels and mess" | "Transport" | "Library" | "Front desk and gate" | "Stores" | "Facilities" | "Administration" | "IT";
export const NAV_GROUPS: NavGroup[] = ["Overview", "Hostels and mess", "Transport", "Library", "Front desk and gate", "Stores", "Facilities", "Administration", "IT"];
