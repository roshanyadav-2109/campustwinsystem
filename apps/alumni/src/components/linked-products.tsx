import { Section, Status, Empty, btnGhost } from "@/components/ui";
import { ActionForm, Submit, type ActionResult } from "@/components/action-form";

// "Linked products" settings panel (shared: the same file is copied into every product). The database decides who may
// see and change it (public.link_panel / link_set / link_attach, 0563): institution admin, ERP coordinator or head only.
type Link = { key: string; name: string; description: string; other: string; other_name: string; other_subscribed: boolean; enabled: boolean; on: boolean; updated_at: string | null; updated_by: string | null };
type Offer = { id: string; name: string; products: string[] };
export type LinkPanel = {
  can_manage: boolean;
  org?: { id: string; name: string };
  account?: { id: string; name: string; orgs: number };
  products?: string[];
  links?: Link[];
  offers?: Offer[];
};
type Act = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

export const PRODUCT_NAME: Record<string, string> = {
  campustwin: "CampusTwin", hr: "Eternity HR", finance: "Eternity Finance", desk: "Eternity Desk",
  alumni: "Eternity Alumni", placement: "Eternity Placement", ops: "Eternity Operations",
};
const when = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");

export function LinkedProducts({ panel, setLink, attach }: { panel: LinkPanel; setLink: Act; attach: Act }) {
  if (!panel.can_manage) {
    return <Section title="Linked products"><p className="text-[13.5px] text-cx-muted">Only the institution admin, ERP coordinator or head can see and change product links.</p></Section>;
  }
  const links = panel.links ?? [];
  const offers = panel.offers ?? [];
  return (
    <div className="grid max-w-[820px] items-start gap-4">
      <Section title="Your institution" desc="Every Eternity product your institution uses belongs to one account. Each product works on its own. A link runs only when both products are here and you switch it on.">
        <p className="text-[13.5px] text-cx-text">{panel.account?.name}</p>
        <p className="mt-1 text-[13px] text-cx-muted">Products: {(panel.products ?? []).map((p) => PRODUCT_NAME[p] ?? p).join(", ") || "none"}</p>
      </Section>

      <Section flush title="Links" keep desc="Switching a link off stops new data flowing at once. Nothing already copied is removed, and each product keeps working.">
        {links.length === 0 ? (
          <Empty>No product links are available yet. They appear here as they are released.</Empty>
        ) : (
          <ul className="divide-y divide-cx-line">
            {links.map((l) => (
              <li key={l.key} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0 max-w-[520px]">
                  <p className="text-[13.5px] font-medium text-cx-text">{l.name}</p>
                  {l.description && <p className="mt-0.5 text-[13px] text-cx-muted">{l.description}</p>}
                  <p className="mt-1 text-[12px] text-cx-muted">With {l.other_name}{l.updated_by ? ` · changed by ${l.updated_by} on ${when(l.updated_at)}` : ""}</p>
                </div>
                <div className="flex items-center gap-3">
                  <Status tone={l.on ? "ok" : l.enabled ? "warn" : "off"}>{l.on ? "On" : l.enabled ? "Waiting" : "Off"}</Status>
                  {l.enabled || l.other_subscribed ? (
                    <ActionForm action={setLink}>
                      <input type="hidden" name="key" value={l.key} />
                      <input type="hidden" name="on" value={l.enabled ? "0" : "1"} />
                      <Submit className={btnGhost} pending="Saving">{l.enabled ? "Switch off" : "Switch on"}</Submit>
                    </ActionForm>
                  ) : (
                    <span className="text-[12.5px] text-cx-muted">Needs {l.other_name}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {offers.length > 0 && (
        <Section flush title="Join your other account" desc="You also run another Eternity account. Joining puts this organisation in that account, so its products can be linked. Each product keeps its own data and settings.">
          <ul className="divide-y divide-cx-line">
            {offers.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-medium text-cx-text">{o.name}</span>
                  <span className="block text-[12.5px] text-cx-muted">{o.products.map((p) => PRODUCT_NAME[p] ?? p).join(", ") || "No products yet"}</span>
                </span>
                <ActionForm action={attach}>
                  <input type="hidden" name="account" value={o.id} />
                  <Submit className={btnGhost} pending="Joining">Join this account</Submit>
                </ActionForm>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
