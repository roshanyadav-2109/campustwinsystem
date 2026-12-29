import Link from "next/link";
import { bankCtx } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, linkCls } from "@/components/ui";
import { ImportClient } from "./import-client";

export const metadata = { title: "Import statement" };

export default async function Page({ searchParams }: { searchParams: Promise<{ acct?: string }> }) {
  const ctx = await bankCtx("manage");
  const sp = await searchParams;
  const l = loose(ctx.db);
  const { data: accts } = await l.from("bank_account").select("id, label, statement_format").eq("org_id", ctx.org.id).eq("active", true).order("label");
  const list = (accts ?? []) as { id: number; label: string; statement_format: string }[];
  if (!list.length) return <div><PageHeader title="Add bank statement" /><Empty>Add a bank account first.</Empty></div>;
  const pick = list.find((a) => String(a.id) === sp.acct) ?? list[0];
  const { data: imps } = await l.from("bank_import").select("id, file_name, received, added, duplicates, invalid, first_date, last_date, imported_at").eq("bank_account_id", pick.id).order("id", { ascending: false }).limit(15);
  const rows = (imps ?? []) as { id: number; file_name: string | null; received: number; added: number; duplicates: number; invalid: number; first_date: string | null; last_date: string | null; imported_at: string }[];
  return (
    <div>
      <PageHeader title="Add bank statement" sub="Upload the CSV, Excel (.xls or .xlsx) or text PDF statement from your bank. It is read in your browser; a line already imported is never added twice." />
      <nav className="mb-3 flex flex-wrap gap-2 text-[13px]">
        {list.map((a) => <Link key={a.id} href={`/bank/import?acct=${a.id}`} className={a.id === pick.id ? "font-medium text-cx-text underline" : linkCls}>{a.label}</Link>)}
      </nav>
      <ImportClient bankId={pick.id} defaultFormat={pick.statement_format} />
      <div className="mt-4">
        <Section title="Brought in earlier" flush>
          {rows.length ? (
            <Table head={[{ label: "File" }, { label: "Dates" }, { label: "Lines", right: true }, { label: "New", right: true }, { label: "Already there", right: true }, { label: "Not readable", right: true }]}>
              {rows.map((r) => (
                <tr key={r.id}><td className={td}>{r.file_name}</td><td className={td}>{r.first_date ? `${fmtDate(r.first_date)} to ${fmtDate(r.last_date)}` : ""}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.received}</td><td className={`${td} text-right tabular-nums`}>{r.added}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.duplicates}</td><td className={`${td} text-right tabular-nums`}>{r.invalid}</td></tr>
              ))}
            </Table>
          ) : <Empty>Nothing imported yet.</Empty>}
        </Section>
      </div>
    </div>
  );
}
