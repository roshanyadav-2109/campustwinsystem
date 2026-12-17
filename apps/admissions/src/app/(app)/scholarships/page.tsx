import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, peopleOf } from "@/lib/data";
import { progWord } from "@/lib/roles";
import { PageHeader, Section, Table, td, Empty, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveScholarship } from "./actions";
import { SchFields, KINDS, STATUS, type Sch } from "./fields";

export const metadata = { title: "Scholarships" };
export const dynamic = "force-dynamic";
const KIND = Object.fromEntries(KINDS);

// Scholarships (1057): schemes, applicants, committee and awards. Awards go on the offer letter and, at admission, to Finance.
export default async function Scholarships() {
  const ctx = await requireOffice();
  const db = loose(ctx.db);
  const [{ data }, { data: counts }, programmes, people] = await Promise.all([
    db.from("scholarship").select("id, name, kind, about, award_kind, award_value, years, renewal, seats, budget, programme_ids, rules, docs, committee, opens_on, closes_on, status").eq("org_id", ctx.org.id).order("name"),
    db.rpc("scholarship_counts", { p_org: ctx.org.id }), programmesOf(ctx), peopleOf(ctx),
  ]);
  const list = (data ?? []) as Sch[];
  const c = new Map(((counts ?? []) as { scholarship_id: number; applied: number; awarded: number; committed: number | null }[]).map((x) => [x.scholarship_id, x]));
  return (
    <div className="max-w-[1000px] space-y-4">
      <PageHeader title="Scholarships" sub="Applicants apply in the portal. Awards show on the offer letter and go to Finance when the student is admitted." />
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Scholarship" }, { label: "Award" }, { label: "Waiting", right: true }, { label: "Awarded", right: true }, { label: "Status" }]}>
            {list.map((s) => (
              <tr key={s.id}>
                <td className={td}><Link href={`/scholarships/${s.id}`} className={linkCls}>{s.name}</Link><span className="block text-[12px] text-cx-muted">{KIND[s.kind] ?? s.kind}</span></td>
                <td className={td}>{s.award_kind === "percent" ? `${s.award_value}% of the fee` : `Rs ${Number(s.award_value).toLocaleString("en-IN")}`}{s.years > 1 ? `, ${s.years} years` : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{c.get(s.id)?.applied ?? 0}</td>
                <td className={`${td} text-right tabular-nums`}>{c.get(s.id)?.awarded ?? 0}{s.seats ? ` / ${s.seats}` : ""}</td>
                <td className={td}>{STATUS[s.status] ?? s.status}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No scholarships yet.</Empty>}
      </Section>
      {ctx.isHead && (
        <Section title="Add a scholarship">
          <ActionForm action={saveScholarship} className="space-y-3">
            <SchFields programmes={programmes.map((p) => ({ id: p.id, name: p.name }))} people={people.map((p) => ({ user_id: p.user_id, name: p.name }))} progLabel={progWord(ctx.brand.kind, true)} />
            <Submit className={btnPrimary} pending="Adding">Add</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
