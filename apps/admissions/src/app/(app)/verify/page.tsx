import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { when } from "@/lib/leads";
import { APP_STATUS } from "@/lib/portal";
import { PageHeader, Section, Table, td, Empty, linkCls } from "@/components/ui";

export const metadata = { title: "Documents to check" };
export const dynamic = "force-dynamic";

type Row = { application_id: number; app_no: string; full_name: string | null; programme: string | null; status: string; waiting: number; returned: number; docs_ok: boolean; oldest: string | null };

// The verifier's queue: applications with files waiting, oldest first (database function verify_queue, 1044).
export default async function Verify() {
  const ctx = await getCtx();
  if (!ctx.isVerifier) redirect("/home");
  const { data } = await loose(ctx.db).rpc("verify_queue", { p_org: ctx.org.id });
  const rows = (data ?? []) as Row[];
  return (
    <div>
      <PageHeader title="Documents to check" sub="Applications with files waiting for you, oldest first." />
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Application" }, { label: "Programme" }, { label: "Status" }, { label: "Waiting", right: true }, { label: "Returned", right: true }, { label: "Waiting since" }]}>
            {rows.map((r) => (
              <tr key={r.application_id}>
                <td className={td}><Link href={`/applications/${r.application_id}`} className={linkCls}>{r.full_name ?? "Unnamed"}</Link><span className="block text-[12.5px] text-cx-muted">{r.app_no}</span></td>
                <td className={td}>{r.programme ?? ""}</td>
                <td className={td}>{APP_STATUS[r.status] ?? r.status}</td>
                <td className={`${td} text-right tabular-nums`}>{r.waiting}</td>
                <td className={`${td} text-right tabular-nums`}>{r.returned}</td>
                <td className={`${td} whitespace-nowrap`}>{when(r.oldest)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing is waiting to be checked.</Empty>}
      </Section>
    </div>
  );
}
