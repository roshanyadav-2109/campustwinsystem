import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { redirect } from "next/navigation";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, inputBase, btnGhost, linkCls } from "@/components/ui";
import { HELP_KINDS, HELP_SHORT } from "@/lib/help";

export const metadata = { title: "Offers of help" };

type Row = { member: number; name: string; batch: number | null; programme: string | null; job: string | null; company: string | null; city: string | null; kinds: string[]; note: string | null };

export default async function Help({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { db, org, isOfficeAdmin } = await requireOffice();
  if (!isOfficeAdmin) redirect("/home");
  const sp = await searchParams;
  const kind = HELP_KINDS.some((k) => k[0] === sp.kind) ? sp.kind! : "";
  const { data } = await loose(db).rpc("help_list", { p_org: org.id, p_kind: kind || null });
  const { counts, rows } = (data ?? { counts: {}, rows: [] }) as { counts: Record<string, number>; rows: Row[] };
  return (
    <div className="space-y-4">
      <PageHeader title="Offers of help">
        <form className="flex items-center gap-2">
          <label htmlFor="kind" className="sr-only">Kind of help</label>
          <select id="kind" name="kind" defaultValue={kind} className={inputBase}>
            <option value="">All kinds</option>
            {HELP_KINDS.map(([code, , short]) => <option key={code} value={code}>{short}</option>)}
          </select>
          <button className={btnGhost}>Show</button>
        </form>
      </PageHeader>
      <div className={kpiStrip}>{HELP_KINDS.map(([code, , short]) => <Kpi key={code} label={short} value={counts[code] ?? 0} />)}</div>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Alumnus" }, { label: "Batch" }, { label: "Works at" }, { label: "Can help with" }, { label: "Note" }]}>
            {rows.map((r) => (
              <tr key={r.member}>
                <td className={td}><Link href={`/office/alumni/${r.member}`} className={linkCls}>{r.name}</Link><div className="text-[12px] text-cx-muted">{r.programme}</div></td>
                <td className={`${td} tabular-nums`}>{r.batch}</td>
                <td className={td}>{r.company}<div className="text-[12px] text-cx-muted">{r.city}</div></td>
                <td className={td}><span className="flex flex-wrap gap-x-3">{r.kinds.map((k) => <span key={k}>{HELP_SHORT[k] ?? k}</span>)}</span></td>
                <td className={td}>{r.note}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No offers of help yet.</Empty>}
      </Section>
    </div>
  );
}
