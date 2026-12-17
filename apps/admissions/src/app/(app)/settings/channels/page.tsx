import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { EVENTS } from "@/lib/channels";
import { Section, Status, Empty, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveAutoMessages, setLink } from "./actions";

export const metadata = { title: "Messages and links" };
export const dynamic = "force-dynamic";

type Link = { key: string; name: string; description: string | null; other: string; other_name: string | null; is_on: boolean; has_other: boolean };

export default async function Channels() {
  const ctx = await requireHead();
  const db = loose(ctx.db);
  const [{ data: s }, { data: l }] = await Promise.all([
    db.from("settings").select("auto_messages").eq("org_id", ctx.org.id).maybeSingle(),
    db.rpc("my_links", { p_org: ctx.org.id }),
  ]);
  const auto = ((s as { auto_messages?: Record<string, boolean> } | null)?.auto_messages ?? {}) as Record<string, boolean>;
  const links = (l ?? []) as Link[];
  return (
    <div className="max-w-[820px] space-y-4">
      <Section title="Messages applicants get by themselves" desc="Each one is sent only if you have a template for it, marked &quot;send by itself when&quot; (Messages, Templates). Messages are kept until your institution connects its email, SMS or WhatsApp provider.">
        <ActionForm action={saveAutoMessages} className="space-y-3">
          <div className="space-y-2">
            {EVENTS.map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name={k} defaultChecked={!!auto[k]} className="h-4 w-4 accent-cx-text" /> {label}</label>
            ))}
          </div>
          <Submit className={btnGhost} pending="Saving">Save</Submit>
        </ActionForm>
      </Section>
      <Section title="Linked products" desc="Each product works on its own. A link runs only when both products are here and you switch it on." flush>
        {links.length ? (
          <ul className="divide-y divide-cx-line">
            {links.map((k) => (
              <li key={k.key} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0 max-w-[520px]">
                  <p className="text-[13.5px] font-medium text-cx-text">{k.name}</p>
                  {k.description && <p className="mt-0.5 text-[13px] text-cx-muted">{k.description}</p>}
                  <p className="mt-1 text-[12px] text-cx-muted">With {k.other_name ?? k.other}</p>
                </div>
                <div className="flex items-center gap-3">
                  <Status tone={k.is_on && k.has_other ? "ok" : "off"}>{k.is_on && k.has_other ? "On" : "Off"}</Status>
                  {k.has_other ? (
                    <ActionForm action={setLink}>
                      <input type="hidden" name="key" value={k.key} />
                      <input type="hidden" name="on" value={k.is_on ? "0" : "1"} />
                      <Submit className={btnGhost} pending="Saving">{k.is_on ? "Switch off" : "Switch on"}</Submit>
                    </ActionForm>
                  ) : <span className="text-[12.5px] text-cx-muted">Needs {k.other_name ?? k.other}</span>}
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty>No product links are available yet.</Empty>}
      </Section>
    </div>
  );
}
