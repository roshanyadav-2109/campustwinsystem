import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { istShort } from "@/lib/drive";
import { TEST_KIND, TEST_STATUS, audienceText, type Audience } from "@/lib/tests";
import { PageHeader, Section, Empty, Status, Table, td, linkCls, btnGhost } from "@/components/ui";
import { TestForm } from "./form";

export const metadata = { title: "Mock tests" };
export const dynamic = "force-dynamic";

type Row = { id: number; title: string; kind: string; status: string; duration_min: number; opens_at: string | null; closes_at: string | null; audience: Audience };

export default async function OfficeTests() {
  const c = await requireOffice();
  const L = loose(c.db);
  const [tests, trainings] = await Promise.all([
    L.from("test").select("id, title, kind, status, duration_min, opens_at, closes_at, audience").eq("org_id", c.org.id).order("id", { ascending: false }).limit(200),
    L.from("training").select("id, name").eq("org_id", c.org.id).order("id", { ascending: false }).limit(200),
  ]);
  const rows = (tests.data ?? []) as Row[];
  return (
    <div className="space-y-4">
      <PageHeader title="Mock tests" sub="Practice tests with a timer kept by the server. Students never receive the answers until you allow it. Not proctored.">
        {c.isStaff && <Link href="/office/tests/questions" className={btnGhost}>Question bank</Link>}
      </PageHeader>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Test" }, { label: "Kind" }, { label: "For" }, { label: "Minutes", right: true }, { label: "Window" }, { label: "Status" }]}>
            {rows.map((t) => (
              <tr key={t.id}><td className={td}><Link href={`/office/tests/${t.id}`} className={linkCls}>{t.title}</Link></td><td className={td}>{TEST_KIND[t.kind] ?? t.kind}</td>
                <td className={td}>{audienceText(t.audience)}</td><td className={td + " text-right"}>{t.duration_min}</td>
                <td className={td}>{[istShort(t.opens_at), istShort(t.closes_at)].filter(Boolean).join(" to ") || "Any time"}</td>
                <td className={td}><Status tone={t.status === "published" ? "ok" : t.status === "draft" ? "warn" : "off"}>{TEST_STATUS[t.status] ?? t.status}</Status></td></tr>
            ))}
          </Table>
        ) : <Empty>No tests yet.</Empty>}
      </Section>
      {c.isStaff && <Section title="Add a test"><TestForm trainings={(trainings.data ?? []) as { id: number; name: string }[]} /></Section>}
    </div>
  );
}
