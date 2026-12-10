import type { Ctx } from "@/lib/context";
import { Section, inputCls, labelCls, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setItCoordinator } from "@/app/(app)/it/coordinator-actions";

type Answer = { can_choose?: boolean; named?: { email: string; since: string }[]; campustwin?: string[]; error?: string };

// The institution's IT coordinator (0970): settings and fixes in every Eternity product, never data. Named here by the main
// admin or an owner login (for institutions without CampusTwin), or set in CampusTwin (shown by name).
export async function ItCoordinators({ ctx }: { ctx: Pick<Ctx, "db" | "org"> }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (ctx.db as any).schema("public").rpc("it_coordinators", { p_org: ctx.org.id });
  const a = (error ? null : data) as Answer | null;
  if (!a || a.error) return null;
  const named = a.named ?? [], ct = a.campustwin ?? [];
  return (
    <Section title="IT coordinator" desc="Looks after settings and sign-in problems in every Eternity product. Never sees records, money or people's details.">
      {named.length || ct.length ? (
        <ul className="space-y-1.5 text-[13.5px]">
          {named.map((n) => (
            <li key={n.email} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-cx-text">{n.email}</span>
              {a.can_choose && (
                <ActionForm action={setItCoordinator}>
                  <input type="hidden" name="email" value={n.email} />
                  <input type="hidden" name="on" value="0" />
                  <Submit className={btnQuiet} pending="Removing">Remove</Submit>
                </ActionForm>
              )}
            </li>
          ))}
          {ct.map((n) => <li key={n} className="text-cx-text">{n} <span className="text-[12.5px] text-cx-muted">(set in CampusTwin)</span></li>)}
        </ul>
      ) : <p className="text-[13.5px] text-cx-text-2">No IT coordinator yet.</p>}
      {a.can_choose && (
        <ActionForm action={setItCoordinator} className="mt-3 space-y-2">
          <input type="hidden" name="on" value="1" />
          <div>
            <label htmlFor="itc-email" className={labelCls}>Email<span className="text-cx-bad" aria-hidden="true"> *</span></label>
            <input id="itc-email" name="email" type="email" required maxLength={200} placeholder="it@yourinstitution.edu" className={inputCls} />
          </div>
          <Submit className={btnGhost} pending="Adding">Add IT coordinator</Submit>
        </ActionForm>
      )}
    </Section>
  );
}
