/* eslint-disable @typescript-eslint/no-explicit-any */
import { Who } from "@/components/who";
import { getCtx } from "@/lib/context";
import { PageHeader, Section, Empty, inputBase, btnGhost, btnPrimary, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { staffAct } from "../people-actions";

export const metadata = { title: "Match CampusTwin staff" };

type Linked = { id: number; employee_id: number; name: string | null; code: string; staff_name: string | null; campus: string | null; by: string; exited: boolean };
type Offer = { id: number; name: string; code: string | null; detail: string | null };
type Free = { id: number; name: string; code: string | null };
type Panel = { can_manage: boolean; on?: boolean; linked?: Linked[]; offers?: Offer[]; free?: Free[]; waiting_other?: number };
const BY: Record<string, string> = { code: "employee code", login: "same sign-in", office: "confirmed" };

// Staff matching (0570): CampusTwin staff waiting to be added to HR or linked to an existing employee, and the links.
export default async function StaffMatchingPage() {
  const { db, org } = await getCtx();
  const { data } = await (db as any).schema("public").rpc("link_staff_panel", { p_product: "hr", p_org: org.id });
  const p = (data ?? { can_manage: false }) as Panel;
  if (!p.can_manage) return <div><PageHeader title="Match CampusTwin staff" /><Section><p className="text-[13.5px] text-cx-muted">Only the HR office can match staff.</p></Section></div>;
  if (!p.on) return <div><PageHeader title="Match CampusTwin staff" /><Section><p className="text-[13.5px] text-cx-muted">The &ldquo;Staff from HR&rdquo; link with CampusTwin is off. Switch it on in Settings, Eternity products.</p></Section></div>;
  const offers = p.offers ?? [];
  const linked = p.linked ?? [];
  const free = p.free ?? [];
  return (
    <div>
      <PageHeader title="Match CampusTwin staff" sub="Linked CampusTwin staff take their details and exit from HR." />
      <div className="grid max-w-[920px] gap-4">
        <div className="flex flex-wrap gap-2">
          <ActionForm action={staffAct}><input type="hidden" name="action" value="match" /><Submit className={btnGhost} pending="Matching">Find matches by code and sign-in</Submit></ActionForm>
          <ActionForm action={staffAct}><input type="hidden" name="action" value="offer_all" /><Submit className={btnGhost} pending="Working">Show every CampusTwin staff member not linked yet</Submit></ActionForm>
        </div>
        <Section flush title="From CampusTwin, waiting for you">
          {offers.length === 0 ? <Empty>Nothing waiting. New CampusTwin staff appear here for you to add or link.</Empty> : (
            <ul className="divide-y divide-cx-line">
              {offers.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-8 text-[13.5px]"><Who name={o.name} />{o.code && <span className="text-[13px] text-cx-text-2">ID no. {o.code}</span>}</span>
                    {o.detail && <span className="block text-[12.5px] text-cx-muted">{o.detail}</span>}
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <ActionForm action={staffAct} className="flex items-center gap-2">
                      <input type="hidden" name="action" value="pair" /><input type="hidden" name="offer" value={o.id} />
                      <select name="employee" required className={inputBase} aria-label="Existing staff member" defaultValue="">
                        <option value="" disabled>Link to existing staff member…</option>
                        {free.map((f) => <option key={f.id} value={f.id}>{f.name}{f.code ? ` (${f.code})` : ""}</option>)}
                      </select>
                      <Submit className={btnGhost} pending="Linking">Link</Submit>
                    </ActionForm>
                    <ActionForm action={staffAct}><input type="hidden" name="action" value="add" /><input type="hidden" name="offer" value={o.id} /><Submit className={btnPrimary} pending="Adding">Add as staff member</Submit></ActionForm>
                    <ActionForm action={staffAct}><input type="hidden" name="action" value="ignore" /><input type="hidden" name="offer" value={o.id} /><Submit className={btnQuiet} pending="Ignoring">Ignore</Submit></ActionForm>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section flush title="Linked">
          {linked.length === 0 ? <Empty>No staff are linked yet.</Empty> : (
            <ul className="divide-y divide-cx-line">
              {linked.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-8 text-[13.5px]"><Who id={l.employee_id} name={l.name ?? "Staff member"} /><span className="text-[13px] text-cx-text-2">ID no. {l.code}</span>{l.exited ? <span className="ml-2 text-[12.5px] text-cx-bad">left</span> : null}</span>
                    <span className="block text-[12.5px] text-cx-muted">CampusTwin: {l.staff_name}{l.campus ? `, ${l.campus}` : ""}, {BY[l.by] ?? l.by}</span>
                  </span>
                  <ActionForm action={staffAct}><input type="hidden" name="action" value="unpair" /><input type="hidden" name="link" value={l.id} /><Submit className={btnQuiet} pending="Unlinking">Unlink</Submit></ActionForm>
                </li>
              ))}
            </ul>
          )}
        </Section>
        {(p.waiting_other ?? 0) > 0 && <p className="text-[13px] text-cx-muted">{p.waiting_other} staff are waiting for the CampusTwin office to add or link them.</p>}
      </div>
    </div>
  );
}
