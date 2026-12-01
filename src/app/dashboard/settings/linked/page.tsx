import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { Linked, type LinkPanel } from "./linked";
import { PeopleLinks } from "./people-links";

// Settings, Linked products (0563): which of the institution's Eternity products pass data to each other. Every product
// works alone; a link runs only when both products are here and the head or ERP coordinator switches it on.
export default async function LinkedProductsPage() {
  const denied = await guardTab("/dashboard/settings/linked");
  if (denied) return denied;
  const s = (await getSession())!;
  const may = s.isHead || s.erpCoordinator;
  const supabase = await createClient();
  const panel = may ? (await supabase.rpc("link_panel" as never, { p_product: "campustwin", p_org: null } as never)).data as LinkPanel | null : null;
  const people = (panel?.links ?? []) as unknown as { key: string; name: string; enabled: boolean; on: boolean; settings?: Record<string, unknown> }[];
  const wantsProgrammes = people.some((l) => l.key === "campustwin_placement_students" && l.enabled);
  const programmes = wantsProgrammes ? ((await supabase.from("programme" as never).select("id, name").order("name")).data ?? []) as unknown as { id: number; name: string }[] : [];
  return (
    <div className="space-y-5">
      <PageHeader title="Linked products" description="Every Eternity product your institution uses belongs to one account. Switch a link on to let two products share data; switch it off and each keeps working on its own." />
      {may && panel?.can_manage ? <><Linked panel={panel} /><div className="mt-4"><PeopleLinks links={people} programmes={programmes} /></div></> : <p className="text-[14px] text-ink-500">Only the head of the institution or the ERP coordinator can see and change product links.</p>}
    </div>
  );
}
