import Link from "next/link";
import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import { istShort } from "@/lib/drive";
import { TEST_KIND } from "@/lib/tests";
import { PageHeader, Section, Empty, Status, linkCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { startTest } from "./actions";

export const metadata = { title: "Mock tests" };
export const dynamic = "force-dynamic";

type T = { id: number; title: string; kind: string; description: string | null; duration_min: number; opens_at: string | null; closes_at: string | null; questions: number;
  max_attempts: number; attempts: number; open_attempt: number | null; best_score: number | null; max_score: number | null; can_start: boolean; why_not: string | null };
type A = { id: number; test_id: number; attempt_no: number; status: string; score: number | null; max_score: number | null };

export default async function StudentTests() {
  const c = await requireStudent();
  const L = loose(c.db);
  const [tests, attempts] = await Promise.all([
    L.rpc("my_tests", { p_org: c.org.id }),
    L.from("test_attempt").select("id, test_id, attempt_no, status, score, max_score").eq("org_id", c.org.id).eq("student_id", c.studentId).neq("status", "in_progress").order("id", { ascending: false }).limit(200),
  ]);
  const rows = (tests.data ?? []) as T[];
  const done = (attempts.data ?? []) as A[];
  return (
    <div className="max-w-[900px] space-y-4">
      <PageHeader title="Mock tests" sub="Practice tests from your placement office. The timer runs on the server: once you start, it keeps running even if you close the page." />
      <Section flush>
        {rows.length ? (
          <ul className="divide-y divide-cx-line">
            {rows.map((t) => (
              <li key={t.id} className="px-5 py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[14px] font-medium text-cx-text">{t.title}</p>
                    <p className="text-[12.5px] text-cx-muted">{TEST_KIND[t.kind] ?? t.kind} · {t.questions} questions · {t.duration_min} minutes{t.closes_at ? ` · closes ${istShort(t.closes_at)}` : ""} · {t.attempts} of {t.max_attempts} attempts used</p>
                    {t.description && <p className="mt-1 text-[13px] text-cx-text-2">{t.description}</p>}
                    {t.best_score != null && <p className="mt-1 text-[13px]">Best score: {t.best_score} / {t.max_score}</p>}
                  </div>
                  {t.open_attempt ? <Link href={`/s/tests/take/${t.open_attempt}`} className={btnPrimary}>Continue</Link>
                    : t.can_start ? <ActionForm action={startTest}><input type="hidden" name="test" value={t.id} /><Submit className={btnPrimary} pending="Starting">Start</Submit></ActionForm>
                    : <Status tone="off">{t.why_not ?? "Closed"}</Status>}
                </div>
                {done.filter((a) => a.test_id === t.id).length > 0 && (
                  <p className="mt-1 text-[13px]">{done.filter((a) => a.test_id === t.id).map((a) => <Link key={a.id} href={`/s/tests/result/${a.id}`} className={linkCls + " mr-3"}>Try {a.attempt_no}: {a.score ?? 0} / {a.max_score ?? 0}</Link>)}</p>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty>No tests for you right now.</Empty>}
      </Section>
    </div>
  );
}
