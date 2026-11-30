import Link from "next/link";
import { requireEditor } from "@/lib/editor";
import { fmtDate, todayIST } from "@/lib/format";
import { DOC_KINDS } from "@/lib/people";
import { PageHeader, Section, Empty, Table, td, Status, linkCls, btnGhost, btnPrimary } from "@/components/ui";

export const metadata = { title: "Documents expiring soon" };

const WINDOWS = [30, 60, 90] as const;
const KIND = new Map<string, string>(DOC_KINDS);
const addDays = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

type Row = { id: number; kind: string; title: string | null; expires_on: string; verified_at: string | null; employee_id: number; employee: { id: number; full_name: string; code: string; status: string } | null };

// Every document in the organisation that has an expiry date: already expired, and expiring in the
// next 30, 60 or 90 days. People who have left are left out. HR only.
export default async function ExpiringDocuments({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const ctx = await requireEditor();
  const wanted = (await searchParams).days;
  const days = WINDOWS.find((w) => String(w) === wanted) ?? 30;
  const today = todayIST();
  const end = addDays(today, days);
  const { data } = await ctx.db.from("document")
    .select("id, kind, title, expires_on, verified_at, employee_id, employee:employee!inner(id, full_name, code, status)")
    .eq("org_id", ctx.org.id).not("expires_on", "is", null).lte("expires_on", end).neq("employee.status", "left")
    .order("expires_on").limit(500);
  const rows = (data ?? []) as unknown as Row[];
  const expired = rows.filter((r) => r.expires_on < today);
  const soon = rows.filter((r) => r.expires_on >= today);

  const table = (list: Row[]) => (
    <Table head={[{ label: "Employee" }, { label: "Document" }, { label: "Kind" }, { label: "Expires" }, { label: "" }]}>
      {list.map((r) => {
        const left = Math.round((Date.parse(r.expires_on + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86_400_000);
        return (
          <tr key={r.id}>
            <td className={td}><Link href={`/employees/${r.employee_id}?tab=documents`} className={linkCls}>{r.employee?.full_name}</Link><div className="text-[12.5px] text-cx-muted">{r.employee?.code}</div></td>
            <td className={`${td} text-cx-text`}>{r.title || KIND.get(r.kind) || r.kind}</td>
            <td className={td}>{KIND.get(r.kind) ?? r.kind}</td>
            <td className={td}>{fmtDate(r.expires_on)} <Status tone={left < 0 ? "bad" : left <= 30 ? "warn" : "off"}>{left < 0 ? `${-left} days ago` : left === 0 ? "Today" : `in ${left} days`}</Status></td>
            <td className={`${td} text-right`}><Link href={`/employees/${r.employee_id}?tab=documents`} className={btnGhost}>Open record</Link></td>
          </tr>
        );
      })}
    </Table>
  );

  return (
    <div>
      <PageHeader title="Documents expiring soon" sub="Visas, licences, certificates and anything else with an expiry date">
        {WINDOWS.map((w) => <Link key={w} href={`/documents/expiring?days=${w}`} className={w === days ? btnPrimary : btnGhost} aria-current={w === days ? "page" : undefined}>Next {w} days</Link>)}
      </PageHeader>
      {!!expired.length && <Section title={`Already expired (${expired.length})`} flush>{table(expired)}</Section>}
      <div className={expired.length ? "mt-4" : ""}>
        <Section title={`Expiring in the next ${days} days (${soon.length})`} flush>
          {soon.length ? table(soon) : <Empty>Nothing expires in the next {days} days.</Empty>}
        </Section>
      </div>
      {rows.length >= 500 && <p className="mt-3 text-[12.5px] text-cx-muted">Showing the first 500. Narrow the window to see the rest.</p>}
    </div>
  );
}
