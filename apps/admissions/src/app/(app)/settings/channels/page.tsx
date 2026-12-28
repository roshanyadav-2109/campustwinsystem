import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { EVENTS } from "@/lib/channels";
import { Section, Status, Empty, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import Link from "next/link";
import { ActionForm, Submit } from "@/components/action-form";
import { saveAutoMessages, setLink } from "./actions";

export const metadata = { title: "Messages and links" };
export const dynamic = "force-dynamic";

type ProductLink = { key: string; name: string; description: string | null; other: string; other_name: string | null; is_on: boolean; has_other: boolean };

export default async function Channels() {
  const ctx = await requireHead();
  const db = loose(ctx.db);
  const [{ data: s }, { data: l }] = await Promise.all([
    db.from("settings").select("auto_messages").eq("org_id", ctx.org.id).maybeSingle(),
    db.rpc("my_links", { p_org: ctx.org.id }),
  ]);
  const auto = ((s as { auto_messages?: Record<string, boolean> } | null)?.auto_messages ?? {}) as Record<string, boolean>;
  const links = (l ?? []) as ProductLink[];
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Section title="Messages sent by themselves" right={<Link href="/messages" className={linkCls}>Templates</Link>}>
        <ActionForm action={saveAutoMessages} className="space-y-4">
          <div className="divide-y divide-cx-line">
            {EVENTS.map(([k, label]) => (
              <label key={k} className="flex items-center justify-between gap-4 py-2.5 text-[13.5px] text-cx-text first:pt-0"><span>{label}</span><input type="checkbox" name={k} defaultChecked={!!auto[k]} className="h-4 w-4 shrink-0 accent-[#2b4fd8]" /></label>
            ))}
          </div>
          <p className="text-[12.5px] text-cx-muted">Each needs a template marked to send by itself.</p>
          <Submit className={btnPrimary} pending="Saving">Save</Submit>
        </ActionForm>
      </Section>
      <Section title="Linked products" flush>
        {links.length ? (
          <ul className="divide-y divide-cx-line">
            {links.map((k) => (
              <li key={k.key} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-cx-text">{k.name}</p>
                  <p className="text-[12.5px] text-cx-muted">With {k.other_name ?? k.other}</p>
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
        ) : <Empty>No product links yet</Empty>}
      </Section>
    </div>
  );
}
