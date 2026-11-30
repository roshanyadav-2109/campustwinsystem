import { loose } from "@/lib/loose";
import { devicesOf, whenIn, placeOf } from "@/lib/device-server";
import { ActionForm, Submit } from "@/components/action-form";
import { btnGhost } from "@/components/ui";
import type { Ctx } from "@/lib/context";
import { signOutPersonDevice } from "./device-actions";

// For the HR Head and the account owner: the computers a person's login has been used from, and a way to sign one out.
export async function DeviceAdmin({ ctx, employeeId }: { ctx: Ctx; employeeId: number }) {
  const { data: userId } = await loose(ctx.db).rpc("device_admin_check", { p_employee: employeeId });
  if (typeof userId !== "string") return null;
  const list = await devicesOf(userId, null);
  return (
    <div className="mb-4 rounded-[10px] border border-cx-line bg-cx-card p-4">
      <h2 className="text-[14px] font-semibold text-cx-text">Computers used by this login</h2>
      <p className="mt-0.5 text-[12.5px] text-cx-muted">Signing a computer out is recorded in the access log.</p>
      {list.length ? (
        <ul className="mt-3 divide-y divide-cx-line">
          {list.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-medium text-cx-text">{d.name ?? "Not named"}</p>
                <p className="text-[12.5px] text-cx-muted">{[d.browser, d.os].filter(Boolean).join(" on ")}{d.ip ? ` · IP ${d.ip}` : ""}{placeOf(d) ? ` · ${placeOf(d)}` : ""} · last seen {whenIn(d.last_seen)}</p>
              </div>
              {d.signed_in > 0 && (
                <ActionForm action={signOutPersonDevice}>
                  <input type="hidden" name="employee" value={employeeId} /><input type="hidden" name="device" value={d.id} />
                  <Submit className={btnGhost} pending="Signing out">Sign out</Submit>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-[13px] text-cx-muted">No computer recorded yet.</p>}
    </div>
  );
}
