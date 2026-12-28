import { sessionOf } from "@/lib/session";
import { YearPicker } from "@/components/year-picker";
import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Panel } from "@/components/panel";
import { saveTest } from "./actions";
import { TestFields, TEST_STATUS, type OnlineTest } from "./test-fields";
import { onPhone } from "@/phone/on-phone";
import { PhoneTests } from "@/phone/selection/tests";

export const metadata = { title: "Online tests" };
export const dynamic = "force-dynamic";

// Online entrance tests (1052): made of sections drawn from the question bank, sat in test slots in the applicant portal.
export default async function Tests() {
  const ctx = await requireOffice();
  const db = loose(ctx.db);
  const [{ data }, { data: qs }] = await Promise.all([
    db.from("online_test").select("id, name, instructions, duration_min, sections, shuffle, late_join_min, max_tab_switches, show_score, reschedule_hours, max_moves, status").eq("org_id", ctx.org.id).eq("cycle_id", (await sessionOf(ctx))?.id ?? -1).order("id", { ascending: false }),
    ctx.isHead ? db.from("question").select("pool").eq("org_id", ctx.org.id).eq("is_active", true).limit(5000) : Promise.resolve({ data: [] }),
  ]);
  const tests = (data ?? []) as OnlineTest[];
  const pools = [...new Set(((qs ?? []) as { pool: string }[]).map((q) => q.pool))].sort();
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Online tests" back={{ href: "/selection/slots", label: "Tests and interviews" }}><YearPicker />
        {ctx.isHead && <Link href="/selection/tests/questions" className={btnGhost}>Question bank</Link>}
        {ctx.isHead && (
          <Panel button="Add test" title="Add a test" className={btnPrimary} wide>
            <ActionForm action={saveTest} className="space-y-3"><TestFields pools={pools} /><Submit className={btnPrimary} pending="Adding">Add test</Submit></ActionForm>
          </Panel>
        )}
      </PageHeader>
      {phone ? <PhoneTests tests={tests} /> : <Section flush className="pt-4">
        {tests.length ? (
          <Table head={[{ label: "Test" }, { label: "Questions", right: true }, { label: "Sections", right: true, hide: true }, { label: "Time", right: true, hide: true }, { label: "Status" }]}>
            {tests.map((t) => (
              <tr key={t.id}>
                <td className={td}><Link href={`/selection/tests/${t.id}`} className={linkCls}>{t.name}</Link></td>
                <td className={`${td} text-right tabular-nums`}>{t.sections.reduce((a, s) => a + s.count, 0)}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{t.sections.length}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{t.duration_min} min</td>
                <td className={td}><Chip tone={t.status === "ready" ? "ok" : t.status === "draft" ? "warn" : "off"}>{TEST_STATUS[t.status] ?? t.status}</Chip></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No online tests yet</Empty>}
      </Section>}
    </div>
  );
}
