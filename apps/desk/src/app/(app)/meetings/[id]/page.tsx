import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, fmtWhen } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/statute";
import { TASK_STATUS_LABEL, TASK_STATUS_TONE } from "@/lib/tasks";
import { PageHeader, Section, Status, inputCls, labelCls, btnGhost, btnPrimary, btnQuiet, btnDanger, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { meetingState, timeText, today, type MeetingView } from "@/lib/meetings";
import { saveMeeting, cancelMeeting, addItem, moveItem, removeItem, saveAttendance, saveMinute, approveMinutes, addCorrection, addAction, removeAction } from "../actions";

export const metadata = { title: "Meeting" };
export const dynamic = "force-dynamic";

export default async function MeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await requireSetUp();
  const { data, error } = await loose(ctx.db).rpc("meeting_view", { p_meeting: Number(id) });
  if (error || !data) notFound();
  const v = data as MeetingView;
  const m = v.meeting;
  const state = meetingState({ cancelled: !!m.cancelled_at, approved: !!m.approved_at, recorded: !!m.attendance_at, held_on: m.held_on });
  const open = v.can_manage && !m.approved_at && !m.cancelled_at;
  const present = v.people.filter((p) => p.present).length;
  const started = m.held_on <= today();
  const hidden = <input type="hidden" name="meeting" value={m.id} />;

  return (
    <div>
      <PageHeader title={m.title} sub={v.committee.name}>
        <a href={`/api/meeting/${m.id}?doc=agenda`} target="_blank" rel="noopener" className={btnGhost}>Print agenda</a>
        <a href={`/api/meeting/${m.id}?doc=minutes`} target="_blank" rel="noopener" className={btnGhost}>Print minutes</a>
      </PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <Section>
            <dl className="grid gap-x-8 gap-y-3 text-[13.5px] sm:grid-cols-3">
              <div><dt className="text-cx-muted">Date</dt><dd className="text-cx-text">{fmtDate(m.held_on)}</dd></div>
              <div><dt className="text-cx-muted">Time</dt><dd className="text-cx-text">{timeText(m.starts_at)}</dd></div>
              <div><dt className="text-cx-muted">Status</dt><dd><Status tone={state.tone}>{state.label}</Status></dd></div>
              {m.place && <div><dt className="text-cx-muted">Place</dt><dd className="text-cx-text">{m.place}</dd></div>}
              {m.link && <div><dt className="text-cx-muted">Online</dt><dd><a href={m.link} target="_blank" rel="noopener noreferrer" className={linkCls}>Join</a></dd></div>}
              {m.confidential && <div><dt className="text-cx-muted">Seen by</dt><dd className="text-cx-text">Committee members only</dd></div>}
              {m.approved_at && <div><dt className="text-cx-muted">Approved</dt><dd className="text-cx-text">{m.approved_by_name}, {fmtWhen(m.approved_at)}</dd></div>}
              {m.cancel_reason && <div className="sm:col-span-3"><dt className="text-cx-muted">Why cancelled</dt><dd className="text-cx-text">{m.cancel_reason}</dd></div>}
            </dl>
          </Section>

          {v.items.map((i, n) => (
            <Section key={i.id} title={`${n + 1}. ${i.title}`} right={open ? (
              <>
                {n > 0 && <ActionForm action={moveItem}><input type="hidden" name="item" value={i.id} /><input type="hidden" name="by" value="up" /><Submit className={btnQuiet}>Up</Submit></ActionForm>}
                {n < v.items.length - 1 && <ActionForm action={moveItem}><input type="hidden" name="item" value={i.id} /><input type="hidden" name="by" value="down" /><Submit className={btnQuiet}>Down</Submit></ActionForm>}
                {!i.minutes && !i.decision && !i.actions.length && <ActionForm action={removeItem}><input type="hidden" name="item" value={i.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm>}
              </>
            ) : undefined}>
              {open ? (
                <ActionForm action={saveMinute} className="space-y-3">
                  <input type="hidden" name="item" value={i.id} />
                  <div><label htmlFor={`mi${i.id}`} className={labelCls}>Minutes</label><textarea id={`mi${i.id}`} name="minutes" rows={3} maxLength={8000} defaultValue={i.minutes ?? ""} className={inputCls} /></div>
                  <div><label htmlFor={`de${i.id}`} className={labelCls}>Decision</label><textarea id={`de${i.id}`} name="decision" rows={2} maxLength={2000} defaultValue={i.decision ?? ""} className={inputCls} /></div>
                  <Submit className={btnGhost}>Save</Submit>
                </ActionForm>
              ) : (
                <div className="space-y-2 text-[13.5px]">
                  {i.minutes && <p className="whitespace-pre-wrap text-cx-text-2">{i.minutes}</p>}
                  {i.decision && <div><p className="text-cx-muted">Decision</p><p className="whitespace-pre-wrap text-cx-text">{i.decision}</p></div>}
                  {!i.minutes && !i.decision && <p className="text-cx-muted">No minutes yet.</p>}
                </div>
              )}

              {!!i.actions.length && (
                <ul className="mt-4 space-y-2">
                  {i.actions.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13.5px]">
                      <Link href={`/tasks/${a.id}`} className={`${linkCls} min-w-0 flex-1 truncate`}>{a.title}</Link>
                      <span className="text-cx-text-2">{a.who}</span>
                      <span className="whitespace-nowrap text-cx-text-2">{fmtDate(a.due_date)}</span>
                      <Status tone={TASK_STATUS_TONE[a.status] ?? "off"}>{TASK_STATUS_LABEL[a.status] ?? a.status}</Status>
                      {open && <ActionForm action={removeAction}><input type="hidden" name="task" value={a.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm>}
                    </li>
                  ))}
                </ul>
              )}
              {open && (
                <details className="mt-4">
                  <summary className="cursor-pointer text-[13px] text-cx-link">Add an action</summary>
                  <ActionForm action={addAction} className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem_10rem_auto] sm:items-end">
                    <input type="hidden" name="item" value={i.id} />
                    <div><label htmlFor={`at${i.id}`} className={labelCls}>Action</label><input id={`at${i.id}`} name="title" required maxLength={200} className={inputCls} /></div>
                    <div><label htmlFor={`au${i.id}`} className={labelCls}>Person</label>
                      <select id={`au${i.id}`} name="user" required defaultValue="" className={inputCls}><option value="" disabled>Choose</option>{v.assignable.map((p) => <option key={p.user_id} value={p.user_id}>{p.name}</option>)}</select></div>
                    <div><label htmlFor={`ad${i.id}`} className={labelCls}>Due date</label><input id={`ad${i.id}`} name="due_date" type="date" required min={m.held_on} className={inputCls} /></div>
                    <Submit className={btnGhost}>Add</Submit>
                  </ActionForm>
                </details>
              )}
            </Section>
          ))}

          {open && (
            <Section title="Add an agenda item">
              <ActionForm action={addItem} className="flex flex-wrap items-end gap-2">
                {hidden}
                <div className="min-w-0 flex-1"><label htmlFor="ni" className={labelCls}>Item</label><input id="ni" name="title" required maxLength={300} className={inputCls} /></div>
                <Submit className={btnGhost}>Add</Submit>
              </ActionForm>
            </Section>
          )}

          {m.approved_at && (
            <Section title="Corrections">
              {v.corrections.length ? (
                <ul className="space-y-3">
                  {v.corrections.map((c, k) => {
                    const n = v.items.findIndex((i) => i.id === c.item_id);
                    return <li key={k} className="text-[13.5px]"><p className="whitespace-pre-wrap text-cx-text-2">{n >= 0 ? `Item ${n + 1}: ` : ""}{c.body}</p><p className="text-[12.5px] text-cx-muted">{c.by}, {fmtWhen(c.at)}</p></li>;
                  })}
                </ul>
              ) : <p className="text-[13.5px] text-cx-muted">No corrections.</p>}
              {v.can_manage && (
                <ActionForm action={addCorrection} className="mt-4 space-y-2">
                  {hidden}
                  <div><label htmlFor="ci" className={labelCls}>About</label>
                    <select id="ci" name="item" defaultValue="" className={inputCls}><option value="">The whole meeting</option>{v.items.map((i, n) => <option key={i.id} value={i.id}>{n + 1}. {i.title}</option>)}</select></div>
                  <div><label htmlFor="cb" className={labelCls}>Correction</label><textarea id="cb" name="body" required minLength={5} maxLength={4000} rows={2} className={inputCls} /></div>
                  <Submit className={btnGhost}>Record correction</Submit>
                </ActionForm>
              )}
            </Section>
          )}
        </div>

        <div className="space-y-4">
          <Section title="Attendance" desc={m.attendance_at ? `${present} present, ${m.quorum} needed` : `${m.quorum} needed`}>
            {m.attendance_at && <p className="mb-3"><Status tone={present >= m.quorum ? "ok" : "bad"}>{present >= m.quorum ? "Enough members were present" : "Not enough members were present"}</Status></p>}
            <ActionForm action={saveAttendance} className="space-y-2">
              {hidden}
              {v.people.map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-[13.5px]">
                  {open && started ? <input type="checkbox" name="present" value={p.id} defaultChecked={p.present} className="h-4 w-4 accent-cx-text" /> : m.attendance_at ? <Status tone={p.present ? "ok" : "bad"}>{p.present ? "Present" : "Absent"}</Status> : null}
                  <span className="min-w-0 flex-1 truncate text-cx-text">{p.name}</span>
                  <span className="text-cx-muted">{ROLE_LABEL[p.role] ?? p.role}</span>
                </label>
              ))}
              {!v.people.length && <p className="text-[13.5px] text-cx-muted">This committee has no members.</p>}
              {open && started && !!v.people.length && <Submit className={btnGhost}>Save attendance</Submit>}
            </ActionForm>
          </Section>

          {v.can_approve && !m.approved_at && !m.cancelled_at && m.attendance_at && (
            <Section title="Approve the minutes" desc="After this nothing can be changed. Corrections are added below.">
              <ActionForm action={approveMinutes}>{hidden}<Submit className={btnPrimary} pending="Approving">Approve and lock</Submit></ActionForm>
            </Section>
          )}

          {open && (
            <Section title="Change the meeting">
              <ActionForm action={saveMeeting} className="space-y-3">
                {hidden}
                <div><label htmlFor="title" className={labelCls}>Title</label><input id="title" name="title" required maxLength={200} defaultValue={m.title} className={inputCls} /></div>
                <div><label htmlFor="held_on" className={labelCls}>Date</label><input id="held_on" name="held_on" type="date" required defaultValue={m.held_on} className={inputCls} /></div>
                <div><label htmlFor="starts_at" className={labelCls}>Time</label><input id="starts_at" name="starts_at" type="time" required defaultValue={timeText(m.starts_at)} className={inputCls} /></div>
                <div><label htmlFor="place" className={labelCls}>Place</label><input id="place" name="place" maxLength={200} defaultValue={m.place ?? ""} className={inputCls} /></div>
                <div><label htmlFor="link" className={labelCls}>Online link</label><input id="link" name="link" type="url" maxLength={500} defaultValue={m.link ?? ""} className={inputCls} /></div>
                <Submit className={btnGhost}>Save</Submit>
              </ActionForm>
              {!m.attendance_at && (
                <ActionForm action={cancelMeeting} className="mt-4 space-y-2">
                  {hidden}
                  <div><label htmlFor="reason" className={labelCls}>Reason for cancelling</label><input id="reason" name="reason" required minLength={3} maxLength={500} className={inputCls} /></div>
                  <Submit className={btnDanger}>Cancel meeting</Submit>
                </ActionForm>
              )}
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
