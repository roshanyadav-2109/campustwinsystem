import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, Status, Meter, inputBase, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Panel } from "@/components/panel";
import { Student } from "@/components/people";
import { saveTest, linkSlot, assignSlots, markWritten, voidAttempt } from "../actions";
import { TestFields, TEST_STATUS, type OnlineTest } from "../test-fields";
import { onPhone } from "@/phone/on-phone";
import { PhoneTest } from "@/phone/selection/test";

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
  const slots = ((sl ?? []) as SlotRow[]).filter((s) => s.online_test_id === t.id || s.online_test_id == null);
  const results = (rs ?? []) as Res[];
  const pools = [...new Set(((qs ?? []) as { pool: string }[]).map((q) => q.pool))].sort();
  const written = (wr ?? null) as Written[] | null;
  const score = (r: Res) => Math.max(0, Number(r.auto_score ?? 0) + Number(r.written));
  const state = (r: Res) => <Status tone={r.status === "void" ? "bad" : r.needs_marking ? "warn" : r.status === "in_progress" ? "off" : "ok"}>{r.needs_marking ? "To mark" : STATE[r.status] ?? r.status}</Status>;
  const marking = written && (
          <Section title="Mark written answers" className="max-w-[760px]">
            {written.length ? (
              <ActionForm action={markWritten} className="space-y-5">
                <input type="hidden" name="attempt" value={mark} /><input type="hidden" name="test" value={t.id} />
                {written.map((w) => (
                  <div key={w.id}>
                    <p className="text-[13.5px] font-medium text-cx-text">{w.prompt}</p>
                    <p className="mt-1.5 whitespace-pre-wrap rounded-lg bg-[#f6f7fb] px-3.5 py-2.5 text-[13.5px] text-cx-text-2">{w.answer || "No answer"}</p>
                    <label className="mt-2 flex items-center gap-2 text-[13px] text-cx-text-2"><input name={`m_${w.id}`} inputMode="decimal" defaultValue={w.given ?? ""} className={`${inputBase} w-20`} /> out of {w.marks}</label>
                  </div>
                ))}
                <Submit className={btnPrimary} pending="Saving">Save marks</Submit>
              </ActionForm>
            ) : <p className="text-[13.5px] text-cx-muted">No written answers in this paper</p>}
          </Section>
        );
  const actions = (r: Res) => (
    <>
                      {r.status !== "in_progress" && r.status !== "void" && <Link href={`/selection/tests/${t.id}?mark=${r.attempt_id}`} className={linkCls}>Mark</Link>}
                      {ctx.isHead && r.status !== "void" && (
                        <Panel button="Cancel result" title={`Cancel result of ${r.full_name}`} className={btnQuiet}>
                          <ActionForm action={voidAttempt} className="space-y-3"><input type="hidden" name="attempt" value={r.attempt_id} /><input type="hidden" name="test" value={t.id} />
                            <div><label htmlFor={`why-${r.attempt_id}`} className={labelCls}>Why</label><input id={`why-${r.attempt_id}`} name="reason" className={inputCls} /></div><Submit className={btnPrimary} pending="Saving">Cancel result</Submit></ActionForm>
                        </Panel>
                      )}
                        </>
  );
  const link = (sl: SlotRow) => ctx.isHead && (
                    <ActionForm action={linkSlot}>
                      <input type="hidden" name="slot" value={sl.id} /><input type="hidden" name="test" value={t.id} /><input type="hidden" name="on" value={sl.online_test_id === t.id ? "0" : "1"} />
                      <Submit className={sl.online_test_id === t.id ? btnQuiet : btnGhost} pending="Saving">{sl.online_test_id === t.id ? "Remove" : "Use for this test"}</Submit>
                    </ActionForm>
  );
  const assign = ctx.isHead && <ActionForm action={assignSlots}><input type="hidden" name="test" value={t.id} /><Submit className={btnGhost} pending="Assigning">Give a slot to all without one</Submit></ActionForm>;
  const noSlots = <Empty action={<Link href="/selection/slots" className={btnGhost}>Add a test slot</Link>}>No test slots yet</Empty>;
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title={t.name} sub={`${t.duration_min} minutes, ${t.sections.reduce((a, s) => a + s.count, 0)} questions`} back={{ href: "/selection/tests", label: "All online tests" }}>
        <Chip tone={t.status === "ready" ? "ok" : t.status === "draft" ? "warn" : "off"}>{TEST_STATUS[t.status] ?? t.status}</Chip>
        {ctx.isHead && (
          <Panel button="Settings" title="Test settings" wide>
            <ActionForm action={saveTest} className="space-y-3"><TestFields t={t} pools={pools} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
          </Panel>
        )}
      </PageHeader>
      {phone ? <PhoneTest testId={t.id} marking={marking} results={results} score={score} state={state} actions={actions} slots={slots} link={link} assign={assign} noSlots={noSlots} /> : <div className="space-y-4">
        {marking}
        <Section title="Results" flush>
          {results.length ? (
            <Table head={[{ label: "Applicant" }, { label: "State", hide: true }, { label: "Score", width: "150px" }, { label: "Tab switches", right: true, hide: true }, { label: "Left full screen", right: true, hide: true }, { label: "", right: true }]}>
              {results.map((r) => (
                <tr key={r.attempt_id}>
                  <td className={td}><Student href={`/applications/${r.application_id}`} name={r.full_name} small={fmtWhen(r.started_at)} /><span className="mt-1.5 block md:hidden">{state(r)}</span></td>
                  <td className={tdHide}>{state(r)}{r.end_reason && <span className="mt-1 block text-[12px] text-cx-muted">{r.end_reason}</span>}</td>
                  <td className={td}>{r.max_score ? <Meter value={score(r)} of={Number(r.max_score)} /> : null}</td>
                  <td className={`${tdHide} text-right tabular-nums`}>{r.tab_switches}</td>
                  <td className={`${tdHide} text-right tabular-nums`}>{r.fullscreen_exits}{r.copy_paste ? <span className="block text-[12px] text-cx-muted">{r.copy_paste} copy or paste</span> : null}</td>
                  <td className={`${td} text-right`}>
                    <div className="flex flex-col items-end gap-1.5">{actions(r)}</div>
                  </td>
                </tr>
              ))}
            </Table>
          ) : <Empty>Nobody has taken this test yet</Empty>}
        </Section>
        <Section title="Slots that run this test" flush right={assign || undefined}>
          {slots.length ? (
            <ul className="divide-y divide-cx-line">
              {slots.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3 text-[13.5px]">
                  <Link href={`/selection/slots/${s.id}`} className={`${linkCls} min-w-[180px] flex-1`}>{s.title}</Link>
                  <span className="text-cx-text-2">{fmtWhen(s.starts_at)}</span>
                  <span className="text-cx-text-2">{s.capacity} places</span>
                  {s.online_test_id === t.id && <Chip tone="ok">Runs this test</Chip>}
                  {link(s)}
                </li>
              ))}
            </ul>
          ) : noSlots}
        </Section>
      </div>}
    </div>
  );
}
