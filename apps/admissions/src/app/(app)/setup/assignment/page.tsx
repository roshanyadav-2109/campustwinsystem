import { PickField } from "@/components/picker";
import { sourceOptions } from "@/lib/options";
import { PhoneAssignment } from "@/phone/setup/assignment";
import { onPhone } from "@/phone/on-phone";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, sourcesOf, counsellorsOf } from "@/lib/data";
import { PageHeader, Section, Table, td, tdHide, Empty, inputCls, labelCls, btnPrimary, btnQuiet, linkCls } from "@/components/ui";
import { Panel } from "@/components/panel";
import { Staff } from "@/components/people";
import Link from "next/link";
import { ActionForm, Submit } from "@/components/action-form";
import { saveRule, deleteRule } from "../actions";

export const metadata = { title: "Assignment rules" };
export const dynamic = "force-dynamic";

type Rule = { id: number; name: string; programme_id: number | null; campus: string | null; source_id: number | null; counsellors: string[]; is_active: boolean };

// Round robin: a new enquiry with no counsellor goes to the next counsellor of the first rule that fits it (the most specific rule
// wins: programme, campus and source). Enquiries typed by a counsellor stay with that counsellor.
export default async function Assignment() {
  const ctx = await requireHead();
  const [{ data }, programmes, sources, counsellors] = await Promise.all([
    loose(ctx.db).from("assign_rule").select("id, name, programme_id, campus, source_id, counsellors, is_active").eq("org_id", ctx.org.id).order("id"),
    programmesOf(ctx), sourcesOf(ctx), counsellorsOf(ctx),
  ]);
  const rules = (data ?? []) as Rule[];
  const name = new Map(counsellors.map((c) => [c.user_id, c.name]));
  const fits = (r: Rule) => [r.programme_id ? programmes.find((p) => p.id === r.programme_id)?.code : null, r.campus, r.source_id ? sources.find((s) => s.id === r.source_id)?.name : null].filter(Boolean).join(", ") || "Every enquiry";
  const phone = await onPhone();
  const remove = (id: number) => <ActionForm action={deleteRule}><input type="hidden" name="id" value={id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>;
  return (
    <div>
      <PageHeader title="Assignment rules">
        {counsellors.length > 0 && (
          <Panel button="Add rule" title="Add rule" className={btnPrimary}>
            <ActionForm action={saveRule} reset className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2"><label htmlFor="rname" className={labelCls}>Name<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="rname" name="name" required maxLength={80} placeholder="B.Tech enquiries" className={inputCls} /></div>
                <div><label htmlFor="rprog" className={labelCls}>Programme</label>
                  <select id="rprog" name="programme_id" defaultValue="" className={inputCls}><option value="">Any</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}</select></div>
                {ctx.campuses.length > 0 && <div><label htmlFor="rcampus" className={labelCls}>Campus</label>
                  <select id="rcampus" name="campus" defaultValue="" className={inputCls}><option value="">Any</option>{ctx.campuses.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>}
                <div><label htmlFor="rsrc" className={labelCls}>Source</label>
                  <PickField id="rsrc" name="source_id" defaultValue="" className={inputCls} options={[["", "Any", { icon: "announcements" }], ...sourceOptions(sources)]} /></div>
              </div>
              <fieldset><legend className={labelCls}>Counsellors, in this order<span className="text-cx-bad" aria-hidden="true"> *</span></legend>
                <div className="space-y-2">{counsellors.map((c) => <label key={c.user_id} className="flex items-center gap-3 text-[13.5px]"><input type="checkbox" name="counsellors" value={c.user_id} className="h-4 w-4 accent-[#2b4fd8]" /><Staff name={c.name} /></label>)}</div>
              </fieldset>
              <Submit className={btnPrimary} pending="Saving">Add rule</Submit>
            </ActionForm>
          </Panel>
        )}
      </PageHeader>
      {!counsellors.length && <p className="mb-4 text-[13.5px] text-cx-text-2">Give counsellors their roles first in <Link href="/settings/team" className={linkCls}>Team and roles</Link>.</p>}
      {phone && rules.length ? <PhoneAssignment rows={rules.map((r) => ({ id: r.id, name: r.name, fits: fits(r), who: r.counsellors.map((c) => name.get(c) ?? "Former staff").join(", "), remove: remove(r.id) }))} /> : (
      <Section className="pt-4" flush>
        {rules.length ? (
          <Table head={[{ label: "Rule" }, { label: "Applies to", hide: true }, { label: "Counsellors in turn" }, { label: "" }]}>
            {rules.map((r) => (
              <tr key={r.id}>
                <td className={td}><span className="block font-medium">{r.name}</span><span className="block text-[12.5px] text-cx-muted md:hidden">{fits(r)}</span></td>
                <td className={tdHide}>{fits(r)}</td>
                <td className={td}><span className="flex flex-wrap gap-x-5 gap-y-1.5">{r.counsellors.map((c) => <Staff key={c} name={name.get(c) ?? "Former staff"} />)}</span></td>
                <td className={`${td} text-right`}>{remove(r.id)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No rules. New enquiries wait until someone takes or assigns them.</Empty>}
      </Section>
      )}
    </div>
  );
}
