import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { lookups } from "@/lib/queue";
import { storageReady } from "@/lib/r2";
import { fmtSize } from "@/lib/attachments";
import { fmtWhen, dueText, STATUS_LABEL, STATUS_TONE, KIND_LABEL, DONE } from "@/lib/format";
import { PageHeader, Section, inputCls, labelCls, btnGhost, btnPrimary, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ReplyBox } from "@/components/reply-box";
import { replyRequest, saveFields, assignRequest, claimRequest, runMacro, mergeRequest, linkRequest, watchRequest, presignAgent, quickStatus } from "../actions";
import { isView } from "@/lib/views";
import { RefPicker } from "@/components/queue-tools";
import { DetailsForm } from "@/components/import/details-form";
import { saveCanned } from "../../settings/config-actions";

export const metadata = { title: "Request" };
type Att = { id: number; message_id: number | null; name: string; size: number };
type Msg = { id: number; ticket_id: number; author_kind: string; author_name: string; body: string; internal: boolean; formal: boolean; via: string; created_at: string };
type Ev = { id: number; kind: string; actor_user: string | null; data: Record<string, unknown>; reason: string | null; created_at: string };

function Files({ list }: { list: Att[] }) {
  if (!list.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2">{list.map((f) => <li key={f.id}><a href={`/api/files/${f.id}`} className="inline-flex items-center gap-1.5 rounded-md border border-cx-line-strong bg-cx-card px-2 py-1 text-[12.5px] text-cx-link hover:underline">{f.name} <span className="text-cx-faint">{fmtSize(f.size)}</span></a></li>)}</ul>
  );
}

