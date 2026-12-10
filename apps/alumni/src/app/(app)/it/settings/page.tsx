import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/loose";
import { meetOn } from "@/lib/meeting-config";
import { PageHeader, Section, Status, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveBrand, disconnectCalendar } from "./actions";

export const metadata = { title: "Name and calendar" };
export const dynamic = "force-dynamic";

const MEET_MSG: Record<string, string> = { connected: "Calendar connected.", failed: "The calendar could not be connected.", norefresh: "The provider did not give lasting access. Connect again and allow offline access.", denied: "You can't connect a calendar here.", off: "Video links through this calendar are not switched on for Eternity Alumni yet." };

// Settings the IT coordinator may change in Alumni (0977): the network's name and colour, and the Google or Microsoft
// calendar that makes event video links. Tax and receipt details stay with the alumni office.
export default async function ItSettings({ searchParams }: { searchParams: Promise<{ meet?: string }> }) {
  const ctx = await requireConfig();
  const { meet } = await searchParams;
  const [{ data: conn }, { data: me }] = await Promise.all([
    loose(ctx.db).from("meeting_conn").select("provider, account").eq("org_id", ctx.org.id),
    loose(ctx.db).rpc("my_context", { p_org: ctx.org.id }),
  ]);
  const brand = (me?.brand ?? {}) as { name?: string; colour?: string };
  const connected = new Map(((conn ?? []) as { provider: string; account: string | null }[]).map((c) => [c.provider, c.account]));
  return (
    <div className="max-w-[760px] space-y-4">
      <PageHeader title="Name and calendar" sub={ctx.org.name} />
      <Section title="Name and colour" desc="Shown to everyone in the alumni network.">
        <ActionForm action={saveBrand} className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <div><label htmlFor="brand_name" className={labelCls}>Name to show<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="brand_name" name="brand_name" required maxLength={120} defaultValue={brand.name ?? ctx.org.name} className={inputCls} /></div>
          <div><label htmlFor="colour" className={labelCls}>Colour<span className="text-cx-bad" aria-hidden="true"> *</span></label><input required id="colour" name="colour" type="color" defaultValue={brand.colour ?? "#1f2937"} className="h-9 w-16 cursor-pointer rounded-md border border-cx-line bg-cx-card p-1" /></div>
          <Submit className={btnPrimary} pending="Saving">Save</Submit>
        </ActionForm>
      </Section>
      <Section title="Calendar for video links" desc="Connect the institution's Google or Microsoft account to make Meet or Teams links for events.">
        {meet && MEET_MSG[meet] && <p role="status" className="mb-3 text-[13px] text-cx-text-2">{MEET_MSG[meet]}</p>}
        <div className="space-y-2 text-[14px]">
          {(["google", "microsoft"] as const).map((p) => (
            <div key={p} className="flex flex-wrap items-center justify-between gap-3">
              <span>{p === "google" ? "Google Meet" : "Microsoft Teams"}: {connected.has(p) ? <Status tone="ok">Connected{connected.get(p) ? ` (${connected.get(p)})` : ""}</Status> : <Status tone="off">{meetOn(p) ? "Not connected" : "Not switched on yet"}</Status>}</span>
              <span className="flex gap-2">
                {meetOn(p) && <a href={`/api/meetings/connect?provider=${p}&from=it`} className={btnGhost}>{connected.has(p) ? "Connect again" : "Connect"}</a>}
                {connected.has(p) && (
                  <ActionForm action={disconnectCalendar}><input type="hidden" name="provider" value={p} /><Submit className={btnGhost} pending="Disconnecting">Disconnect</Submit></ActionForm>
                )}
              </span>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
