import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { todayIST, fmtDate, fmtShort, LEAVE_STATUS_LABEL } from "@/lib/format";
import { APPROVAL_KIND, fmtN } from "@/lib/time";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { decideLeave } from "../actions";
import { decideFix, decideCompOff, decideMany, setDelegate, removeDelegate } from "../time-actions";
import { SelectAll, PendingNote } from "@/components/auto-submit";

export const metadata = { title: "Approvals" };

const TONE = { pending: "warn", approved: "ok", rejected: "bad", cancelled: "off" } as const;

export default async function Approvals() {
  const { db, org, employeeId, isAdmin } = await getCtx();
  const today = todayIST();

  // Everything waiting for this person: the database decides who that is (their
  // team, people whose approver handed over to them, and requests that waited too long).
  const [inbox, recent, types, colleagues, delegates] = await Promise.all([
    db.rpc("approval_inbox", { p_org: org.id }),
    db.from("leave_request").select("id, employee_id, leave_type_id, from_date, to_date, days, status, decision_note")
      .eq("org_id", org.id).neq("status", "pending").order("decided_at", { ascending: false, nullsFirst: false }).limit(15),
    db.from("leave_type").select("id, name").eq("org_id", org.id),
    db.rpc("colleagues", { p_org: org.id }),
    db.from("approver_delegate").select("id, approver_id, delegate_id, from_date, to_date").eq("org_id", org.id).gte("to_date", today).order("from_date"),
  ]);
  const items = inbox.data ?? [];
  if (!isAdmin && !items.length && !employeeId) redirect("/home");
  const names = new Map((colleagues.data ?? []).map((c) => [c.id, c.full_name]));
  const typeName = new Map((types.data ?? []).map((t) => [t.id, t.name]));
  const mine = (delegates.data ?? []).filter((d) => d.approver_id === employeeId);
  const toMe = (delegates.data ?? []).filter((d) => d.delegate_id === employeeId);
  const others = (delegates.data ?? []).filter((d) => d.approver_id !== employeeId && d.delegate_id !== employeeId);

  return (
    <div>
      <PageHeader title="Approvals" sub="Leave, attendance fixes and comp-off waiting for your decision" />

      <div className="mb-4">
        <Section title="Waiting" desc={items.length ? `${items.length} request${items.length === 1 ? "" : "s"}` : undefined} flush>
          {items.length > 1 && (
            <ActionForm id="bulk-decide" action={decideMany} className="flex flex-wrap items-center gap-2 border-b border-cx-line bg-cx-side/40 px-5 py-3">
              <SelectAll form="bulk-decide" label="Select all" />
              <label htmlFor="bulk-note" className="sr-only">Note for the ticked requests</label>
              <input id="bulk-note" name="note" placeholder="Note (optional)" maxLength={500} className={`${inputCls} min-w-0 flex-1 sm:max-w-[260px]`} />
              <button name="decision" value="approve" className={btnPrimary}>Approve ticked</button>
              <button name="decision" value="reject" className={btnGhost}>Decline ticked</button>
              <PendingNote label="Deciding" />
            </ActionForm>
          )}
          {items.length ? (
            <ul className="divide-y divide-cx-line">
              {items.map((r) => {
                const action = r.kind === "leave" ? decideLeave : r.kind === "fix" ? decideFix : decideCompOff;
                const dates = r.from_date === r.to_date ? fmtDate(r.from_date) : `${fmtDate(r.from_date)} to ${fmtDate(r.to_date)}`;
                return (
                  <li key={`${r.kind}-${r.id}`} className="grid gap-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
                    <div className="flex min-w-0 gap-3">
                      {items.length > 1 && (
                        <input type="checkbox" name="item" value={`${r.kind}:${r.id}`} form="bulk-decide" aria-label={`Tick ${r.employee_name}`} className="mt-1 h-4 w-4 shrink-0 accent-cx-text" />
                      )}
                      <div className="min-w-0">
                      <p className="text-[14px] font-medium text-cx-text">{r.employee_name} <span className="font-normal text-cx-faint">{r.employee_code}</span></p>
                      <p className="text-[13.5px] text-cx-text-2">
                        {APPROVAL_KIND[r.kind]}: {r.title}, {dates}{r.days != null && ` (${fmtN(r.days)} day${Number(r.days) === 1 ? "" : "s"})`}
                      </p>
                      <p className="mt-0.5 text-[13px] text-cx-muted">{r.detail}</p>
                      {r.escalated && <p className="mt-0.5 text-[12.5px] text-cx-muted">Waiting since {fmtShort(r.created_at.slice(0, 10))}, so it came to you.</p>}
                      </div>
                    </div>
                    <ActionForm action={action} className="flex flex-wrap items-start gap-2">
                      <input type="hidden" name="id" value={r.id} />
                      <label htmlFor={`note-${r.kind}-${r.id}`} className="sr-only">Note</label>
                      <input id={`note-${r.kind}-${r.id}`} name="note" placeholder="Note (optional)" maxLength={500} className={`${inputCls} min-w-0 flex-1`} />
                      <button name="decision" value="approve" className={btnPrimary}>Approve</button>
                      <button name="decision" value="reject" className={btnGhost}>Decline</button>
                    </ActionForm>
                  </li>
                );
              })}
            </ul>
          ) : <Empty>Nothing is waiting for you.</Empty>}
        </Section>
      </div>

      <div className="mb-4 grid items-start gap-4 lg:grid-cols-2">
        {employeeId && (
          <Section title="While you are away">
            <p className="mb-3 text-[13.5px] text-cx-text-2">Choose someone to approve for your team on the dates you are away. They see the same requests you do, only on those days.</p>
            <ActionForm action={setDelegate} reset className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="dg" className={labelCls}>Who approves</label>
                <select id="dg" name="delegate" required className={inputCls} defaultValue="">
                  <option value="" disabled>Choose</option>
                  {(colleagues.data ?? []).filter((c) => c.id !== employeeId).map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.code})</option>)}
                </select>
              </div>
              <div><label htmlFor="dg-from" className={labelCls}>From</label><input id="dg-from" name="from_date" type="date" required min={today} defaultValue={today} className={inputCls} /></div>
              <div><label htmlFor="dg-to" className={labelCls}>To</label><input id="dg-to" name="to_date" type="date" required min={today} className={inputCls} /></div>
              <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Saving">Hand over</Submit></div>
            </ActionForm>
            {mine.length > 0 && (
              <ul className="mt-4 divide-y divide-cx-line border-t border-cx-line">
                {mine.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 py-2 text-[13.5px]">
                    <span className="text-cx-text-2"><span className="text-cx-text">{names.get(d.delegate_id)}</span> approves {fmtDate(d.from_date)} to {fmtDate(d.to_date)}</span>
                    <ActionForm action={removeDelegate}><input type="hidden" name="id" value={d.id} /><Submit className={btnQuiet}>Take back</Submit></ActionForm>
                  </li>
                ))}
              </ul>
            )}
            {toMe.length > 0 && (
              <p className="mt-4 border-t border-cx-line pt-3 text-[13px] text-cx-muted">
                You approve for {toMe.map((d) => `${names.get(d.approver_id)} (${fmtDate(d.from_date)} to ${fmtDate(d.to_date)})`).join(", ")}.
              </p>
            )}
          </Section>
        )}

        {isAdmin && others.length > 0 && (
          <Section title="Hand-overs in force" flush>
            <ul className="divide-y divide-cx-line">
              {others.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13.5px]">
                  <span className="text-cx-text-2">{names.get(d.approver_id)} to <span className="text-cx-text">{names.get(d.delegate_id)}</span>, {fmtDate(d.from_date)} to {fmtDate(d.to_date)}</span>
                  <ActionForm action={removeDelegate}><input type="hidden" name="id" value={d.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>

      <Section title="Recently decided leave" flush>
        {recent.data?.length ? (
          <Table head={[{ label: "Employee" }, { label: "Leave" }, { label: "Status" }]}>
            {recent.data.map((r) => (
              <tr key={r.id}>
                <td className={td}><span className="text-cx-text">{names.get(r.employee_id) ?? "Employee"}</span></td>
                <td className={td}>{typeName.get(r.leave_type_id)}, {fmtDate(r.from_date)}{r.to_date !== r.from_date && ` to ${fmtDate(r.to_date)}`}</td>
                <td className={td}>
                  <Status tone={TONE[r.status as keyof typeof TONE] ?? "off"}>{LEAVE_STATUS_LABEL[r.status] ?? r.status}</Status>
                  {r.decision_note && <div className="text-[12.5px] text-cx-muted">{r.decision_note}</div>}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No decisions yet.</Empty>}
      </Section>
    </div>
  );
}
