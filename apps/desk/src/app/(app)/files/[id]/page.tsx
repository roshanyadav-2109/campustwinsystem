import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { agentMap } from "@/lib/agents";
import { fmtWhen, fmtDate, PRIORITY_LABEL } from "@/lib/format";
import { ACTION_LABEL, CLOSE_DECISIONS, DECISION_LABEL, FILE_ACTIONS, daysBetween, heldText, type FileView } from "@/lib/eoffice";
import { Section, Table, td, Status, inputCls, labelCls, btnPrimary, btnGhost, btnDanger, linkCls } from "@/components/ui";
import { TASK_STATUS_LABEL } from "@/lib/tasks";
import { ActionForm, Submit } from "@/components/action-form";
import { addNote, addLink, forwardFile, returnFile, decideFile, closeFile, reopenFile, archiveFile } from "../actions";

export const metadata = { title: "File" };
export const dynamic = "force-dynamic";

export default async function FilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await requireSetUp();
  const l = loose(ctx.db);
  const { data, error } = await l.rpc("eo_file_view", { p_file: Number(id) });
  if (error || !data) notFound();
  const v = data as FileView;
  const f = v.file;
  const { data: taskRows } = await l.from("task").select("id, title, status").eq("org_id", ctx.org.id).eq("file_id", f.id).order("id", { ascending: false }).limit(20);
  const fileTasks = (taskRows ?? []) as { id: number; title: string; status: string }[];
  const open = v.moves.find((m) => !m.done_at);
  const days = daysBetween(f.since);
  const overdue = f.status === "open" && days > v.sla_days;
  const [agents, posts] = v.can_act
    ? await Promise.all([agentMap(ctx.db, ctx.org.id), l.from("eo_position").select("id, name, holder_name, holder").eq("org_id", ctx.org.id).eq("active", true).order("name")])
    : [null, { data: [] }];
  const postList = ((posts.data ?? []) as { id: number; name: string; holder_name: string | null; holder: string | null }[]).filter((p) => p.holder && p.holder !== ctx.userId);
  const canArchive = f.status === "closed" && !f.archived_at && (v.is_admin || (ctx.canWork && (f.created_by === ctx.userId)));

  return (
    <div className="space-y-4">
      <Section title={f.file_no} desc={f.subject}
        right={<span className="flex items-center gap-3 text-[13px]">{f.confidential && <span className="text-cx-text-2">Confidential</span>}<Status tone={f.status === "closed" ? "off" : overdue ? "bad" : "ok"}>{f.status === "closed" ? `Closed, ${DECISION_LABEL[f.decision ?? ""] ?? ""}` : overdue ? "Overdue" : "Open"}</Status></span>}>
        <dl className="grid gap-x-8 gap-y-3 text-[13.5px] sm:grid-cols-3">
          <div><dt className="text-cx-muted">Category</dt><dd className="text-cx-text">{f.category ?? "None"}</dd></div>
          <div><dt className="text-cx-muted">Priority</dt><dd className="text-cx-text">{PRIORITY_LABEL[f.priority] ?? f.priority}</dd></div>
          <div><dt className="text-cx-muted">Started</dt><dd className="text-cx-text">{f.created_by_name}, {fmtDate(f.created_at)}</dd></div>
          {f.status === "open" ? (
            <div><dt className="text-cx-muted">With</dt><dd className="text-cx-text">{f.with_name}{f.with_position ? `, ${f.with_position}` : ""} for {heldText(days)}{overdue ? ` (limit ${v.sla_days} days)` : ""}</dd></div>
          ) : (
            <div><dt className="text-cx-muted">Closed</dt><dd className="text-cx-text">{f.closed_by_name}, {fmtDate(f.closed_at)}</dd></div>
          )}
          {open && f.status === "open" && <div><dt className="text-cx-muted">Asked of them</dt><dd className="text-cx-text">{ACTION_LABEL[open.action]}{open.instruction ? `: ${open.instruction}` : ""}</dd></div>}
          {v.ticket && <div><dt className="text-cx-muted">Linked request</dt><dd><Link href={`/tickets/${v.ticket.id}`} className={linkCls}>{v.ticket.ref}: {v.ticket.subject}</Link></dd></div>}
          {f.closing_remarks && <div className="sm:col-span-3"><dt className="text-cx-muted">Closing remarks</dt><dd className="text-cx-text">{f.closing_remarks}</dd></div>}
        </dl>
      </Section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <Section title="Notings" desc="Each noting is signed and cannot be changed or removed.">
            <ol className="space-y-4">
              {v.notes.map((n) => (
                <li key={n.id} className="text-[13.5px]">
                  <p className={`whitespace-pre-wrap ${n.kind === "decision" ? "font-medium text-cx-text" : "text-cx-text-2"}`}>{n.body}</p>
                  <p className="mt-0.5 text-[12.5px] text-cx-muted">{n.author_name}{n.author_position ? `, ${n.author_position}` : ""}, {fmtWhen(n.created_at)}</p>
                </li>
              ))}
              {!v.notes.length && <li className="text-[13.5px] text-cx-muted">No noting yet.</li>}
            </ol>
            {v.can_act && (
              <ActionForm action={addNote} className="mt-5 border-t border-cx-line pt-4">
                <input type="hidden" name="file" value={f.id} />
                <label htmlFor="body" className={labelCls}>Add a noting</label>
                <textarea id="body" name="body" required rows={3} maxLength={4000} className={inputCls} />
                <div className="mt-2"><Submit className={btnGhost}>Sign and add</Submit></div>
              </ActionForm>
            )}
          </Section>

          <Section title="Movement" desc="Every stay of the file, who sent it, what was asked and how long it was held.">
            <Table head={[{ label: "#" }, { label: "With" }, { label: "From" }, { label: "Asked" }, { label: "Received" }, { label: "Held" }, { label: "Outcome" }]}>
              {v.moves.map((m) => {
                const held = daysBetween(m.sent_at, m.done_at);
                return (
                  <tr key={m.id}>
                    <td className={td}>{m.seq}</td>
                    <td className={td}>{m.to_name}{m.to_position ? <span className="block text-[12.5px] text-cx-muted">{m.to_position}</span> : null}</td>
                    <td className={td}>{m.from_name ?? "Started here"}{m.from_position ? <span className="block text-[12.5px] text-cx-muted">{m.from_position}</span> : null}</td>
                    <td className={td}>{ACTION_LABEL[m.action]}{m.instruction ? <span className="block text-[12.5px] text-cx-muted">{m.instruction}</span> : null}</td>
                    <td className={`${td} whitespace-nowrap`}>{fmtWhen(m.sent_at)}</td>
                    <td className={`${td} whitespace-nowrap`}>{m.done_at ? heldText(held) : `${heldText(held)}, still here`}</td>
                    <td className={td}>{m.decision ? DECISION_LABEL[m.decision] : ""}{m.decision_remarks ? <span className="block text-[12.5px] text-cx-muted">{m.decision_remarks}</span> : null}</td>
                  </tr>
                );
              })}
            </Table>
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Correspondence" desc="Links only. Files are kept where your office keeps them.">
            <ul className="space-y-2 text-[13.5px]">
              {v.links.map((k) => (
                <li key={k.id}><a href={k.url} target="_blank" rel="noopener noreferrer" className={linkCls}>{k.title}</a><span className="block text-[12.5px] text-cx-muted">{k.added_by_name}, {fmtDate(k.created_at)}</span></li>
              ))}
              {!v.links.length && <li className="text-cx-muted">No links.</li>}
            </ul>
            {v.can_act && (
              <ActionForm action={addLink} className="mt-4 space-y-2 border-t border-cx-line pt-4">
                <input type="hidden" name="file" value={f.id} />
                <input name="title" placeholder="Title" aria-label="Link title" maxLength={200} className={inputCls} />
                <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Link address <input name="url" type="url" required placeholder="https://" aria-label="Link address" maxLength={1000} className={inputCls} /></label>
                <Submit className={btnGhost}>Add link</Submit>
              </ActionForm>
            )}
          </Section>

          <Section title="Tasks on this file" right={ctx.canWork ? <Link href={`/tasks/new?file=${f.id}`} className={`${linkCls} text-[13px]`}>Add a task</Link> : undefined}>
            <ul className="space-y-1.5 text-[13.5px]">
              {fileTasks.map((t) => <li key={t.id}><Link href={`/tasks/${t.id}`} className={linkCls}>{t.title}</Link><span className="text-cx-muted">, {TASK_STATUS_LABEL[t.status]}</span></li>)}
              {!fileTasks.length && <li className="text-cx-muted">No tasks.</li>}
            </ul>
          </Section>

          {v.can_act && agents && (
            <>
              <Section title="Send on" desc="To a person or to a post. The file leaves your inbox.">
                <ActionForm action={forwardFile} className="space-y-2">
                  <input type="hidden" name="file" value={f.id} />
                  <div><label htmlFor="to" className={labelCls}>Send to</label>
                    <select id="to" name="to" required defaultValue="" className={inputCls}>
                      <option value="" disabled>Choose</option>
                      {postList.length > 0 && <optgroup label="Posts">{postList.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name} ({p.holder_name})</option>)}</optgroup>}
                      <optgroup label="People">{agents.list.filter((a) => a.id !== ctx.userId).map((a) => <option key={a.id} value={`u:${a.id}`}>{a.name}</option>)}</optgroup>
                    </select></div>
                  <div><label htmlFor="action" className={labelCls}>What is needed</label>
                    <select id="action" name="action" defaultValue="approval" className={inputCls}>{FILE_ACTIONS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
                  <div><label htmlFor="instruction" className={labelCls}>Instruction (optional)</label><input id="instruction" name="instruction" maxLength={1000} className={inputCls} /></div>
                  <div><label htmlFor="fnote" className={labelCls}>Noting to add first (optional)</label><textarea id="fnote" name="note" rows={2} maxLength={4000} className={inputCls} /></div>
                  <Submit className={btnPrimary} pending="Sending">Send</Submit>
                </ActionForm>
              </Section>
              <Section title="Decide at this stage" desc="Records your decision. You can then send the file on or close it.">
                {open?.decision ? (
                  <p className="text-[13.5px] text-cx-text-2">You recorded: {DECISION_LABEL[open.decision]}.</p>
                ) : (
                  <ActionForm action={decideFile} className="space-y-2">
                    <input type="hidden" name="file" value={f.id} />
                    <label className="block text-[12.5px] text-cx-muted">Remarks (needed to reject) <textarea name="remarks" required rows={2} maxLength={2000} className={inputCls} /></label>
                    <div className="flex gap-2"><button name="decision" value="approved" formNoValidate className={btnPrimary}>Approve</button><button name="decision" value="rejected" className={btnDanger}>Reject</button></div>
                  </ActionForm>
                )}
                {open?.from_name && (
                  <ActionForm action={returnFile} className="mt-4 space-y-2 border-t border-cx-line pt-4">
                    <input type="hidden" name="file" value={f.id} />
                    <label htmlFor="rr" className={labelCls}>Return to {open.from_name}</label>
                    <textarea id="rr" name="remarks" required rows={2} maxLength={2000} placeholder="Why it is returned" className={inputCls} />
                    <Submit className={btnGhost}>Return</Submit>
                  </ActionForm>
                )}
              </Section>
              <Section title="Close the file">
                <ActionForm action={closeFile} className="space-y-2">
                  <input type="hidden" name="file" value={f.id} />
                  <select name="decision" aria-label="Decision" defaultValue="approved" className={inputCls}>{CLOSE_DECISIONS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
                  <label className="block text-[12.5px] text-cx-muted">Closing remarks <textarea name="remarks" required rows={2} minLength={3} maxLength={2000} placeholder="Closing remarks" aria-label="Closing remarks" className={inputCls} /></label>
                  <Submit className={btnGhost}>Close file</Submit>
                </ActionForm>
              </Section>
            </>
          )}

          {(canArchive || (v.is_admin && f.status === "closed")) && (
            <Section title="Closed file">
              {canArchive && <ActionForm action={archiveFile}><input type="hidden" name="file" value={f.id} /><Submit className={btnGhost}>Archive</Submit></ActionForm>}
              {v.is_admin && f.status === "closed" && (
                <ActionForm action={reopenFile} className={`space-y-2 ${canArchive ? "mt-4 border-t border-cx-line pt-4" : ""}`}>
                  <input type="hidden" name="file" value={f.id} />
                  <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required minLength={3} maxLength={1000} placeholder="Why it is reopened" aria-label="Reason" className={inputCls} /></label>
                  <Submit className={btnGhost}>Reopen</Submit>
                </ActionForm>
              )}
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
