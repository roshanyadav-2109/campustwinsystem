import Link from "next/link";
import { Section, Status, Empty, btnPrimary, inputCls, labelCls, linkCls } from "@/components/ui";
import { ActionForm, Submit, type ActionResult } from "@/components/action-form";

// "My requests": the signed-in person raises and follows their own Eternity Desk requests (link desk_<product>_requests,
// 0590). The database takes the person from the session (never from this form) and fills identity fields itself.
type Field = { key: string; label: string; kind: string; required: boolean; options: string[] | null; help: string | null };
export type MyType = { id: number; name: string; kind: string; description: string | null; confidential: boolean; fields: Field[] };
export type MyRow = { ref: string; type: string | null; status: string; confidential: boolean; subject: string | null; expected_by: string | null; created_at: string; updated_at: string };
export type MyList = { can: boolean; on?: boolean; kind?: string; form_open?: boolean; types?: MyType[]; rows?: MyRow[]; has_more?: boolean };
export type MyTicket = {
  ref: string; subject: string; description: string | null; status: string; type: string | null; confidential: boolean;
  created_at: string; expected_by: string | null; can_reply: boolean; can_reopen: boolean;
  answers: { label: string; value: unknown }[];
  timeline: { kind: string; to: string | null; at: string }[];
  stages: { name?: string; status?: string; due_at?: string | null }[];
  messages: { id: number; mine: boolean; name: string; body: string; created_at: string; formal: boolean; files: unknown[] }[];
};
type Act = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

const STATUS: Record<string, string> = { open: "Received", in_progress: "In progress", waiting: "Waiting on you", on_hold: "On hold", resolved: "Resolved", closed: "Closed" };
const tone = (s: string) => (s === "resolved" || s === "closed" ? "off" : s === "waiting" ? "warn" : "ok") as "ok" | "warn" | "off";
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const when = (d: string | null) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");
const show = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v));
// filled in by the database from the person's own record
const AUTO = (f: Field) => f.kind === "student_ref" || f.key === "employee_id" || f.key === "employee_code";

