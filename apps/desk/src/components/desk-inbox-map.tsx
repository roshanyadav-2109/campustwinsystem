import { Section, Status, btnGhost } from "@/components/ui";
import { ActionForm, Submit, type ActionResult } from "@/components/action-form";

// LINK-D (0590): which Desk teams' requests appear in another product's "Requests" inbox, where that product's staff
// answer them without a Desk seat. Confidential, statutory and grievance cases never go, whatever is ticked here.
export type InboxMap = {
  can: boolean;
  teams?: { id: number; name: string }[];
  products?: { product: string; name: string; key: string; on: boolean; has_product: boolean; teams: number[] }[];
};
type Act = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

export function DeskInboxMap({ map, save }: { map: InboxMap; save: Act }) {
  if (!map.can) return null;
  const products = (map.products ?? []).filter((p) => p.has_product);
  if (products.length === 0) return null;
  return (
    <div className="grid max-w-[820px] gap-4">
      <Section flush title="Requests inboxes in other products"
        desc="Tick the teams whose requests the staff of each product may read and answer there. Replies go back to the request here. Confidential, statutory and grievance cases always stay in Desk.">
        <ul className="divide-y divide-cx-line">
          {products.map((p) => (
            <li key={p.product} className="px-5 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13.5px] font-medium text-cx-text">{p.name}</p>
                <Status tone={p.on ? "ok" : "off"}>{p.on ? "Link on" : "Link off"}</Status>
              </div>
              <ActionForm action={save} className="mt-2 grid gap-2">
                <input type="hidden" name="product" value={p.product} />
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {(map.teams ?? []).map((t) => (
                    <label key={t.id} className="flex items-center gap-1.5 text-[13px] text-cx-text-2">
                      <input type="checkbox" name="team" value={t.id} defaultChecked={p.teams.includes(t.id)} />{t.name}
                    </label>
                  ))}
                </div>
                <div><Submit className={btnGhost} pending="Saving">Save queues for {p.name}</Submit></div>
              </ActionForm>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
