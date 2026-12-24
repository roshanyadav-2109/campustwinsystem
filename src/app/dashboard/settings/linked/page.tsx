import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { SettingsHead } from "@/components/settings/kit";
import { None } from "@/components/student/record-list";
import { LinkedPage, type HolidayChoices, type LinkPanel } from "./linked";

// Settings, Linked products (0563): which of the institution's Eternity products pass data to each other. Every product
// works alone; a link runs only when both products are here and the head or IT coordinator switches it on.
export default async function LinkedProductsPage() {
  const denied = await guardTab("/dashboard/settings/linked");
  if (denied) return denied;
  const s = (await getSession())!;
  const may = s.isHead || s.erpCoordinator;
  const supabase = await createClient();
  const panel = may ? (await supabase.rpc("link_panel" as never, { p_product: "campustwin", p_org: null } as never)).data as LinkPanel | null : null;
  const people = panel?.links ?? [];
  const wantsProgrammes = people.some((l) => l.key === "campustwin_placement_students" && l.enabled);
  const wantsHolidays = people.some((l) => l.key === "campustwin_hr_holidays" && l.enabled);
  const holidayChoices = wantsHolidays ? ((await supabase.rpc("link_holiday_choices" as never)).data ?? null) as unknown as HolidayChoices | null : null;
  const programmes = wantsProgrammes ? ((await supabase.from("programme" as never).select("id, name").order("name")).data ?? []) as unknown as { id: number; name: string }[] : [];
  if (!may || !panel?.can_manage) return <><SettingsHead title="Linked products" /><None>Only the head of the institution or the IT coordinator can see and change product links.</None></>;
  return <LinkedPage panel={panel} programmes={programmes} holidayChoices={holidayChoices} />;
}
