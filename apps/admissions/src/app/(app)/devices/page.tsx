import { PhoneDevices } from "@/phone/settings/devices";
import { onPhone } from "@/phone/on-phone";
import { getCtx } from "@/lib/context";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, Facts, inputCls, labelCls, btnGhost, btnPrimary, btnDanger } from "@/components/ui";
import { Panel } from "@/components/panel";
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
  const phone = await onPhone();
  const sheet = (d: (typeof list)[number]) => (
    <>
                    <Facts rows={[["Browser", [d.browser, d.os].filter(Boolean).join(" on ")], ["Place", placeOf(d) || "Not known"], ["IP", d.ip ?? "Not known"], ["First seen", whenIn(d.first_seen)], ["Last seen", whenIn(d.last_seen)]]} />
                    <ActionForm action={renameDevice} className="mt-5 space-y-3 border-t border-cx-line pt-4">
                      <input type="hidden" name="device" value={d.id} />
                      <div><label htmlFor={`n-${d.id}`} className={labelCls}>Name</label><input id={`n-${d.id}`} name="name" required defaultValue={d.name ?? ""} maxLength={60} className={inputCls} /></div>
                      <Submit className={btnPrimary} pending="Saving">Rename</Submit>
                    </ActionForm>
                    {!d.this && d.signed_in > 0 && (
                      <ActionForm action={signOutDevice} className="mt-5 border-t border-cx-line pt-4"><input type="hidden" name="device" value={d.id} /><Submit className={btnDanger} pending="Signing out">Sign out this computer</Submit></ActionForm>
                    )}
    </>
  );
  return (
    <div>
      <PageHeader title="My devices">
        {others > 0 && <ActionForm action={signOutOthers}><Submit className={btnGhost} pending="Signing out">Sign out all others</Submit></ActionForm>}
      </PageHeader>
      {phone && list.length ? <PhoneDevices rows={list.map((d) => ({ id: d.id, name: d.name ?? "Not named", small: [d.browser, d.os].filter(Boolean).join(" on "), here: d.this, signedIn: d.signed_in > 0, sheet: sheet(d) }))} /> : (
      <Section className="pt-4" flush>
        {list.length ? (
          <Table head={[{ label: "Computer" }, { label: "Place", hide: true }, { label: "Last seen", hide: true }, { label: "State" }, { label: "" }]}>
            {list.map((d) => (
              <tr key={d.id}>
                <td className={td}>
                  <span className="block font-medium">{d.name ?? "Not named"}</span>
                  <span className="block text-[12.5px] text-cx-muted">{[d.browser, d.os].filter(Boolean).join(" on ")}</span>
                </td>
                <td className={tdHide}>{placeOf(d)}{d.ip && <span className="block text-[12.5px] text-cx-muted">IP {d.ip}</span>}</td>
                <td className={`${tdHide} whitespace-nowrap`}>{whenIn(d.last_seen)}<span className="block text-[12.5px] text-cx-muted">First {whenIn(d.first_seen)}</span></td>
                <td className={td}>{d.this ? <Chip tone="info">This one</Chip> : <Chip tone={d.signed_in > 0 ? "ok" : "off"}>{d.signed_in > 0 ? "Signed in" : "Signed out"}</Chip>}</td>
                <td className={`${td} text-right`}>
                  <Panel button="Manage" title={d.name ?? "Not named"} label={`Manage ${d.name ?? "this computer"}`}>{sheet(d)}                  </Panel>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No computers recorded yet</Empty>}
      </Section>
      )}
      {ctx.isCounsellor && (
        <Section title="Calling line" className="mt-4 max-w-[560px]" right={
          <Panel button="Change" title="Calling line">
            <ActionForm action={setLine} className="space-y-4">
              <div><label htmlFor="line-phone" className={labelCls}>Your phone or softphone number</label><input id="line-phone" name="phone" defaultValue={myLine?.phone ?? ""} inputMode="tel" className={inputCls} /></div>
              <div><label htmlFor="line-ref" className={labelCls}>Agent id (only Ozonetel and MyOperator)</label><input id="line-ref" name="agent_ref" defaultValue={myLine?.agent_ref ?? ""} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Saving">Save</Submit>
            </ActionForm>
          </Panel>
        }>
          <Facts rows={[["Rings first when you press Call", myLine?.phone || "Not set"], ["Agent id", myLine?.agent_ref || "Not set"]]} />
        </Section>
      )}
    </div>
  );
}
