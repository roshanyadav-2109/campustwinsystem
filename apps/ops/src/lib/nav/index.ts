import type { NavEntry } from "@/lib/nav/types";
import { nav as hostel } from "@/lib/nav/hostel";
import { nav as mess } from "@/lib/nav/mess";
import { nav as transport } from "@/lib/nav/transport";
import { nav as library } from "@/lib/nav/library";
import { nav as inventory } from "@/lib/nav/inventory";
import { nav as frontDesk } from "@/lib/nav/front-desk";
import { nav as gate } from "@/lib/nav/gate";
import { nav as facilities } from "@/lib/nav/facilities";
import { nav as maintenance } from "@/lib/nav/maintenance";
import { nav as assets } from "@/lib/nav/assets";
import { nav as linkd } from "@/lib/nav/linkd";

// Every area package's menu lines (package A owns this file; each package owns its own nav/<area>.ts).
export const AREA_NAV: NavEntry[] = [...hostel, ...mess, ...transport, ...library, ...inventory, ...frontDesk, ...gate, ...facilities, ...maintenance, ...assets, ...linkd];
