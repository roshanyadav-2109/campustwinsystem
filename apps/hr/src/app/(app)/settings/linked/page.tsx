/* eslint-disable @typescript-eslint/no-explicit-any */
import { requireAdmin } from "@/lib/context";
import { LinkedProducts, type LinkPanel } from "@/components/linked-products";
import { PeopleLinks, loadCalendars } from "@/components/people-links";
import { setLink, attachAccount } from "./actions";

export const metadata = { title: "Eternity products" };

// Links between this product and the institution's other Eternity products (public.link_panel, 0563).
export default async function LinkedProductsPage() {
  const { db, org } = await requireAdmin();
  const { data } = await (db as any).schema("public").rpc("link_panel", { p_product: "hr", p_org: org.id });
  const panel = (data ?? { can_manage: false }) as LinkPanel;
  const people = ((panel.links ?? []) as any[]).filter((l) => ["campustwin_hr_staff", "campustwin_hr_holidays", "desk_hr_holidays"].includes(l.key));
  const calendars = panel.can_manage && people.some((l) => l.enabled && l.key !== "campustwin_hr_staff") ? await loadCalendars(db, org.id) : [];
  return (
    <div className="grid gap-4">
      <LinkedProducts panel={panel} setLink={setLink} attach={attachAccount} />
      {panel.can_manage && <PeopleLinks links={people} calendars={calendars} />}
    </div>
  );
}