export function MyRequests({ data, base, typeId, create, idem }: { data: MyList; base: string; typeId: number | null; create: Act; idem: string }) {
  if (!data.can) return <Section title="My requests"><p className="px-5 py-4 text-[13.5px] text-cx-muted">Requests can be raised here by students and staff.</p></Section>;
  if (!data.on) return <Section title="My requests"><p className="px-5 py-4 text-[13.5px] text-cx-muted">Your institution has not switched on requests here yet.</p></Section>;
  const types = data.types ?? [];
  const chosen = types.find((t) => t.id === typeId) ?? null;
  const rows = data.rows ?? [];
  return (
    <div className="grid max-w-[860px] gap-4">
      <Section flush title="Your requests">
        {rows.length === 0 ? <Empty>You have not raised any requests yet.</Empty> : (
          <ul className="divide-y divide-cx-line">
            {rows.map((r) => (
              <li key={r.ref} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <Link href={`${base}/${encodeURIComponent(r.ref)}`} className={`${linkCls} text-[13.5px]`}>{r.subject ?? r.type ?? "Request"}</Link>
                  <p className="mt-0.5 text-[12.5px] text-cx-muted">{r.ref}{r.type ? ` · ${r.type}` : ""} · raised {day(r.created_at)}</p>
                </div>
                <div className="text-right">
                  <Status tone={tone(r.status)}>{STATUS[r.status] ?? r.status}</Status>
                  {r.expected_by && <p className="mt-0.5 text-[12px] text-cx-muted">expected by {day(r.expected_by)}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {data.form_open === false ? (
        <Section title="Raise a request"><p className="px-5 py-4 text-[13.5px] text-cx-muted">The help desk is not taking new requests at the moment.</p></Section>
      ) : (
        <Section title="Raise a request" desc="Choose what it is about. The right office answers, and you can follow it here.">
          <div className="grid gap-3 px-5 py-4">
            <div className="flex flex-wrap gap-1.5">
              {types.map((t) => (
                <Link key={t.id} href={`${base}?type=${t.id}`} aria-current={t.id === typeId ? "true" : undefined}
                  className={`rounded-md border px-2.5 py-1 text-[13px] ${t.id === typeId ? "border-cx-text bg-cx-raised font-medium" : "border-cx-line text-cx-text-2 hover:border-cx-line-strong"}`}>{t.name}</Link>
              ))}
              {types.length === 0 && <p className="text-[13.5px] text-cx-muted">No request types are open to you yet.</p>}
            </div>
            {chosen && (
              <ActionForm action={create} reset className="grid gap-3">
                <input type="hidden" name="type_id" value={chosen.id} />
                <input type="hidden" name="idem" value={idem} />
                {chosen.description && <p className="text-[13px] text-cx-muted">{chosen.description}</p>}
                {chosen.confidential && <p className="text-[13px] text-cx-muted">This goes only to the committee that handles it. Nobody else at the institution sees it.</p>}
                <div><label className={labelCls} htmlFor="mr-subject">Subject</label><input id="mr-subject" name="subject" required maxLength={200} className={inputCls} /></div>
                {chosen.fields.filter((f) => !AUTO(f) && f.kind !== "file").map((f) => (
                  <div key={f.key}>
                    <label className={labelCls} htmlFor={`mr-${f.key}`}>{f.label}{f.required ? "" : " (optional)"}</label>
                    {f.kind === "longtext" ? <textarea id={`mr-${f.key}`} name={`f:${f.key}`} required={f.required} rows={3} className={inputCls} />
                      : f.kind === "select" ? (
                        <select id={`mr-${f.key}`} name={`f:${f.key}`} required={f.required} defaultValue="" className={inputCls}>
                          <option value="" disabled={f.required}>Choose</option>
                          {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>)
                      : f.kind === "multiselect" ? (
                        <span className="flex flex-wrap gap-3">{(f.options ?? []).map((o) => <label key={o} className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" name={`m:${f.key}`} value={o} />{o}</label>)}</span>)
                      : <input id={`mr-${f.key}`} name={`${f.kind === "number" ? "n" : "f"}:${f.key}`} required={f.required} type={f.kind === "date" ? "date" : f.kind === "number" ? "number" : "text"} className={inputCls} />}
                    {f.help && <p className="mt-1 text-[12px] text-cx-muted">{f.help}</p>}
                  </div>
                ))}
                {chosen.fields.some(AUTO) && <p className="text-[12.5px] text-cx-muted">Your ID is added from your record.</p>}
                <div><label className={labelCls} htmlFor="mr-desc">Details</label><textarea id="mr-desc" name="description" rows={5} maxLength={8000} className={inputCls} /></div>
                <div><Submit className={btnPrimary} pending="Sending">Send request</Submit></div>
              </ActionForm>
            )}
          </div>
        </Section>
      )}
    </div>
  );
}

export function MyRequestView({ t, reply }: { t: MyTicket; reply: Act }) {
  return (
    <div className="grid max-w-[860px] gap-4">
      <Section title={t.subject} desc={`${t.ref}${t.type ? ` · ${t.type}` : ""} · raised ${day(t.created_at)}`} right={<Status tone={tone(t.status)}>{STATUS[t.status] ?? t.status}</Status>}>
        <div className="grid gap-2 px-5 py-4 text-[13.5px]">
          {t.expected_by && <p className="text-cx-muted">Expected by {day(t.expected_by)}</p>}
          {t.answers.length > 0 && (
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[180px_1fr]">
              {t.answers.map((a, i) => <div key={i} className="contents"><dt className="text-cx-muted">{a.label}</dt><dd>{show(a.value) || "-"}</dd></div>)}
            </dl>
          )}
          {(t.stages ?? []).length > 0 && <p className="text-cx-muted">Stages: {t.stages.map((s) => s.name).filter(Boolean).join(" → ")}</p>}
        </div>
      </Section>
      <Section flush title="Conversation">
        <ul className="divide-y divide-cx-line">
          {t.description && <li className="px-5 py-3"><p className="text-[12.5px] text-cx-muted">You · {when(t.created_at)}</p><p className="mt-1 whitespace-pre-wrap text-[13.5px]">{t.description}</p></li>}
          {t.messages.map((m) => (
            <li key={m.id} className={`px-5 py-3 ${m.mine ? "" : "bg-cx-raised/40"}`}>
              <p className="text-[12.5px] text-cx-muted">{m.mine ? "You" : m.name} · {when(m.created_at)}</p>
              <p className="mt-1 whitespace-pre-wrap text-[13.5px]">{m.body}</p>
            </li>
          ))}
        </ul>
      </Section>
      {t.can_reply && (
        <Section title={t.can_reopen ? "Not sorted? Reply to reopen it" : "Add information"}>
          <ActionForm action={reply} reset className="grid gap-3 px-5 py-4">
            <input type="hidden" name="ref" value={t.ref} />
            <textarea name="body" rows={4} required maxLength={8000} className={inputCls} aria-label="Message" />
            <div><Submit className={btnPrimary} pending="Sending">Send</Submit></div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
