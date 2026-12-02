import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { MODE_LABEL, PAIR_LABEL, SESSION_LABEL } from "@/lib/mentor-match";
import { PageHeader, Section, Empty, Status, btnPrimary, btnGhost, btnDanger, btnQuiet, inputCls, labelCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addSession, setSession, saveNote, endPair } from "../actions";

export const metadata = { title: "Mentoring pair" };
type Pair = { pair_id: number; status: string; i_am: string; other_name: string; other_batch: number | null; goals: string | null; started_at: string | null };
type Ses = { id: number; scheduled_at: string; mode: string; minutes: number; status: string };

// One pair: sessions, your own private notes (the other person and the office never read them), and ending the pairing.
export default async function PairPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, org, memberId } = await requireSetUp();
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw) || !memberId) notFound();
  const id = Number(raw); const L = loose(db);
  const { data: pairs } = await L.rpc("mentor_my_pairs", { p_org: org.id });
  const pair = ((pairs ?? []) as Pair[]).find((p) => p.pair_id === id);
  if (!pair) notFound();
  const [ses, notes] = await Promise.all([
    L.from("mentor_session").select("id, scheduled_at, mode, minutes, status").eq("pair_id", id).order("scheduled_at", { ascending: false }),
    L.from("mentor_session_note").select("session_id, body").eq("member_id", memberId),
  ]);
  const sessions = (ses.data ?? []) as Ses[];
  const note = new Map(((notes.data ?? []) as { session_id: number; body: string }[]).map((n) => [n.session_id, n.body]));
  const active = pair.status === "active";
  return (
    <div className="space-y-4">
      <PageHeader title={`${pair.other_name}${pair.other_batch ? ` (${pair.other_batch})` : ""}`} keep sub={<>You are the {pair.i_am} · <Status tone={active ? "ok" : "off"}>{PAIR_LABEL[pair.status] ?? pair.status}</Status></>}>
        <Link href="/mentoring" className={btnGhost}>Back</Link>
      </PageHeader>
      {pair.goals && <Section title="Goals"><p className="whitespace-pre-line text-[14.5px] text-cx-text-2">{pair.goals}</p></Section>}
      <Section title="Sessions" keep desc="Notes are private to you. The other person and the alumni office cannot read them." flush>
        {sessions.length ? <ul className="divide-y divide-cx-line">{sessions.map((s) => (
          <li key={s.id} className="px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[14.5px] text-cx-text">{fmtWhen(s.scheduled_at)} <span className="text-cx-muted">· {MODE_LABEL[s.mode] ?? s.mode} · {s.minutes} min</span></p>
              <div className="flex items-center gap-3"><Status tone={s.status === "done" ? "ok" : s.status === "planned" ? "warn" : "off"}>{SESSION_LABEL[s.status] ?? s.status}</Status>
                {s.status === "planned" && <>
                  <ActionForm action={setSession}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="status" value="done" /><Submit className={btnQuiet} pending="…">Mark done</Submit></ActionForm>
                  <ActionForm action={setSession}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="status" value="cancelled" /><Submit className={btnQuiet} pending="…">Cancel</Submit></ActionForm></>}
              </div>
            </div>
            <ActionForm action={saveNote} className="mt-2 flex items-start gap-2"><input type="hidden" name="id" value={s.id} />
              <textarea name="body" rows={2} maxLength={2000} defaultValue={note.get(s.id) ?? ""} placeholder="Your private note" className={inputCls} /><Submit className={btnGhost} pending="Saving">Save note</Submit></ActionForm>
          </li>))}</ul> : <Empty>No sessions yet.</Empty>}
        {active && (
          <div className="border-t border-cx-line px-5 py-4">
            <ActionForm action={addSession} reset className="grid gap-3 sm:grid-cols-4">
              <input type="hidden" name="pair_id" value={id} />
              <div><label className={labelCls} htmlFor="when">When (India time)</label><input id="when" name="when" type="datetime-local" required className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="mode">How</label><select id="mode" name="mode" className={inputCls}>{Object.entries(MODE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="minutes">Minutes</label><input id="minutes" name="minutes" type="number" min={5} max={480} defaultValue={30} className={inputCls} /></div>
              <div className="self-end"><Submit className={btnPrimary} pending="Adding">Add session</Submit></div>
            </ActionForm>
          </div>
        )}
      </Section>
      {active && (
        <Section title="End this pairing" keep desc="Your feedback is optional and goes to the alumni office only.">
          <ActionForm action={endPair} className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="id" value={id} />
            <div><label className={labelCls} htmlFor="rating">Rating (1 to 5)</label><input id="rating" name="rating" type="number" min={1} max={5} className={inputCls} /></div>
            <div className="sm:col-span-2"><label className={labelCls} htmlFor="feedback">Feedback</label><input id="feedback" name="feedback" maxLength={1500} className={inputCls} /></div>
            <div className="flex gap-2 sm:col-span-3"><button name="completed" value="1" className={btnPrimary}>We finished: mark completed</button><button name="completed" value="0" className={btnDanger}>End early</button></div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
