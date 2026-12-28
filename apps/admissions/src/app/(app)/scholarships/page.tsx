import { sessionOf } from "@/lib/session";
import { YearPicker } from "@/components/year-picker";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, peopleOf } from "@/lib/data";
import { progWord } from "@/lib/roles";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, Meter, btnPrimary } from "@/components/ui";
import { Panel } from "@/components/panel";
import Link from "next/link";
import { ActionForm, Submit } from "@/components/action-form";
import { saveScholarship } from "./actions";
import { SchFields, KINDS, STATUS, type Sch } from "./fields";
import { onPhone } from "@/phone/on-phone";
import { PhoneScholarships } from "@/phone/scholarships/scholarships";

export const metadata = { title: "Scholarships" };
export const dynamic = "force-dynamic";
const KIND = Object.fromEntries(KINDS);

// Scholarships (1057): schemes, applicants, committee and awards. Awards go on the offer letter and, at admission, to Finance.
export default async function Scholarships() {
  const ctx = await requireOffice();
  const db = loose(ctx.db);
  const [{ data }, { data: counts }, programmes, people] = await Promise.all([
    db.from("scholarship").select("id, name, kind, about, award_kind, award_value, years, renewal, seats, budget, programme_ids, rules, docs, committee, opens_on, closes_on, status").eq("org_id", ctx.org.id).eq("cycle_id", (await sessionOf(ctx))?.id ?? -1).order("name"),
    db.rpc("scholarship_counts", { p_org: ctx.org.id }), programmesOf(ctx), peopleOf(ctx),
  ]);
  const list = (data ?? []) as Sch[];
  const c = new Map(((counts ?? []) as { scholarship_id: number; applied: number; awarded: number; committed: number | null }[]).map((x) => [x.scholarship_id, x]));
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Scholarships"><YearPicker />
        {ctx.isHead && (
          <Panel button="Add scholarship" title="Add scholarship" className={btnPrimary} wide>
            <ActionForm action={saveScholarship} className="space-y-4">
              <SchFields programmes={programmes.map((p) => ({ id: p.id, name: p.name }))} people={people.map((p) => ({ user_id: p.user_id, name: p.name }))} progLabel={progWord(ctx.brand.kind, true)} />
              <Submit className={btnPrimary} pending="Adding">Add</Submit>
            </ActionForm>
          </Panel>
        )}
      </PageHeader>
      {phone && list.length > 0 ? <PhoneScholarships rows={list.map((s) => ({ id: s.id, name: s.name, status: s.status, seats: s.seats, awarded: c.get(s.id)?.awarded ?? 0, waiting: c.get(s.id)?.applied ?? 0 }))} /> : <Section className="pt-4" flush>
        {list.length ? (
          <Table head={[{ label: "Scholarship" }, { label: "Award", hide: true }, { label: "Waiting", hide: true }, { label: "Awarded" }, { label: "Status" }]}>
            {list.map((s) => {
              const n = c.get(s.id), waiting = n?.applied ?? 0, awarded = n?.awarded ?? 0;
              return (
                <tr key={s.id}>
                  <td className={td}><Link href={`/scholarships/${s.id}`} className="font-medium hover:text-cx-link">{s.name}</Link><span className="block text-[12.5px] text-cx-muted">{KIND[s.kind] ?? s.kind}</span></td>
                  <td className={tdHide}>{s.award_kind === "percent" ? `${s.award_value}% of the fee` : `₹${Number(s.award_value).toLocaleString("en-IN")}`}{s.years > 1 && <span className="block text-[12.5px] text-cx-muted">{s.years} years</span>}</td>
                  <td className={tdHide}>{waiting > 0 ? <Chip tone="warn">{waiting}</Chip> : <span className="text-cx-faint">None</span>}</td>
                  <td className={td}>{s.seats ? <div className="max-w-[220px]"><Meter value={awarded} of={s.seats} label={`${awarded} of ${s.seats} places awarded`} /></div> : <span className="font-semibold tabular-nums">{awarded}</span>}</td>
                  <td className={td}><Chip tone={s.status === "open" ? "ok" : s.status === "draft" ? "warn" : "off"}>{s.status === "open" ? "Open" : STATUS[s.status] ?? s.status}</Chip></td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No scholarships yet</Empty>}
      </Section>}
    </div>
  );
}
