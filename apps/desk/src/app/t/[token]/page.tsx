import { notFound, redirect } from "next/navigation";
import { publicDb, isToken } from "@/lib/public";
import { storageReady } from "@/lib/r2";
import { fmtWhen, fmtDate, STATUS_LABEL, STATUS_TONE, KIND_LABEL } from "@/lib/format";
import { fmtSize } from "@/lib/attachments";
import { inputCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit, Toaster } from "@/components/action-form";
import { AttachmentPicker } from "@/components/attachment-picker";
import { PrintButton } from "@/components/print-button";
import { Csat } from "@/components/csat";
import { requesterReply, reopenRequest, presignTrack, fileAppeal } from "./actions";

export const metadata = { title: "Your request", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type File = { id: number; name: string; size: number; mime: string };
type Msg = { id: number; mine: boolean; name: string; body: string; created_at: string; formal: boolean; files: File[] };
type View = {
  ref: string; subject: string; description: string; status: string; kind: string; type: string | null; confidential: boolean; anonymous: boolean; requester_name: string;
  created_at: string; resolved_at: string | null; closed_at: string | null; expected_by: string | null; can_reply: boolean; can_reopen: boolean; reopen_until: string | null;
  merged_into_token: string | null; allow_media: boolean; org: { name: string; colour: string; code: string };
  answers: { label: string; value: unknown }[]; timeline: { kind: string; to: string | null; at: string }[];
  stages: { name: string; status: string; due_at: string | null; done_at?: string | null; outcome?: string | null; notice?: string | null }[]; messages: Msg[]; files: File[];
};

const STEPS = ["Received", "Assigned", "In progress", "Waiting on you", "Resolved", "Closed"];
function steps(v: View) {
  const reached = new Map<string, string>();
  for (const e of v.timeline) {
    const label = e.kind === "created" ? "Received" : e.kind === "assigned" ? "Assigned" : e.kind === "status" || e.kind === "reopened" ? ({ in_progress: "In progress", waiting: "Waiting on you", resolved: "Resolved", closed: "Closed" } as Record<string, string>)[e.to ?? ""] : undefined;
    if (label && !reached.has(label)) reached.set(label, e.at);
  }
  return STEPS.filter((s) => reached.has(s) || (s === "Waiting on you" ? v.status === "waiting" : false)).map((s) => ({ label: s, at: reached.get(s) ?? null, now: STATUS_LABEL[v.status] && (s === "Received" && v.status === "open") }));
}

function Files({ token, files }: { token: string; files: File[] }) {
  if (!files.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {files.map((f) => (
        <li key={f.id}><a href={`/t/${token}/file/${f.id}`} className="inline-flex items-center gap-1.5 rounded-md border border-cx-line-strong bg-cx-card px-2 py-1 text-[12.5px] text-cx-link hover:underline">{f.name} <span className="text-cx-faint">{fmtSize(f.size)}</span></a></li>
      ))}
    </ul>
  );
}

// The requester's private view: reference, status, expected date, timeline, the conversation with files, reply, reopen, rating, print slip.
export default async function Track({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ new?: string; embed?: string }> }) {
  const { token } = await params;
  if (!isToken(token)) notFound();
  const sp = await searchParams;
  const { data } = await publicDb().rpc("track_get", { p_token: token });
  const v = data as View | null;
  if (!v) notFound();
  if (v.merged_into_token) redirect(`/t/${v.merged_into_token}`);
  const embed = sp.embed === "1";
  const fresh = sp.new === "1";
  const bar = /^#[0-9a-fA-F]{6}$/.test((v.org as { colour?: string }).colour ?? "") ? v.org.colour : "#111827";
  const st = steps(v);
  const done = v.status === "resolved" || v.status === "closed";

  return (
    <div className="flex min-h-dvh flex-col">
      {!embed && (
        <header className="flex h-12 items-center px-4 text-white print:hidden" style={{ backgroundColor: bar }}>
          <span className="text-[15px] font-semibold">{v.org.name}</span>
          <span className="ml-2 text-[13px] text-white/70">Your request</span>
        </header>
      )}
      <main className={`mx-auto w-full max-w-[760px] px-4 pb-16 ${embed ? "pt-4" : "pt-8"}`}>
        {fresh && (
          <p role="status" className="mb-4 rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-text-2">
            <b className="font-semibold text-cx-text">Your request has been received. Your reference is {v.ref}.</b> Bookmark this page or print the slip below: it is your private link to follow the request and reply.
          </p>
        )}
        <h1 className="text-[22px] font-semibold leading-8 text-cx-text text-balance">{v.subject}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[13px] text-cx-muted">
          <span className="font-mono text-cx-text-2">{v.ref}</span><span>{v.type ?? KIND_LABEL[v.kind]}</span><Status tone={STATUS_TONE[v.status] ?? "off"}>{STATUS_LABEL[v.status] ?? v.status}</Status>
        </p>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-[13.5px] sm:grid-cols-2">
          <div><dt className="inline text-cx-muted">Received </dt><dd className="inline text-cx-text">{fmtWhen(v.created_at)}</dd></div>
          {!done && v.expected_by && <div><dt className="inline text-cx-muted">We aim to resolve it by </dt><dd className="inline text-cx-text">{fmtDate(v.expected_by)}</dd></div>}
          {done && <div><dt className="inline text-cx-muted">{v.status === "closed" ? "Closed " : "Resolved "}</dt><dd className="inline text-cx-text">{fmtWhen(v.closed_at ?? v.resolved_at)}</dd></div>}
        </dl>

        <ol className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[13px]" aria-label="Progress">
          {st.map((s) => <li key={s.label} className="text-cx-text-2"><span className="font-medium text-cx-text">{s.label}</span>{s.at && <span className="text-cx-muted"> {fmtWhen(s.at)}</span>}</li>)}
        </ol>
        {v.stages.length > 0 && (
          <div className="mt-3 rounded-[10px] border border-cx-line bg-cx-card p-4">
            <h2 className="text-[13px] font-semibold text-cx-text">Where your case stands</h2>
            <ol className="mt-2 space-y-2 text-[13.5px]" aria-label="Case stages">
              {v.stages.map((s, i) => (
                <li key={i}>
                  <div className="flex justify-between gap-3"><span className={s.status === "current" ? "font-medium text-cx-text" : "text-cx-text-2"}>{s.name}</span>
                    <span className="text-cx-muted">{s.status === "done" ? `Done ${fmtDate(s.done_at)}` : s.status === "current" ? `In progress${s.due_at ? `, due ${fmtDate(s.due_at)}` : ""}` : "Upcoming"}</span></div>
                  {s.outcome && <p className="mt-0.5 text-cx-text-2">Outcome: {s.outcome}{s.notice ? `. ${s.notice}` : ""}</p>}
                </li>
              ))}
            </ol>
            {v.stages.some((s) => s.status === "current" && /appeal window/i.test(s.name)) && (
              <ActionForm action={fileAppeal} className="mt-3 space-y-2 border-t border-cx-line pt-3 print:hidden">
                <input type="hidden" name="token" value={token} />
                <label htmlFor="reasons" className="text-[13px] font-medium text-cx-text-2">Not satisfied with the decision? File an appeal</label>
                <textarea id="reasons" name="reasons" rows={3} maxLength={4000} required className={inputCls} placeholder="Why you are appealing" />
                <Submit className={btnGhost} pending="Filing">File appeal</Submit>
              </ActionForm>
            )}
          </div>
        )}

        <ol className="mt-5 space-y-3">
          <li className="rounded-[10px] border border-cx-line bg-cx-card p-4">
            <p className="text-[12.5px] text-cx-muted">{v.requester_name}, {fmtWhen(v.created_at)}</p>
            <p className="mt-1 whitespace-pre-line text-[14px] leading-6 text-cx-text">{v.description}</p>
            {v.answers.length > 0 && (
              <dl className="mt-3 grid gap-x-4 gap-y-1 border-t border-cx-line pt-3 text-[13px] sm:grid-cols-2">
                {v.answers.map((a, i) => <div key={i}><dt className="text-cx-muted">{a.label}</dt><dd className="text-cx-text">{Array.isArray(a.value) ? a.value.join(", ") : String(a.value)}</dd></div>)}
              </dl>
            )}
            <Files token={token} files={v.files} />
          </li>
          {v.messages.map((m) => (
            <li key={m.id} className={`rounded-[10px] border p-4 ${m.formal ? "border-cx-text bg-cx-card" : !m.mine ? "border-cx-line-strong bg-cx-raised" : "border-cx-line bg-cx-card"}`}>
              <p className="text-[12.5px] text-cx-muted">{m.formal ? "Formal notice, " : ""}{m.mine ? "You" : `${m.name}, ${v.org.name}`}, {fmtWhen(m.created_at)}</p>
              <p className="mt-1 whitespace-pre-line text-[14px] leading-6 text-cx-text">{m.body}</p>
              <Files token={token} files={m.files} />
            </li>
          ))}
        </ol>

        {v.can_reopen && (
          <ActionForm action={reopenRequest} className="mt-5 space-y-2 print:hidden">
            <input type="hidden" name="token" value={token} />
            <p className="text-[13.5px] text-cx-text-2">Not solved? You can reopen this until {fmtDate(v.reopen_until)}.</p>
            <input name="reason" maxLength={1000} placeholder="What is still wrong (optional)" className={inputCls} />
            <Submit className={btnGhost} pending="Reopening">Reopen this request</Submit>
          </ActionForm>
        )}
        {v.can_reply && !v.can_reopen ? (
          <ActionForm action={requesterReply} reset className="mt-5 space-y-2 print:hidden">
            <input type="hidden" name="token" value={token} />
            <label htmlFor="body" className="text-[13px] font-medium text-cx-text-2">Add a reply or more information</label>
            <textarea id="body" name="body" rows={4} maxLength={8000} required className={inputCls} />
            {storageReady() && <AttachmentPicker presign={presignTrack.bind(null, token)} media={v.allow_media} />}
            <Submit className={btnPrimary} pending="Sending">Send reply</Submit>
          </ActionForm>
        ) : !v.can_reply && !v.can_reopen ? <p className="mt-5 text-[13.5px] text-cx-muted">This request is closed. To ask again, please raise a new request from the {v.org.code && !embed ? <a href={`/help/${v.org.code}`} className="text-cx-link hover:underline">help page</a> : "help page"}.</p> : null}

        {done && <div className="mt-5 print:hidden"><Csat token={token} /></div>}

        <section className="mt-8 rounded-[10px] border border-dashed border-cx-line-strong p-4 print:border-solid">
          <h2 className="text-[14px] font-semibold text-cx-text">Your request slip</h2>
          <p className="mt-1 text-[13px] text-cx-text-2">Reference <b className="font-mono text-cx-text">{v.ref}</b>. Quote it if you contact {v.org.name}.</p>
          <p className="mt-1 break-all text-[12.5px] text-cx-muted">Private link: /t/{token}</p>
          <p className="mt-1 text-[12px] text-cx-faint">Anyone with this link can see the conversation. Do not forward it.</p>
          <div className="mt-2 flex flex-wrap items-center gap-3"><PrintButton className={btnGhost} />{v.org.code && !embed && <a href={`/help/${v.org.code}`} className="text-[13px] font-medium text-cx-link hover:underline print:hidden">Raise another request</a>}</div>
        </section>
      </main>
      <Toaster />
    </div>
  );
}
