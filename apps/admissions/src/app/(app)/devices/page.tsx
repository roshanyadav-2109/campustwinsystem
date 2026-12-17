import { getCtx } from "@/lib/context";
import { PageHeader, Section, Empty, inputBase, inputCls, labelCls, btnGhost } from "@/components/ui";
import { loose } from "@/lib/loose";
import { setLine } from "../settings/connectors/actions";
import { ActionForm, Submit } from "@/components/action-form";
import { devicesOf, thisDeviceHash, whenIn, placeOf } from "@/lib/device-server";
import { renameDevice, signOutDevice, signOutOthers } from "./actions";

export const metadata = { title: "My devices" };
export const dynamic = "force-dynamic";

export default async function Devices() {
  const ctx = await getCtx();
  const [list, { data: lines }] = await Promise.all([
    devicesOf(ctx.userId, await thisDeviceHash()),
    ctx.isCounsellor ? loose(ctx.db).rpc("agent_lines", { p_org: ctx.org.id }) : Promise.resolve({ data: [] }),
  ]);
  const myLine = ((lines ?? []) as { user_id: string; phone: string; agent_ref: string | null }[]).find((l) => l.user_id === ctx.userId);
  const others = list.filter((d) => !d.this && d.signed_in > 0).length;
  return (
    <div className="max-w-[860px] space-y-4">
      <PageHeader title="My devices" sub="The computers this login has been used from. If you do not recognise one, sign it out.">
        {others > 0 && <ActionForm action={signOutOthers}><Submit className={btnGhost} pending="Signing out">Sign out all other computers</Submit></ActionForm>}
      </PageHeader>
      <Section flush>
        {list.length ? (
          <ul className="divide-y divide-cx-line">
            {list.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium text-cx-text">{d.name ?? "Not named"}{d.this && <span className="ml-2 text-[12.5px] font-normal text-cx-muted">This computer</span>}</p>
                  <p className="text-[13px] text-cx-muted">{[d.browser, d.os].filter(Boolean).join(" on ")}{d.ip ? ` · IP ${d.ip}` : ""}{placeOf(d) ? ` · ${placeOf(d)}` : ""}</p>
                  <p className="text-[12.5px] text-cx-faint">First seen {whenIn(d.first_seen)} · last seen {whenIn(d.last_seen)}{d.signed_in > 0 ? " · signed in" : ""}</p>
                </div>
                <ActionForm action={renameDevice} className="flex items-center gap-2">
                  <input type="hidden" name="device" value={d.id} />
                  <label htmlFor={`n-${d.id}`} className="text-[12.5px] text-cx-muted">Name</label>
                  <input id={`n-${d.id}`} name="name" required defaultValue={d.name ?? ""} maxLength={60} className={`${inputBase} w-44`} />
                  <Submit className={btnGhost} pending="Saving">Rename</Submit>
                </ActionForm>
                {!d.this && d.signed_in > 0 && (
                  <ActionForm action={signOutDevice}><input type="hidden" name="device" value={d.id} /><Submit className={btnGhost} pending="Signing out">Sign out</Submit></ActionForm>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty>No computers recorded yet.</Empty>}
      </Section>
      {ctx.isCounsellor && (
        <Section title="Calling line" desc="The phone the calling provider rings first when you press Call on an enquiry. The agent id is needed for Ozonetel and MyOperator.">
          <ActionForm action={setLine} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div><label htmlFor="line-phone" className={labelCls}>Your phone or softphone number</label><input id="line-phone" name="phone" defaultValue={myLine?.phone ?? ""} inputMode="tel" className={inputCls} /></div>
            <div><label htmlFor="line-ref" className={labelCls}>Agent id (optional)</label><input id="line-ref" name="agent_ref" defaultValue={myLine?.agent_ref ?? ""} className={inputCls} /></div>
            <Submit className={btnGhost} pending="Saving">Save</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
