// Facilities (Eternity Operations package E, 0320): CampusTwin's own side of it. Staff book rooms and halls and
// report problems; students report problems in their hostel room. Shown where the institution has modules.facilities on.
// The facilities team's screens (approvals, work orders, assets) live in Eternity Operations, not here.
import { ManageIcon } from "@/components/icons";
import type { RouteDef } from "@/core/routes";

export const FACILITIES_ROUTES: RouteDef[] = [
  { href: "/dashboard/facilities", icon: ManageIcon, labelKey: "nav.facilities", roles: ["subject_teacher", "class_teacher", "principal", "office", "support", "transport", "student"], module: "facilities", group: "campus" },
];
