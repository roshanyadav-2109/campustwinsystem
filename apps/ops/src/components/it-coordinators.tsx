/* eslint-disable @typescript-eslint/no-explicit-any */
import type { OpsCtx } from "@/lib/context";
import { Section, inputCls, labelCls, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setItCoordinator } from "@/app/(app)/it/coordinator-actions";

type Data = { can_choose?: boolean; named?: { email: string; since: string }[]; campustwin?: string[]; error?: string };

// The institution's IT coordinator (0970): one for every Eternity product. Named here by the main admin or an owner login (for
// institutions without CampusTwin); CampusTwin's own coordinators are listed too. The database decides who sees and changes it.
export async function ItCoordinators({ ctx }: { ctx: OpsCtx }) {
  if (!ctx.orgId) return null;
  const { data, error } = await (ctx.db as any).schema("public").rpc("it_coordinators", { p_org: ctx.orgId });
  const d = (error ? null : data) as Data | null;
  if (!d || d.error) return null;
  const named = d.named ?? [], ct = d.campustwin ?? [];
  return (
    <Section title="IT coordinator" desc="Settings and sign-in help in every Eternity product. Never hostel, mess or transport money, or student records.">
      {named.length || ct.length ? (
        <ul className="space-y-1.5 text-[13.5px]">
          {named.map((n) => (
            <li key={n.email} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-cx-text">{n.email}</span>
              {d.can_choose && (
                <ActionForm action={setItCoordinator}>
                  <input type="hidden" name="email" value={n.email} /><input type="hidden" name="on" value="0" />
                  <Submit className={btnQuiet} pending="Removing">Remove</Submit>
                </ActionForm>
              )}
            </li>
          ))}
          {ct.map((n) => <li key={`ct-${n}`} className="text-cx-text">{n} <span className="text-[12.5px] text-cx-muted">(from CampusTwin)</span></li>)}
        </ul>
      ) : <p className="text-[13.5px] text-cx-muted">No IT coordinator yet.</p>}
      {d.can_choose && (
        <ActionForm action={setItCoordinator} reset className="mt-3 space-y-2">
          <input type="hidden" name="on" value="1" />
          <div><label htmlFor="it-email" className={labelCls}>Email</label><input id="it-email" name="email" type="email" required maxLength={200} className={inputCls} /></div>
          <Submit className={btnGhost} pending="Saving">Make IT coordinator</Submit>
        </ActionForm>
      )}
    </Section>
  );
}
