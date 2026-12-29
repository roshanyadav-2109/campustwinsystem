import { scholarCtx, loadDesk, SPONSOR_KIND } from "@/lib/scholarships";
import { loose } from "@/lib/loose";
import { amt } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveSponsor } from "../actions";

export const metadata = { title: "Scholarship sponsors" };

export default async function Sponsors() {
  const ctx = await scholarCtx("all");
  const [desk, parties] = await Promise.all([loadDesk(ctx), loose(ctx.db).from("party").select("id, name").eq("org_id", ctx.org.id).order("name").limit(500)]);
  const ps = (parties.data ?? []) as { id: number; name: string }[];
  return (
    <div>
      <PageHeader title="Sponsors" sub="Who funds the scholarships: pledged is the total of the funds of their schemes" />
      <Section title="Sponsors" flush>
        {desk.sponsors.length ? (
          <Table head={[{ label: "Sponsor" }, { label: "Kind" }, { label: "Contact" }, { label: "Schemes", right: true }, { label: "Promised", right: true }, { label: "Awarded", right: true }, { label: "Paid", right: true }]}>
            {desk.sponsors.map((s) => (
              <tr key={s.id}><td className={td}><span className="font-medium text-cx-text">{s.name}</span>{!s.active && <span className="text-cx-faint"> (not active)</span>}</td><td className={td}>{SPONSOR_KIND[s.kind]}</td><td className={td}>{s.contact}</td>
                <td className={`${td} text-right tabular-nums`}>{s.schemes}</td><td className={`${td} text-right tabular-nums`}>{amt(s.pledged)}</td><td className={`${td} text-right tabular-nums`}>{amt(s.awarded)}</td><td className={`${td} text-right tabular-nums`}>{amt(s.paid)}</td></tr>
            ))}
          </Table>
        ) : <Empty>No sponsor yet.</Empty>}
      </Section>
      {ctx.caps.setup && (
        <div className="mt-4">
          <Section title="Add a sponsor" desc="A sponsor can be linked to a customer or supplier in your books, so their funding sits in one place.">
            <ActionForm action={saveSponsor} reset className="grid gap-3 sm:grid-cols-2">
              <div><label className={labelCls} htmlFor="sp-name">Name</label><input id="sp-name" name="name" className={inputCls} required /></div>
              <div><label className={labelCls} htmlFor="sp-kind">Kind</label><select required id="sp-kind" name="kind" className={inputCls}>{Object.entries(SPONSOR_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="sp-contact">Contact</label><input id="sp-contact" name="contact" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="sp-party">Customer or supplier in the books</label><select id="sp-party" name="party_id" className={inputCls}><option value="">None</option>{ps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
              <div className="sm:col-span-2"><label className={labelCls} htmlFor="sp-note">Note</label><input id="sp-note" name="note" className={inputCls} /></div>
              <div><Submit className={btnPrimary} pending="Saving">Add sponsor</Submit></div>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
