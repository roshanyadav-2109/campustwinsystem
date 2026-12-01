import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { redirect } from "next/navigation";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Status, Table, td, linkCls, btnPrimary } from "@/components/ui";

export const metadata = { title: "Run elections" };

export default async function OfficeElections() {
  const ctx = await requireSetUp();
  if (!ctx.isOfficeAdmin && !ctx.hasAny(["chapter_admin"])) redirect("/home");
  const { data } = await loose(ctx.db).rpc("election_list", { p_org: ctx.org.id });
  const rows = (data ?? []) as { id: number; title: string; body: string; status: string; phase: string; vote_closes: string; finalised: boolean }[];
  return (
    <div>
      <PageHeader title="Run elections" sub="Nominations, a secret ballot, results after the vote closes, and winners onto the committee roster.">
        <Link href="/office/elections/new" className={btnPrimary}>New election</Link>
      </PageHeader>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Election" }, { label: "For" }, { label: "Stage" }, { label: "Voting closes" }, { label: "Committee updated" }]}>
            {rows.map((e) => (
              <tr key={e.id}><td className={td}><Link href={`/office/elections/${e.id}`} className={linkCls}>{e.title}</Link></td><td className={td}>{e.body === "chapter" ? "A chapter" : "The association"}</td>
                <td className={td}><Status tone={e.phase === "voting" || e.phase === "nominations" ? "ok" : e.phase === "draft" ? "warn" : "off"}>{e.phase}</Status></td><td className={td}>{fmtWhen(e.vote_closes)}</td><td className={td}>{e.finalised ? "Yes" : e.phase === "closed" ? "Not yet" : ""}</td></tr>
            ))}
          </Table>
        ) : <Empty>No elections yet.</Empty>}
      </Section>
    </div>
  );
}
