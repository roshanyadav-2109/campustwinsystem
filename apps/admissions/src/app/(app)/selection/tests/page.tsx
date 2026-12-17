import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, Empty, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveTest } from "./actions";
import { TestFields, TEST_STATUS, type OnlineTest } from "./test-fields";

export const metadata = { title: "Online tests" };
export const dynamic = "force-dynamic";

// Online entrance tests (1052): made of sections drawn from the question bank, sat in test slots in the applicant portal.
export default async function Tests() {
  const ctx = await requireOffice();
  const db = loose(ctx.db);
  const [{ data }, { data: qs }] = await Promise.all([
    db.from("online_test").select("id, name, instructions, duration_min, sections, shuffle, late_join_min, max_tab_switches, show_score, reschedule_hours, max_moves, status").eq("org_id", ctx.org.id).order("id", { ascending: false }),
    ctx.isHead ? db.from("question").select("pool").eq("org_id", ctx.org.id).eq("is_active", true).limit(5000) : Promise.resolve({ data: [] }),
  ]);
  const tests = (data ?? []) as OnlineTest[];
  const pools = [...new Set(((qs ?? []) as { pool: string }[]).map((q) => q.pool))].sort();
  return (
    <div className="max-w-[1000px] space-y-4">
      <PageHeader title="Online tests" sub="Entrance tests applicants take in the portal, in a test slot they book.">
        {ctx.isHead && <Link href="/selection/tests/questions" className={btnGhost}>Question bank</Link>}
        <Link href="/selection/slots" className={btnGhost}>Test slots</Link>
      </PageHeader>
      <Section flush>
        {tests.length ? (
          <Table head={[{ label: "Test" }, { label: "Questions" }, { label: "Time" }, { label: "Status" }]}>
            {tests.map((t) => (
              <tr key={t.id}>
                <td className={td}><Link href={`/selection/tests/${t.id}`} className={linkCls}>{t.name}</Link></td>
                <td className={td}>{t.sections.reduce((a, s) => a + s.count, 0)} in {t.sections.length} section{t.sections.length === 1 ? "" : "s"}</td>
                <td className={td}>{t.duration_min} min</td>
                <td className={td}>{TEST_STATUS[t.status] ?? t.status}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No online tests yet.</Empty>}
      </Section>
      {ctx.isHead && (
        <Section title="Add a test">
          <ActionForm action={saveTest} className="space-y-3"><TestFields pools={pools} /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
        </Section>
      )}
    </div>
  );
}
