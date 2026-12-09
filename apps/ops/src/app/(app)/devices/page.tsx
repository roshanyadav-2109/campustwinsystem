import { getOpsCtx } from "@/lib/context";
import { PageHeader, Section, Empty, inputBase, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { devicesOf, thisDeviceHash, whenIn, placeOf } from "@/lib/device-server";
import { renameDevice, signOutDevice, signOutOthers } from "./actions";

export const metadata = { title: "My devices" };
export const dynamic = "force-dynamic";

export default async function Devices() {
  const ctx = await getOpsCtx();
  const list = await devicesOf(ctx.userId, await thisDeviceHash());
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
    </div>
  );
}
