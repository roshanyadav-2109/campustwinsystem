import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, Status, inputBase, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveTest, linkSlot, assignSlots, markWritten, voidAttempt } from "../actions";
import { TestFields, TEST_STATUS, type OnlineTest } from "../test-fields";

export const dynamic = "force-dynamic";
export const metadata = { title: "Online test" };

type SlotRow = { id: number; title: string; starts_at: string; capacity: number; online_test_id: number | null };
type Res = { attempt_id: number; application_id: number; app_no: string | null; full_name: string; status: string; started_at: string; submitted_at: string | null; auto_score: number | null;
  written: number; max_score: number | null; needs_marking: boolean; tab_switches: number; fullscreen_exits: number; copy_paste: number; end_reason: string | null };
type Written = { id: number; prompt: string; marks: number; answer: string | null; given: number | null };
const STATE: Record<string, string> = { in_progress: "Writing now", submitted: "Handed in", auto_submitted: "Ended by itself", void: "Cancelled" };

export default async function TestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ mark?: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const mark = (await searchParams).mark;
  const db = loose(ctx.db);
  const { data } = await db.from("online_test").select("id, name, instructions, duration_min, sections, shuffle, late_join_min, max_tab_switches, show_score, reschedule_hours, max_moves, status").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  const t = data as OnlineTest | null;
  if (!t) notFound();
  const [{ data: sl }, { data: rs }, { data: qs }, { data: wr }] = await Promise.all([
    db.from("slot").select("id, title, starts_at, capacity, online_test_id").eq("org_id", ctx.org.id).eq("kind", "test").order("starts_at"),
    db.rpc("test_results", { p_org: ctx.org.id, p_test: t.id }),
    ctx.isHead ? db.from("question").select("pool").eq("org_id", ctx.org.id).eq("is_active", true).limit(5000) : Promise.resolve({ data: [] }),
    mark && /^\d{1,18}$/.test(mark) ? db.rpc("attempt_written", { p_org: ctx.org.id, p_attempt: Number(mark) }) : Promise.resolve({ data: null }),
  ]);
  const slots = ((sl ?? []) as SlotRow[]).filter((s) => s.online_test_id === t.id || (s.online_test_id == null && new Date(s.starts_at).getTime() > Date.now()));
  const results = (rs ?? []) as Res[];
  const pools = [...new Set(((qs ?? []) as { pool: string }[]).map((q) => q.pool))].sort();
  const written = (wr ?? null) as Written[] | null;
  const pct = (r: Res) => (r.max_score ? Math.round((100 * Math.max(0, Number(r.auto_score ?? 0) + Number(r.written))) / Number(r.max_score)) : null);
  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title={t.name} sub={`${TEST_STATUS[t.status] ?? t.status} · ${t.duration_min} minutes · ${t.sections.reduce((a, s) => a + s.count, 0)} questions`}>
        <Link href="/selection/tests" className={btnGhost}>All online tests</Link>
      </PageHeader>
      <Section title="Slots that run this test" desc="Applicants book one of these in the portal, or give everyone without a slot the earliest one with places." flush>
        {slots.length ? (
          <ul className="divide-y divide-cx-line">
            {slots.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div><Link href={`/selection/slots/${s.id}`} className={linkCls}>{s.title}</Link><span className="ml-2 text-[13px] text-cx-muted">{fmtWhen(s.starts_at)} · {s.capacity} places</span></div>
                {ctx.isHead && (
                  <ActionForm action={linkSlot}>
                    <input type="hidden" name="slot" value={s.id} /><input type="hidden" name="test" value={t.id} /><input type="hidden" name="on" value={s.online_test_id === t.id ? "0" : "1"} />
                    <Submit className={s.online_test_id === t.id ? btnPrimary : btnGhost} pending="Saving">{s.online_test_id === t.id ? "Runs this test" : "Use for this test"}</Submit>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty>No test slots yet. Add slots of kind Test in Tests and interviews.</Empty>}
        {ctx.isHead && (
          <div className="border-t border-cx-line px-5 py-3">
            <ActionForm action={assignSlots}><input type="hidden" name="test" value={t.id} /><Submit className={btnGhost} pending="Assigning">Give a slot to everyone who has none</Submit></ActionForm>
          </div>
        )}
      </Section>
      <Section title="Results" desc="Objective questions are marked at once. Written answers wait for marks. Tab switches and leaving full screen are counted, not judged." flush>
        {results.length ? (
          <Table head={[{ label: "Applicant" }, { label: "State" }, { label: "Score", right: true }, { label: "Tab switches", right: true }, { label: "Full screen left", right: true }, { label: "" }]}>
            {results.map((r) => (
              <tr key={r.attempt_id} className="align-top">
                <td className={td}><Link href={`/applications/${r.application_id}`} className={linkCls}>{r.full_name}</Link><span className="block text-[12px] text-cx-muted">{r.app_no} · started {fmtWhen(r.started_at)}</span></td>
                <td className={td}><Status tone={r.status === "void" ? "bad" : r.needs_marking ? "warn" : r.status === "in_progress" ? "off" : "ok"}>{r.needs_marking ? "Written answers to mark" : STATE[r.status] ?? r.status}</Status>
                  {r.end_reason && <span className="block text-[12px] text-cx-muted">{r.end_reason}</span>}</td>
                <td className={`${td} text-right tabular-nums`}>{r.max_score ? `${Math.max(0, Number(r.auto_score ?? 0) + Number(r.written))} / ${r.max_score}` : ""}{pct(r) != null && <span className="block text-[12px] text-cx-muted">{pct(r)}%</span>}</td>
                <td className={`${td} text-right tabular-nums`}>{r.tab_switches}</td>
                <td className={`${td} text-right tabular-nums`}>{r.fullscreen_exits}{r.copy_paste ? <span className="block text-[12px] text-cx-muted">{r.copy_paste} copy/paste</span> : null}</td>
                <td className={`${td} text-right`}>
                  {r.status !== "in_progress" && r.status !== "void" && <Link href={`/selection/tests/${t.id}?mark=${r.attempt_id}`} className={linkCls}>Mark written</Link>}
                  {ctx.isHead && r.status !== "void" && (
                    <details className="mt-1 text-left"><summary className={`${btnQuiet} cursor-pointer list-none`}>Cancel result</summary>
                      <ActionForm action={voidAttempt} className="mt-2 flex gap-2"><input type="hidden" name="attempt" value={r.attempt_id} /><input type="hidden" name="test" value={t.id} />
                        <input name="reason" placeholder="Why" className={`${inputBase} w-40`} /><Submit className={btnGhost} pending="Saving">Cancel</Submit></ActionForm>
                    </details>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nobody has taken this test yet.</Empty>}
      </Section>
      {written && (
        <Section title="Mark written answers">
          {written.length ? (
            <ActionForm action={markWritten} className="space-y-4">
              <input type="hidden" name="attempt" value={mark} /><input type="hidden" name="test" value={t.id} />
              {written.map((w) => (
                <div key={w.id}>
                  <p className="text-[13.5px] font-medium text-cx-text">{w.prompt}</p>
                  <p className="mt-1 whitespace-pre-wrap rounded-md border border-cx-line bg-cx-raised px-3 py-2 text-[13.5px] text-cx-text-2">{w.answer || "No answer"}</p>
                  <label className="mt-1 flex items-center gap-2 text-[13px] text-cx-muted">Marks (out of {w.marks}) <input name={`m_${w.id}`} inputMode="decimal" defaultValue={w.given ?? ""} className={`${inputBase} w-24`} /></label>
                </div>
              ))}
              <Submit className={btnPrimary} pending="Saving">Save marks</Submit>
            </ActionForm>
          ) : <p className="text-[13.5px] text-cx-muted">This paper has no written answers.</p>}
        </Section>
      )}
      {ctx.isHead && (
        <Section title="Settings">
          <ActionForm action={saveTest} className="space-y-3"><TestFields t={t} pools={pools} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
        </Section>
      )}
    </div>
  );
}