export default async function TicketPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const ctx = await requireSetUp();
  const { id: raw } = await params;
  const fromRaw = (await searchParams).from;
  const from = isView(fromRaw) ? fromRaw : "mine";
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw);
  const db = loose(ctx.db);
  const { data: t, error } = await db.from("ticket").select("*").eq("org_id", ctx.org.id).eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load this request: " + error.message);
  if (!t) notFound();
  // a person with the right to this ticket may be reading a confidential case: the reading is logged
  if (t.confidential) await db.rpc("access_event", { p_org: ctx.org.id, p_action: "view", p_entity: "ticket", p_entity_id: String(id), p_label: t.ref });

  const [lk, msgs, evs, atts, links, watch, canned, macros, cats, merged, formFields, grvRow, earlier] = await Promise.all([
    lookups(ctx),
    db.from("message").select("id, ticket_id, author_kind, author_name, body, internal, formal, via, created_at").in("ticket_id", [id]).order("id"),
    db.from("ticket_event").select("id, kind, actor_user, data, reason, created_at").eq("ticket_id", id).order("id"),
    db.from("attachment").select("id, message_id, name, size").eq("ticket_id", id).order("id"),
    db.from("ticket_link").select("a_id, b_id").or(`a_id.eq.${id},b_id.eq.${id}`),
    db.from("ticket_watcher").select("user_id").eq("ticket_id", id).eq("user_id", ctx.userId),
    db.from("canned").select("id, name, body").eq("org_id", ctx.org.id).eq("active", true).order("name"),
    db.from("macro").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name"),
    db.from("category").select("id, name, active").eq("org_id", ctx.org.id).order("name"),
    db.from("ticket").select("id, ref, subject").eq("merged_into", id),
    t.type_id ? db.from("ticket_type").select("form_id").eq("org_id", ctx.org.id).eq("id", t.type_id).maybeSingle().then(async (r: { data: { form_id: number | null } | null }) => r.data?.form_id ? (await db.from("form_field").select("key, label").eq("form_id", r.data.form_id).order("sort")).data : []) : Promise.resolve([]),
    // grievances (0905): the level it has reached and when it moves up
    t.kind === "grievance" ? db.from("grievance_case").select("level, stage_due, paused_at, overdue_at, filed_by").eq("ticket_id", id).maybeSingle() : Promise.resolve({ data: null }),
    // columns of an earlier software's file that have no field of their own (1158)
    db.from("ticket_detail").select("id, heading, value").eq("org_id", ctx.org.id).eq("ticket_id", id).order("id"),
  ]);
  const kept = (earlier.data ?? []) as { id: number; heading: string; value: string }[];
  const grv = (grvRow as { data: { level: number; stage_due: string | null; paused_at: string | null; overdue_at: string | null; filed_by: string } | null }).data;
  const messages = (msgs.data ?? []) as Msg[];
  const events = ((evs.data ?? []) as Ev[]).filter((e) => !["created"].includes(e.kind));
  const files = (atts.data ?? []) as Att[];
  const linked = new Set<number>(((links.data ?? []) as { a_id: number; b_id: number }[]).map((l) => (l.a_id === id ? l.b_id : l.a_id)));
  const { data: linkRows } = linked.size ? await db.from("ticket").select("id, ref, subject").in("id", [...linked]) : { data: [] };
  const done = DONE.includes(t.status);
  const reply = dueText(t.respond_due ?? t.respond_by, done || !!t.first_response_at);
  const resolve = dueText(t.resolve_due ?? t.resolve_by, done);
  const watching = (watch.data ?? []).length > 0;
  const lead = ctx.isLead;
  const mine = t.assignee_id === ctx.userId;
  const first = (t.requester_name as string).split(" ")[0];
  const agentName = ctx.email ? ctx.email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Help desk";
  const fill = (s: string) => s.replaceAll("{requester}", t.requester_name).replaceAll("{number}", t.ref).replaceAll("{agent}", agentName).replaceAll("{org}", ctx.org.name);
  const cannedList = ((canned.data ?? []) as { id: number; name: string; body: string }[]).map((c) => ({ ...c, body: fill(c.body) }));
  const labels = new Map(((formFields ?? []) as { key: string; label: string }[]).map((f) => [f.key, f.label]));
  const answers = Object.entries((t.answers ?? {}) as Record<string, unknown>);
  const fileList = (mid: number | null) => files.filter((f) => f.message_id === mid);

  // one timeline: messages and changes in order
  type Item = { at: string; key: string; node: React.ReactNode };
  const items: Item[] = [
    ...messages.map((m) => ({ at: m.created_at, key: `m${m.id}`, node: (
      <div className={`rounded-[10px] border p-4 ${m.internal ? "border-dashed border-cx-warn/60 bg-cx-warn/[0.05]" : m.formal ? "border-cx-text bg-cx-card" : m.author_kind === "agent" ? "border-cx-line-strong bg-cx-raised" : "border-cx-line bg-cx-card"}`}>
        <p className="text-[12.5px] text-cx-muted">{m.internal ? "Internal note by " : m.formal ? "Formal notice by " : ""}{m.author_name}{m.author_kind === "requester" ? m.via === "email" ? " (who asked, by email)" : " (who asked)" : ""}, {fmtWhen(m.created_at)}</p>
        <p className="mt-1 whitespace-pre-line text-[14px] leading-6 text-cx-text">{m.body}</p>
        <Files list={fileList(m.id)} />
      </div>) })),
    ...events.map((e) => ({ at: e.created_at, key: `e${e.id}`, node: (
      <p className="px-1 text-[12.5px] text-cx-muted">
        {e.kind === "status" || e.kind === "reopened" ? `${e.kind === "reopened" ? "Reopened: " : "Status: "}${STATUS_LABEL[String(e.data.from)] ?? e.data.from} to ${STATUS_LABEL[String(e.data.to)] ?? e.data.to}`
          : e.kind === "assigned" ? `Given to ${lk.agents.names.get(String(e.data.to)) ?? "nobody"}` : e.kind === "team" ? `Moved to ${lk.teamNames.get(Number(e.data.to)) ?? "no team"}`
          : e.kind === "priority" ? `Priority: ${e.data.from} to ${e.data.to}` : e.kind === "type" ? `Type changed to ${lk.typeNames.get(Number(e.data.to)) ?? "none"}`
          : e.kind === "merged" ? "Joined to another request" : e.kind === "macro" ? (e.data.macro ? `One-click step "${e.data.macro}" used` : "Given to someone else") : e.kind}
        {e.actor_user ? `, by ${lk.agents.names.get(e.actor_user) ?? "the desk"}` : ""}{e.reason ? `. Reason: ${e.reason}` : ""}, {fmtWhen(e.created_at)}
      </p>) })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

  return (
    <div>
      <PageHeader back={{ href: `/tickets?view=${from}`, label: "Requests" }} title={t.subject} sub={<span className="flex flex-wrap items-center gap-x-3"><span className="font-mono">{t.ref}</span><span>{lk.typeNames.get(t.type_id) ?? KIND_LABEL[t.kind]}</span><Status tone={STATUS_TONE[t.status] ?? "off"}>{STATUS_LABEL[t.status] ?? t.status}</Status>{t.confidential && <span>Confidential</span>}{t.merged_into && <span>Joined to another request</span>}</span>}>
        <ActionForm action={watchRequest} className="inline"><input type="hidden" name="id" value={id} /><input type="hidden" name="on" value={watching ? "0" : "1"} /><Submit className={btnGhost} pending="Saving">{watching ? "Stop following" : "Follow"}</Submit></ActionForm>
        {ctx.canWork && !t.merged_into && !t.workflow_id && (done
          ? <ActionForm action={quickStatus} className="inline"><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="open" /><Submit className={btnGhost} pending="Reopening">Reopen</Submit></ActionForm>
          : <ActionForm action={quickStatus} className="inline"><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="resolved" /><Submit className={btnGhost} pending="Resolving">Resolve</Submit></ActionForm>)}
        {!t.assignee_id && ctx.canWork && <ActionForm action={claimRequest} className="inline"><input type="hidden" name="id" value={id} /><Submit className={btnPrimary} pending="Taking">Take</Submit></ActionForm>}
        <a href={`/tickets/next?from=${from}&after=${id}`} className={btnGhost} title="The next request in the same list">Next</a>
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-3">
          <div className="rounded-[10px] border border-cx-line bg-cx-card p-4">
            <p className="text-[12.5px] text-cx-muted">{t.requester_name}, {fmtWhen(t.created_at)}{t.source === "agent" ? ", logged by the desk" : t.source === "email" ? ", by email" : t.source === "api" ? ", from a linked product" : t.source === "import" ? ", imported" : ""}</p>
            <p className="mt-1 whitespace-pre-line text-[14px] leading-6 text-cx-text">{t.description}</p>
            {answers.length > 0 && (
              <dl className="mt-3 grid gap-x-4 gap-y-1 border-t border-cx-line pt-3 text-[13px] sm:grid-cols-2">
                {answers.map(([k, v]) => <div key={k}><dt className="text-cx-muted">{labels.get(k) ?? k}</dt><dd className="text-cx-text">{Array.isArray(v) ? v.join(", ") : String(v)}</dd></div>)}
              </dl>
            )}
            <Files list={fileList(null)} />
          </div>
          {kept.length > 0 && <DetailsForm kind="ticket" record={id} rows={kept} canEdit={ctx.canWork} />}
          {((merged.data ?? []) as { id: number }[]).length > 0 && <p className="text-[13px] text-cx-muted">Joined to this one: {((merged.data ?? []) as { id: number; ref: string }[]).map((m, i) => <span key={m.id}>{i ? ", " : ""}<Link href={`/tickets/${m.id}`} className="text-cx-link hover:underline">{m.ref}</Link></span>)}</p>}
          {items.map((i) => <div key={i.key}>{i.node}</div>)}
          {t.merged_into ? <p className="text-[13.5px] text-cx-muted">Joined to another request. Continue there.</p> : ctx.canWork ? (
            <Section title="Reply">
              <ReplyBox action={replyRequest} ticketId={id} firstName={first} canned={cannedList} agents={lk.agents.list.filter((a) => a.id !== ctx.userId).map((a) => ({ id: a.id, name: a.name }))}
                presign={presignAgent} confidential={!!t.confidential} storage={storageReady()}
                saveCanned={saveCanned} places={{ "{requester}": t.requester_name, "{number}": t.ref, "{agent}": agentName, "{org}": ctx.org.name }} />
            </Section>
          ) : <p className="text-[13.5px] text-cx-muted">You can read this request but not reply.</p>}
        </div>

        <div className="space-y-4">
          {ctx.canWork && (
            <Section title="Details">
              <ActionForm action={saveFields} className="space-y-3">
                <input type="hidden" name="id" value={id} />
                <div><label htmlFor="status" className={labelCls}>Status</label>
                  <select required id="status" name="status" defaultValue={t.status} className={inputCls}>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label htmlFor="priority" className={labelCls}>Priority</label>
                    <select id="priority" name="priority" defaultValue={t.priority} className={inputCls}><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></div>
                  <div><label htmlFor="type_id" className={labelCls}>Type</label>
                    <select id="type_id" name="type_id" defaultValue={t.type_id ?? ""} className={inputCls}><option value="">No type</option>{lk.types.filter((x) => x.active || x.id === t.type_id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
                </div>
                <div><label htmlFor="category_id" className={labelCls}>Subject area</label>
                  <select id="category_id" name="category_id" defaultValue={t.category_id ?? ""} className={inputCls}><option value="">Not set</option>{((cats.data ?? []) as { id: number; name: string; active: boolean }[]).filter((c) => c.active || c.id === t.category_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                <div><label htmlFor="tags" className={labelCls}>Tags</label><input id="tags" name="tags" defaultValue={(t.tags ?? []).join(", ")} className={inputCls} /></div>
                <Submit className={btnGhost}>Save</Submit>
              </ActionForm>
            </Section>
          )}
          {ctx.canWork && (
            <Section title="Who has it" desc={t.assigned_at ? `Since ${fmtWhen(t.assigned_at)}` : undefined}>
              <ActionForm action={assignRequest} className="space-y-3">
                <input type="hidden" name="id" value={id} />
                <div><label htmlFor="team_id" className={labelCls}>Team</label>
                  <select id="team_id" name="team_id" defaultValue={t.team_id ?? ""} className={inputCls}><option value="">No team</option>{lk.teams.filter((x) => x.active || x.id === t.team_id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
                <div><label htmlFor="assignee_id" className={labelCls}>Person</label>
                  <select id="assignee_id" name="assignee_id" defaultValue={t.assignee_id ?? ""} className={inputCls}><option value="">Nobody</option>{lk.agents.list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
                {(lead || !mine) && t.assignee_id && !mine && <div><label htmlFor="reason" className={labelCls}>Why it is moving</label><input id="reason" name="reason" maxLength={300} className={inputCls} /></div>}
                {(mine || lead || !t.assignee_id) ? <Submit className={btnGhost}>Save</Submit> : <p className="text-[12.5px] text-cx-muted">Only the person who has it or a team lead can change this.</p>}
              </ActionForm>
            </Section>
          )}
          {ctx.canWork && ((macros.data ?? []) as { id: number; name: string }[]).length > 0 && (
            <Section title="One-click steps">
              <ActionForm action={runMacro} className="flex gap-2">
                <input type="hidden" name="id" value={id} />
                <select name="macro_id" aria-label="One-click step" className={inputCls}>{((macros.data ?? []) as { id: number; name: string }[]).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
                <Submit className={btnGhost} pending="Working">Do it</Submit>
              </ActionForm>
            </Section>
          )}
          <Section title="Reply time limits">
            <dl className="space-y-2 text-[13.5px]">
              <div><dt className="text-cx-muted">First reply</dt><dd className={reply?.late ? "font-medium text-cx-bad" : "text-cx-text"}>{t.first_response_at ? `Replied ${fmtWhen(t.first_response_at)}` : reply ? `By ${fmtWhen(t.respond_due ?? t.respond_by)}, ${reply.text}` : ""}</dd></div>
              <div><dt className="text-cx-muted">Resolve</dt><dd className={resolve?.late ? "font-medium text-cx-bad" : "text-cx-text"}>{t.resolved_at ? `Resolved ${fmtWhen(t.resolved_at)}` : resolve ? `By ${fmtWhen(t.resolve_due ?? t.resolve_by)}, ${resolve.text}` : ""}</dd></div>
              {grv && !done && (
                <div><dt className="text-cx-muted">Grievance, level {grv.level}</dt>
                  <dd className={grv.overdue_at ? "font-medium text-cx-bad" : "text-cx-text"}>
                    {grv.paused_at ? "Not counting while you wait for their reply" : grv.overdue_at ? `Overdue since ${fmtWhen(grv.overdue_at)}` : grv.stage_due ? `${t.confidential || t.committee_id ? (grv.level <= 1 ? "Committee chair told" : "Head of the institution told (no details)") : "Moves up"} on ${fmtWhen(grv.stage_due)} if not resolved` : ""}
                  </dd></div>
              )}
            </dl>
          </Section>
          <Section title="From">
            <p className="text-[14px] text-cx-text">{t.requester_name}{t.anonymous ? " (filed anonymously)" : ""}</p>
            {t.requester_email && <p className="text-[13.5px] text-cx-text-2">{t.requester_email}{t.requester_verified ? "" : " (not checked)"}</p>}
            {t.requester_phone && <p className="text-[13.5px] text-cx-text-2">{t.requester_phone}</p>}
            {t.requester_kind && <p className="text-[13px] text-cx-muted">{t.requester_kind}{t.requester_person_ref ? `, id ${t.requester_person_ref}` : ""}</p>}
            <p className="mt-2 break-all text-[12px] text-cx-faint">Their private link: /t/{t.public_token}</p>
          </Section>
          {t.source === "email" && t.mail_to && (
            <Section title="Email">
              <p className="break-all text-[13.5px] text-cx-text">Came to {t.mail_to}</p>
              {t.route_note && <p className="text-[13px] text-cx-text-2">{t.route_note}.</p>}
            </Section>
          )}
          {ctx.canWork && !t.merged_into && (
            <Section title="Related requests">
              {((linkRows ?? []) as { id: number; ref: string; subject: string }[]).map((l) => <p key={l.id} className="text-[13px]"><Link href={`/tickets/${l.id}`} className="text-cx-link hover:underline">{l.ref}</Link> <span className="text-cx-muted">{l.subject}</span></p>)}
              <ActionForm action={linkRequest} reset className="mt-2 flex gap-2"><input type="hidden" name="id" value={id} /><RefPicker name="other" not={id} placeholder="Number, subject or name" className={inputCls} /><Submit className={btnGhost}>Link</Submit></ActionForm>
              {!t.confidential && <ActionForm action={mergeRequest} className="mt-3 space-y-2">
                <input type="hidden" name="id" value={id} />
                <RefPicker name="into" not={id} placeholder="Same as: number, subject or name" className={inputCls} /><input name="reason" placeholder="Reason (optional)" maxLength={200} className={inputCls} />
                <Submit className={btnGhost}>Join the two</Submit>
              </ActionForm>}
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
