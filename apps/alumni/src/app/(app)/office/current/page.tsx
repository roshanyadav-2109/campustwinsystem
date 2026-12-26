import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, inputBase, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { askToConfirm } from "./actions";

export const metadata = { title: "Out of date records" };

type Row = { member: number; name: string; batch: number | null; programme: string | null; company: string | null; confirmed: string | null; login: boolean; asked: string | null };
type Data = { verified: number; stale: number; can_ask: number; no_login: number; rows: Row[] };

export default async function Current({ searchParams }: { searchParams: Promise<{ months?: string }> }) {
  const { db, org, isOfficeAdmin } = await requireOffice();
  if (!isOfficeAdmin) redirect("/home");
  const asked = Number((await searchParams).months);
  const months = [6, 12, 24].includes(asked) ? asked : 12;
  const { data } = await loose(db).rpc("details_stale", { p_org: org.id, p_months: months });
  const d = (data ?? { verified: 0, stale: 0, can_ask: 0, no_login: 0, rows: [] }) as Data;
  return (
    <div className="space-y-4">
      <PageHeader title="Out of date records">
        <form className="flex items-center gap-2">
          <label htmlFor="months" className="sr-only">Not confirmed for</label>
          <select id="months" name="months" defaultValue={months} className={inputBase}>
            <option value="6">Not confirmed for 6 months</option><option value="12">Not confirmed for a year</option><option value="24">Not confirmed for 2 years</option>
          </select>
          <button className={btnGhost}>Show</button>
        </form>
        {d.can_ask > 0 && (
          <ActionForm action={askToConfirm}><input type="hidden" name="months" value={months} /><Submit className={btnPrimary} pending="Asking">{`Ask ${d.can_ask} to confirm`}</Submit></ActionForm>
        )}
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Verified alumni" value={d.verified} /><Kpi label="Out of date" value={d.stale} /><Kpi label="Can be asked now" value={d.can_ask} /><Kpi label="Never signed in" value={d.no_login} />
      </div>
      <Section flush>
        {d.rows.length ? (
          <Table head={[{ label: "Alumnus" }, { label: "Batch" }, { label: "Works at" }, { label: "Last confirmed" }, { label: "Asked on" }]}>
            {d.rows.map((r) => (
              <tr key={r.member}>
                <td className={td}><Link href={`/office/alumni/${r.member}`} className={linkCls}>{r.name}</Link><div className="text-[12px] text-cx-muted">{r.programme}</div></td>
                <td className={`${td} tabular-nums`}>{r.batch}</td>
                <td className={td}>{r.company}</td>
                <td className={td}>{r.confirmed ? fmtDate(r.confirmed) : "Never"}</td>
                <td className={td}>{r.asked ? fmtDate(r.asked.slice(0, 10)) : r.login ? "" : "No sign-in"}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Everyone has confirmed.</Empty>}
      </Section>
    </div>
  );
}
