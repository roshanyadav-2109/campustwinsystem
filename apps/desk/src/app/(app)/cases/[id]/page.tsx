import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, fmtWhen } from "@/lib/format";
import { OWNER_LABEL, EVENT_LABEL, CAPACITY, outcomeText, type Stage } from "@/lib/workflow";
import { PageHeader, Section, Status, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { decideStage, supersedeStage, postNote, addMember, removeMember, recuse, legalHold } from "../actions";

export const metadata = { title: "Case" };
export const dynamic = "force-dynamic";

type Msg = { id: number; author_name: string; internal: boolean; formal: boolean; body: string; created_at: string };
type Ev = { id: number; kind: string; decision: string | null; reason: string | null; created_at: string };

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { db, org, userId } = await requireSetUp();
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw);
  const l = loose(db);
  const { data: t } = await l.from("ticket").select("id, ref, number, subject, description, status, confidential, requester_name, committee_id, workflow_id, created_at, legal_hold_at, legal_hold_reason").eq("org_id", org.id).eq("id", id).maybeSingle();
  if (!t) notFound();
  const [{ data: stages }, { data: events }, { data: msgs }, { data: members }, { data: committee }, { data: steps }, { data: people }] = await Promise.all([
    l.from("ticket_stage").select("*").eq("ticket_id", id).order("seq"),
    l.from("case_event").select("id, kind, decision, reason, created_at").eq("ticket_id", id).order("id", { ascending: false }).limit(60),
    l.from("message").select("id, author_name, internal, formal, body, created_at").eq("ticket_id", id).order("created_at"),
    l.rpc("case_members", { p_ticket: id }),
    t.committee_id ? l.from("committee").select("name, quorum").eq("id", t.committee_id).maybeSingle() : Promise.resolve({ data: null }),
    t.workflow_id ? l.from("workflow_step").select("step_key, requires_decision, allowed_outcomes").eq("workflow_id", t.workflow_id) : Promise.resolve({ data: [] }),
    l.rpc("agents", { p_org: org.id }),
  ]);
  const list = (stages ?? []) as Stage[];
  const open = list.find((s) => !s.completed_at);
  const stepInfo = new Map(((steps ?? []) as { step_key: string; requires_decision: boolean; allowed_outcomes: string[] }[]).map((s) => [s.step_key, s]));
  const cur = open ? stepInfo.get(open.step_key) : undefined;
  const team = ((members ?? []) as { user_id: string; email: string; capacity: string; removed_at: string | null }[]).filter((m) => !m.removed_at);
  const mine = team.some((m) => m.user_id === userId);

  return (
    <div>
      <PageHeader title={t.subject} sub={<span>{t.ref ?? `#${t.number}`}{t.confidential ? ", confidential" : ""}{committee ? `, ${committee.name}` : ""}, opened {fmtWhen(t.created_at)}</span>}>
        <a href={`/api/case-file/${id}`} target="_blank" rel="noreferrer" className={btnGhost}>Case file</a>
        <Link href="/cases" className={btnGhost}>All cases</Link>
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <div className="rounded-[10px] border border-cx-line bg-cx-card p-4">
            <p className="text-[12.5px] text-cx-muted">{t.requester_name}</p>
            <p className="mt-1 whitespace-pre-line text-[14px] leading-6 text-cx-text">{t.description}</p>
          </div>

          <Section title="Stages">
            <ol className="space-y-3">
              {list.map((s) => (
                <li key={s.id} className="rounded-md border border-cx-line p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[14px] font-medium text-cx-text">{s.step_name}{s.supersedes ? " (replaces an earlier decision)" : ""}</p>
                    <Status tone={s.superseded_by ? "off" : s.completed_at ? "ok" : s.overdue_at ? "bad" : "warn"}>
                      {s.superseded_by ? "Superseded" : s.completed_at ? "Done" : s.overdue_at ? "Overdue" : "Open"}
                    </Status>
                  </div>
                  <p className="mt-0.5 text-[12.5px] text-cx-muted">
                    {OWNER_LABEL[s.owner_role]}{s.due_at && !s.completed_at ? `, due ${fmtDate(s.due_at)}` : ""}
                    {s.due_at && !s.completed_at && s.rule_verified === false ? ", timeline not verified against the regulation" : ""}
                  </p>
                  {s.decision && (
                    <p className="mt-2 text-[13.5px] text-cx-text-2"><span className="font-medium text-cx-text">{outcomeText(s.decision)}.</span> {s.reasons}
                      <span className="block text-[12px] text-cx-faint">Signed {fmtWhen(s.decided_at)}</span></p>
                  )}
                  {s.decision && !s.superseded_by && stepInfo.get(s.step_key)?.requires_decision && (
                    <details className="mt-2"><summary className="cursor-pointer text-[12.5px] text-cx-link">Supersede this decision</summary>
                      <ActionForm action={supersedeStage} className="mt-2 space-y-2">
                        <input type="hidden" name="stage" value={s.id} />
                        <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">New outcome <input name="outcome" required defaultValue={s.decision} className={inputCls} aria-label="New outcome" /></label>
                        <label className="block text-[12.5px] text-cx-muted">Reasons <textarea name="reasons" required rows={2} placeholder="Reasons for the new decision" className={inputCls} aria-label="Reasons" /></label>
                        <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Why <input name="why" required placeholder="Why the earlier decision is being superseded" className={inputCls} aria-label="Why" /></label>
                        <Submit className={btnGhost}>Sign new decision</Submit>
                      </ActionForm></details>
                  )}
                </li>
              ))}
            </ol>
            {open && (
              <ActionForm action={decideStage} className="mt-4 space-y-3 border-t border-cx-line pt-4">
                <input type="hidden" name="stage" value={open.id} />
                <p className="text-[13.5px] font-medium text-cx-text">{cur?.requires_decision ? "Record the decision" : "Complete this stage"}: {open.step_name}</p>
                {cur?.requires_decision && (
                  <>
                    <div><label className={labelCls} htmlFor="outcome">Outcome</label>
                      <select id="outcome" name="outcome" required className={inputCls}>{cur.allowed_outcomes.map((o) => <option key={o} value={o}>{outcomeText(o)}</option>)}</select></div>
                    <div><label className={labelCls} htmlFor="reasons">Reasons (signed with your name and the time; cannot be edited, only superseded)</label>
                      <textarea id="reasons" name="reasons" required rows={3} className={inputCls} /></div>
                    {open.owner_role === "committee_member" && committee && (
                      <div><label className={labelCls} htmlFor="present">Members present (quorum {committee.quorum})</label>
                        <input id="present" name="present" type="number" min={0} required className={inputCls} /></div>
                    )}
                  </>
                )}
                {open.checklist.length > 0 && (
                  <fieldset className="space-y-1"><legend className={labelCls}>Checklist</legend>
                    {open.checklist.map((c) => <label key={c.key} className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name={`ck_${c.key}`} className="h-4 w-4 accent-cx-text" />{c.label}{c.required ? "" : " (optional)"}</label>)}
                  </fieldset>
                )}
                <Submit className={btnPrimary}>{cur?.requires_decision ? "Sign and record" : "Mark complete"}</Submit>
              </ActionForm>
            )}
          </Section>

          <Section title="Notes and notices" flush>
            <ul className="divide-y divide-cx-line">
              {((msgs ?? []) as Msg[]).map((m) => (
                <li key={m.id} className="px-5 py-3"><p className="text-[12.5px] text-cx-muted">{m.formal ? "Notice to the requester" : m.internal ? "Internal note" : "Message"} by {m.author_name}, {fmtWhen(m.created_at)}</p>
                  <p className="mt-1 whitespace-pre-line text-[14px] text-cx-text">{m.body}</p></li>
              ))}
            </ul>
            <ActionForm action={postNote} reset className="space-y-2 border-t border-cx-line p-5">
              <input type="hidden" name="ticket" value={id} />
              <label className="text-[12.5px] text-cx-muted" htmlFor="body">Note</label>
              <textarea id="body" name="body" required rows={3} placeholder="Write a note for the case team" className={inputCls} />
              <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="formal" className="h-4 w-4 accent-cx-text" />Send as a formal notice the requester can see</label>
              <Submit className={btnGhost}>Add</Submit>
            </ActionForm>
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Case team" desc="Only these people, the committee and (after an appeal) the ombudsperson can open this case.">
            <ul className="space-y-1.5 text-[13.5px] text-cx-text-2">
              {team.map((m) => (
                <li key={m.user_id} className="flex items-center justify-between gap-2"><span className="min-w-0 truncate">{m.email}, {m.capacity.replace("_", " ")}</span>
                  <ActionForm action={removeMember}><input type="hidden" name="ticket" value={id} /><input type="hidden" name="user" value={m.user_id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm></li>
              ))}
              {!team.length && <li className="text-cx-muted">No one is named individually. The committee has access.</li>}
            </ul>
            <ActionForm action={addMember} reset className="mt-3 space-y-2 border-t border-cx-line pt-3">
              <input type="hidden" name="ticket" value={id} />
              <label className={labelCls} htmlFor="user">Name a person (chair or presiding member)</label>
              <select id="user" name="user" required className={inputCls}>{((people ?? []) as { user_id: string; email: string }[]).map((p) => <option key={p.user_id} value={p.user_id}>{p.email}</option>)}</select>
              <select name="capacity" className={inputCls} aria-label="Capacity">{CAPACITY.map((c) => <option key={c} value={c}>{c}</option>)}</select>
              <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required minLength={10} placeholder="Reason (logged)" className={inputCls} aria-label="Reason" /></label>
              <Submit className={btnGhost}>Add to the case</Submit>
            </ActionForm>
            <ActionForm action={legalHold} className="mt-3 space-y-2 border-t border-cx-line pt-3">
              <input type="hidden" name="ticket" value={id} /><input type="hidden" name="on" value={t.legal_hold_at ? "0" : "1"} />
              {t.legal_hold_at && <p className="text-[12.5px] text-cx-text-2">On legal hold since {fmtWhen(t.legal_hold_at)}: {t.legal_hold_reason}. It will not be redacted while on hold.</p>}
              <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason for the legal hold <input name="reason" required minLength={3} placeholder={t.legal_hold_at ? "Why the hold ends (logged)" : "Court case or reason (logged)"} className={inputCls} aria-label="Reason for the legal hold" /></label>
              <Submit className={btnQuiet}>{t.legal_hold_at ? "End the legal hold" : "Put on legal hold (never redacted)"}</Submit>
            </ActionForm>
            <ActionForm action={recuse} className="mt-3 space-y-2 border-t border-cx-line pt-3">
              <input type="hidden" name="ticket" value={id} />
              <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason for stepping back <input name="reason" required minLength={5} placeholder="Conflict of interest, in a few words" className={inputCls} aria-label="Reason for stepping back" /></label>
              <Submit className={btnQuiet}>{mine ? "Step back from this case" : "Declare a conflict and step back"}</Submit>
            </ActionForm>
          </Section>
          <Section title="Case log" flush>
            <ul className="divide-y divide-cx-line text-[13px]">
              {((events ?? []) as Ev[]).map((e) => (
                <li key={e.id} className="px-5 py-2"><p className="text-cx-text">{EVENT_LABEL[e.kind] ?? e.kind}{e.decision ? `: ${outcomeText(e.decision)}` : ""}</p>
                  <p className="text-[12px] text-cx-muted">{fmtWhen(e.created_at)}{e.reason ? `, ${e.reason}` : ""}</p></li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
