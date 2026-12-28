import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { ORG_KINDS } from "@/lib/roles";
import { fmtDate } from "@/lib/format";
import { Section, Table, td, Empty, Chip, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { saveSettings, saveCycle } from "../../setup/actions";

export const metadata = { title: "Institution" };
export const dynamic = "force-dynamic";

type S = { display_name: string | null; brand_name: string | null; org_kind: string; campuses: string[]; departments: string[]; contact_email: string | null; phone: string | null; address: string | null; website: string | null; consent_text: string; consent_version: number };
type C = { id: number; name: string; opens_on: string | null; closes_on: string | null; is_current: boolean };

export default async function Institution() {
  const ctx = await requireHead();
  const db = loose(ctx.db);
  const [{ data: s0 }, { data: cy }] = await Promise.all([
    db.from("settings").select("display_name, brand_name, org_kind, campuses, departments, contact_email, phone, address, website, consent_text, consent_version").eq("org_id", ctx.org.id).maybeSingle(),
    db.from("cycle").select("id, name, opens_on, closes_on, is_current").eq("org_id", ctx.org.id).order("name", { ascending: false }),
  ]);
  const s = (s0 ?? {}) as Partial<S>;
  const cycles = (cy ?? []) as C[];
  const head = "mb-3 text-[14px] font-semibold";
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
      <Section title="Institution">
        <ActionForm action={saveSettings} className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor="display_name" className={labelCls}>Name<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="display_name" name="display_name" required maxLength={160} defaultValue={s.display_name ?? ctx.org.name} className={inputCls} /></div>
            <div><label htmlFor="brand_name" className={labelCls}>Short name on forms</label><input id="brand_name" name="brand_name" maxLength={120} defaultValue={s.brand_name ?? ""} className={inputCls} /></div>
            <div><label htmlFor="org_kind" className={labelCls}>Kind</label>
              <select id="org_kind" name="org_kind" defaultValue={s.org_kind ?? "college"} className={inputCls}>{ORG_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div><label htmlFor="website" className={labelCls}>Website</label><input id="website" name="website" type="url" maxLength={200} placeholder="https://" defaultValue={s.website ?? ""} className={inputCls} /></div>
          </div>
          <div className="border-t border-cx-line pt-4">
            <h3 className={head}>Admissions office</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="contact_email" className={labelCls}>Email</label><input id="contact_email" name="contact_email" type="email" maxLength={160} defaultValue={s.contact_email ?? ""} className={inputCls} /></div>
              <div><label htmlFor="phone" className={labelCls}>Phone</label><input id="phone" name="phone" maxLength={20} defaultValue={s.phone ?? ""} className={inputCls} /></div>
              <div className="sm:col-span-2"><label htmlFor="address" className={labelCls}>Address</label><input id="address" name="address" maxLength={400} defaultValue={s.address ?? ""} className={inputCls} /></div>
              <div><label htmlFor="campuses" className={labelCls}>Campuses, one per line</label><textarea id="campuses" name="campuses" rows={3} defaultValue={(s.campuses ?? []).join("\n")} className={inputCls} /></div>
              <div><label htmlFor="departments" className={labelCls}>Departments, one per line</label><textarea id="departments" name="departments" rows={3} defaultValue={(s.departments ?? []).join("\n")} className={inputCls} /></div>
            </div>
          </div>
          <div className="border-t border-cx-line pt-4">
            <label htmlFor="consent_text" className={labelCls}>Consent wording on public forms, version {s.consent_version ?? 1}</label>
            <textarea id="consent_text" name="consent_text" rows={3} minLength={20} maxLength={1000} defaultValue={s.consent_text ?? ""} className={inputCls} />
          </div>
          <Submit className={btnPrimary} pending="Saving">Save</Submit>
        </ActionForm>
      </Section>

      <Section title="Admission cycles" flush right={
        <Panel button="Add cycle" title="Add cycle">
          <ActionForm action={saveCycle} reset className="space-y-4">
            <div><label htmlFor="cname" className={labelCls}>Name<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="cname" name="name" required maxLength={40} placeholder="2027-28" className={inputCls} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label htmlFor="copen" className={labelCls}>Opens</label><input id="copen" name="opens_on" type="date" className={inputCls} /></div>
              <div><label htmlFor="cclose" className={labelCls}>Closes</label><input id="cclose" name="closes_on" type="date" className={inputCls} /></div>
            </div>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="is_current" className="h-4 w-4 accent-[#1f74dd]" /> Make it the current cycle</label>
            <Submit className={btnPrimary} pending="Saving">Add cycle</Submit>
          </ActionForm>
        </Panel>
      }>
        {cycles.length ? (
          <Table head={[{ label: "Cycle" }, { label: "Open" }, { label: "", right: true }]}>
            {cycles.map((c) => (
              <tr key={c.id}>
                <td className={`${td} font-medium`}>{c.name}</td>
                <td className={`${td} text-[12.5px] text-cx-text-2`}>{c.opens_on || c.closes_on ? `${fmtDate(c.opens_on) || "?"} to ${fmtDate(c.closes_on) || "?"}` : ""}</td>
                <td className={`${td} text-right`}>
                  {c.is_current ? <Chip tone="ok">Current</Chip> : (
                    <ActionForm action={saveCycle}>
                      <input type="hidden" name="id" value={c.id} /><input type="hidden" name="name" value={c.name} />
                      <input type="hidden" name="opens_on" value={c.opens_on ?? ""} /><input type="hidden" name="closes_on" value={c.closes_on ?? ""} />
                      <input type="hidden" name="is_current" value="on" />
                      <Submit className={btnGhost} pending="Saving">Make current</Submit>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No cycle yet</Empty>}
      </Section>
    </div>
  );
}
