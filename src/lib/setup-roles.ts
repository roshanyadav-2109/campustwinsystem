import "server-only";
import { createClient } from "@/lib/supabase/server";

// Who does the institution's setup and allotments (0272). The ERP coordinator gives and ends every
// position except Head and Founder/Management, sets up titles, allots teachers and ticks the school's
// transport in-charge and nurse, and flips "Registrar handles accreditation". With no ERP coordinator,
// the office / head do as before. The database decides; this only shapes the screens.
export type SetupRoles = {
  erp_here: boolean; erp_names: string | null; is_erp: boolean; allotments: boolean; positions: boolean; head_titles: boolean;
  others: boolean; erp_title: boolean; titles: boolean; registrar_switch: boolean; registrar_does: boolean;
};
const NONE: SetupRoles = { erp_here: false, erp_names: null, is_erp: false, allotments: false, positions: false, head_titles: false, others: false,
  erp_title: false, titles: false, registrar_switch: false, registrar_does: false };

export async function getSetupRoles(): Promise<SetupRoles> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_setup_roles" as never);
  return { ...NONE, ...((data as Partial<SetupRoles> | null) ?? {}) };
}

/** "Your ERP coordinator, <name>, handles this" — for people who used to do it. */
export function erpHandles(r: SetupRoles, what: string): string {
  return `Your ERP coordinator${r.erp_names ? `, ${r.erp_names},` : ""} handles ${what}. See Who to contact.`;
}
