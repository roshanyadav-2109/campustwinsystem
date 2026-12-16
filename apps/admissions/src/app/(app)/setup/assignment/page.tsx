import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, sourcesOf, counsellorsOf } from "@/lib/data";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnQuiet } from "@/components/ui";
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
  return (
    <div className="max-w-[1040px] space-y-4">
      <PageHeader title="Assignment rules" sub="Share new enquiries between counsellors in turn. The most specific rule that fits an enquiry is used." />
      <Section flush>
        {rules.length ? (
          <Table head={[{ label: "Rule" }, { label: "Applies to" }, { label: "Counsellors in turn" }, { label: "" }]}>
            {rules.map((r) => (
              <tr key={r.id} className="align-top">
                <td className={td}>{r.name}</td>
                <td className={td}>{[r.programme_id ? programmes.find((p) => p.id === r.programme_id)?.code : null, r.campus, r.source_id ? sources.find((s) => s.id === r.source_id)?.name : null].filter(Boolean).join(" · ") || "Every enquiry"}</td>
                <td className={td}>{r.counsellors.map((c) => name.get(c) ?? "Former staff").join(", ")}</td>
                <td className={`${td} text-right`}><ActionForm action={deleteRule}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No rules: new enquiries wait unassigned until a head assigns them (or a counsellor takes them).</Empty>}
      </Section>
      <Section title="Add a rule">
        {counsellors.length ? (
          <ActionForm action={saveRule} reset className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="rname" className={labelCls}>Name<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="rname" name="name" required maxLength={80} placeholder="B.Tech enquiries" className={inputCls} /></div>
              <div><label htmlFor="rprog" className={labelCls}>Programme</label>
                <select id="rprog" name="programme_id" defaultValue="" className={inputCls}><option value="">Any</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}</select></div>
              {ctx.campuses.length > 0 && <div><label htmlFor="rcampus" className={labelCls}>Campus</label>
                <select id="rcampus" name="campus" defaultValue="" className={inputCls}><option value="">Any</option>{ctx.campuses.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>}
              <div><label htmlFor="rsrc" className={labelCls}>Source</label>
                <select id="rsrc" name="source_id" defaultValue="" className={inputCls}><option value="">Any</option>{sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
            </div>
            <fieldset><legend className={labelCls}>Counsellors, in this order<span className="text-cx-bad" aria-hidden="true"> *</span></legend>
              <div className="grid gap-1 sm:grid-cols-2">{counsellors.map((c) => <label key={c.user_id} className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="counsellors" value={c.user_id} className="h-4 w-4 accent-cx-text" />{c.name}</label>)}</div>
            </fieldset>
            <Submit className={btnPrimary} pending="Saving">Add rule</Submit>
          </ActionForm>
        ) : <p className="text-[13.5px] text-cx-text-2">Give counsellors their roles first (Settings, Team and roles).</p>}
      </Section>
    </div>
  );
}
