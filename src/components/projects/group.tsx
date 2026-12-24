"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { day, Note, StatusDot } from "@/components/graduation/bits";
import {
  addProjectFile, closeGroup, commentLog, decideJoin, decideTopic, deleteGroup, deleteProjectFile, leaveGroup, projectFileLink, saveLog, saveMarks,
  sendTopic, setMembers, setPrefs, setSimilarity, signProjectFile, type MarkInput,
} from "@/app/dashboard/projects/actions";
import { Msg, size, useRun, when } from "./shared";
import { FILE_KIND, TOPIC_STATE, type Group, type GroupReview } from "./types";
import { AskButton } from "@/components/student/ask-button";

const staffSide = (g: Group) => g.me.manager || g.me.guide;

export function GroupView({ g }: { g: Group }) {
  return (
    <div className="space-y-4">
      <p className="flex flex-wrap items-center gap-3 text-[13px] text-ink-700">
        <StatusDot tone={g.closed_at ? "ok" : g.status === "Topic returned" || g.status === "Needs guide" ? "bad" : "warn"}>{g.status}</StatusDot>
        {g.offering_status === "closed" && <span className="text-ink-500">The project is closed.</span>}
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Members g={g} />
        <Guide g={g} />
      </div>
      <Topic g={g} />
      <Reviews g={g} />
      <Files g={g} />
      {g.settings.log_on && <WeeklyLog g={g} />}
      {g.me.manager && <ManagerTools g={g} />}
    </div>
  );
}

// ------------------------------------------------------------ members
function Members({ g }: { g: Group }) {
  const router = useRouter();
  const { pending, msg, run } = useRun();
  const members = g.members.filter((m) => m.state === "member");
  const requests = g.members.filter((m) => m.state === "requested");
  const canAnswer = g.me.leader || g.me.manager;
  return (
    <Card>
      <CardHeader title={`Members (${members.length} of ${g.settings.max_size})`} />
      <ul className="divide-y divide-hair">
        {members.map((m) => <li key={m.id} className="px-6 py-2 text-[13.5px]">{m.name} <span className="text-ink-500">{m.adm}{m.leader ? ", leader" : ""}</span></li>)}
        {members.length < g.settings.min_size && <li className="px-6 py-2 text-[12.5px] text-down">A group needs at least {g.settings.min_size}.</li>}
      </ul>
      {canAnswer && requests.length > 0 && (
        <div className="border-t border-hair px-6 py-3">
          <p className="t-label mb-1">Asking to join</p>
          {requests.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-1 text-[13.5px]">
              <span>{m.name} <span className="text-ink-500">{m.adm}</span></span>
              <span className="flex gap-2">
                <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => decideJoin(g.id, m.id, true))}>Add</Button>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => decideJoin(g.id, m.id, false))}>Decline</Button>
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 px-6 pb-4 pt-2">
        {g.me.member && g.offering_status === "open" && g.guide?.state !== "confirmed" && (
          <AskButton size={28} label="Leave group" ask="Leave this group?" confirm="Leave" keep="Stay" disabled={pending} act={() => leaveGroup(g.id)} after={() => router.push(`/dashboard/projects/${g.offering_id}`)} />
        )}
        <Msg msg={msg} />
      </div>
    </Card>
  );
}

// ------------------------------------------------------------ guide and the group's choices
function Guide({ g }: { g: Group }) {
  const { pending, msg, run } = useRun();
  const [prefs, setP] = useState<string[]>(Array.from({ length: g.settings.pref_count }, (_, i) => String(g.prefs[i]?.id ?? "")));
  const canChoose = (g.me.member && !g.guide && g.offering_status === "open") || g.me.manager;
  return (
    <Card>
      <CardHeader title="Guide" />
      <CardBody className="space-y-2 text-[13.5px]">
        {g.guide ? <p>{g.guide.name}{g.guide.state === "proposed" ? <span className="text-ink-500"> (waiting for the HoD to confirm)</span> : null}</p> : <p className="text-ink-500">Not allotted yet.</p>}
        {g.co_guide && <p>Co-guide: {g.co_guide.name}</p>}
        {g.external_guide && <p>External guide: {g.external_guide}{g.external_org ? `, ${g.external_org}` : ""}</p>}
        {!g.guide && canChoose && g.guides.length > 0 && (
          <div className="space-y-2 border-t border-hair pt-3">
            <p className="text-[12.5px] text-ink-500">Your guide choices, best first{g.settings.prefs_by ? `, by ${day(g.settings.prefs_by)}` : ""}. Guides are allotted by choice and how many groups each can take.</p>
            {prefs.map((v, i) => (
              <Field key={i} label={`Choice ${i + 1}`} htmlFor={`pf-${i}`}>
                <Select id={`pf-${i}`} value={v} required={i === 0} onChange={(e) => setP((x) => x.map((y, k) => (k === i ? e.target.value : y)))}>
                  <option value="">{i === 0 ? "Choose" : "None"}</option>
                  {g.guides.filter((s) => s.id === Number(v) || !prefs.includes(String(s.id))).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </Field>
            ))}
            <div className="flex items-center gap-3">
              <Button size="sm" disabled={pending || !prefs[0]} onClick={() => run(() => setPrefs(g.id, prefs.filter(Boolean).map(Number)))}>Save choices</Button>
              <Msg msg={msg} />
            </div>
          </div>
        )}
        {!g.guide && !canChoose && g.prefs.length > 0 && <p className="text-[12.5px] text-ink-500">Choices: {g.prefs.map((p) => p.name).join(", ")}</p>}
      </CardBody>
    </Card>
  );
}

// ------------------------------------------------------------ topic
function Topic({ g }: { g: Group }) {
  const { pending, msg, run } = useRun();
  const staff = staffSide(g);
  const canSend = staff || (g.me.member && g.offering_status === "open" && g.topic_state !== "approved");
  const [mode, setMode] = useState<"own" | "pick">(g.topic_id ? "pick" : g.settings.topics === "pick" ? "pick" : "own");
  const [industry, setIndustry] = useState(g.industry);
  const [note, setNote] = useState("");
  const submit = (f: FormData) => run(() => sendTopic(g.id, mode === "pick" ? Number(f.get("topic")) || null : null, String(f.get("title") ?? ""),
    String(f.get("abstract") ?? ""), String(f.get("domain") ?? ""), industry, String(f.get("company") ?? "")));
  return (
    <Card>
      <CardHeader title="Topic" />
      <CardBody className="space-y-3 text-[13.5px]">
        {g.title ? (
          <div>
            <p className="font-medium text-ink-900">{g.title}</p>
            <p className="text-[12.5px] text-ink-500">{TOPIC_STATE[g.topic_state]}{g.domain ? `, ${g.domain}` : ""}{g.industry ? `, industry project with ${g.company}` : ""}</p>
            {g.abstract && <p className="mt-1 whitespace-pre-line text-ink-700">{g.abstract}</p>}
          </div>
        ) : <p className="text-ink-500">No topic yet{g.settings.topics_by ? `. Send it by ${day(g.settings.topics_by)}` : ""}.</p>}
        {g.topic_state === "returned" && g.topic_note && <Note tone="warn">Sent back: {g.topic_note}</Note>}
        {staff && g.topic_state === "proposed" && (
          <div className="flex flex-wrap items-end gap-2 border-t border-hair pt-3">
            <Button size="sm" disabled={pending} onClick={() => run(() => decideTopic(g.id, true, ""))}>Approve</Button>
            <Field label="What to change" htmlFor="tp-note"><Input id="tp-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="w-72" /></Field>
            <Button size="sm" variant="subtle" disabled={pending || !note.trim()} onClick={() => run(() => decideTopic(g.id, false, note))}>Send back</Button>
          </div>
        )}
        {canSend && (
          <form action={submit} className="space-y-3 border-t border-hair pt-3">
            {(g.settings.topics === "both" || staff) && g.topics.length > 0 && (
              <div className="flex gap-4 text-[13.5px]">
                <label className="flex items-center gap-1.5"><input type="radio" checked={mode === "own"} onChange={() => setMode("own")} /> Own topic</label>
                <label className="flex items-center gap-1.5"><input type="radio" checked={mode === "pick"} onChange={() => setMode("pick")} /> A faculty topic</label>
              </div>
            )}
            {mode === "pick" && g.topics.length > 0 ? (
              <Field label="Faculty topic" htmlFor="tp-topic">
                <Select id="tp-topic" name="topic" required defaultValue={g.topic_id ?? ""}>
                  <option value="" disabled>Choose</option>
                  {g.topics.map((t) => <option key={t.id} value={t.id}>{t.title}{t.by ? ` (${t.by})` : ""}</option>)}
                </Select>
              </Field>
            ) : (
              <Field label="Title" htmlFor="tp-title"><Input id="tp-title" name="title" required minLength={3} maxLength={200} defaultValue={g.topic_id ? "" : g.title ?? ""} /></Field>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Domain" htmlFor="tp-domain"><Input id="tp-domain" name="domain" maxLength={80} defaultValue={g.domain ?? ""} placeholder="Machine learning, IoT, Web" /></Field>
              <label className="flex items-center gap-2 self-end pb-1.5 text-[13.5px]"><input type="checkbox" checked={industry} onChange={(e) => setIndustry(e.target.checked)} /> Industry project (done with a company)</label>
            </div>
            {industry && <Field label="Company" htmlFor="tp-company"><Input id="tp-company" name="company" required maxLength={120} defaultValue={g.company ?? ""} /></Field>}
            <Field label="Abstract" htmlFor="tp-abs"><Textarea id="tp-abs" name="abstract" rows={3} maxLength={3000} defaultValue={g.abstract ?? ""} /></Field>
            <div className="flex items-center gap-3">
              <Button type="submit" size="sm" disabled={pending}>{staff ? "Save topic" : "Send for approval"}</Button>
              <Msg msg={msg} />
            </div>
          </form>
        )}
        {!canSend && <Msg msg={msg} />}
      </CardBody>
    </Card>
  );
}

// ------------------------------------------------------------ reviews and marks
function Reviews({ g }: { g: Group }) {
  if (g.reviews.length === 0) return null;
  return (
    <Card>
      <CardHeader title="Reviews" />
      <div className="divide-y divide-hair">
        {g.reviews.map((r) => <ReviewBlock key={r.id} g={g} r={r} />)}
      </div>
    </Card>
  );
}

function ReviewBlock({ g, r }: { g: Group; r: GroupReview }) {
  const staff = !!g.me.staff_id;
  const mine = r.marks.find((m) => m.student_id === g.me.student_id);
  return (
    <div className="space-y-2 px-6 py-3 text-[13.5px]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium text-ink-900">{r.name} <span className="font-normal text-ink-500">out of {r.max_marks}</span></p>
        <p className="text-[12.5px] text-ink-500">
          {r.slot?.at ? when(r.slot.at) : r.held_on ? day(r.held_on) : "Date not set"}{r.slot?.venue ? `, ${r.slot.venue}` : ""}
          {r.submit_kind && r.submit_by ? `. ${FILE_KIND[r.submit_kind]} due ${day(r.submit_by)}` : ""}
        </p>
      </div>
      {r.slot && (r.slot.panel.length > 0 || r.slot.examiner) && (
        <p className="text-[12.5px] text-ink-500">Panel: {r.slot.panel.join(", ") || "not set"}{r.slot.examiner ? `. External examiner: ${r.slot.examiner}${r.slot.examiner_org ? `, ${r.slot.examiner_org}` : ""}` : ""}</p>
      )}
      {staff && r.can_mark && !g.closed_at ? <MarksEntry g={g} r={r} /> : staff ? <MarksTable g={g} r={r} /> : (
        !r.released ? <p className="text-[12.5px] text-ink-500">Marks not shown yet.</p>
          : mine ? <p>{mine.absent ? "Absent" : `${mine.total} of ${r.max_marks}`}<span className="text-[12.5px] text-ink-500">{mine.scores ? ` (${r.criteria.map((c, i) => `${c.label} ${mine.scores?.[i] ?? ""}/${c.max}`).join(", ")})` : ""}</span>
              {mine.remark ? <span className="block text-[12.5px] text-ink-700">{mine.remark}</span> : null}</p>
          : <p className="text-[12.5px] text-ink-500">No marks for you in this review.</p>
      )}
    </div>
  );
}

function MarksTable({ g, r }: { g: Group; r: GroupReview }) {
  const members = g.members.filter((m) => m.state === "member");
  return (
    <table className="w-full text-[13px]">
      <thead><tr className="text-left text-[12px] text-ink-500"><th className="py-1 font-medium">Student</th>{r.criteria.map((c, i) => <th key={i} className="py-1 font-medium">{c.label} /{c.max}</th>)}<th className="py-1 font-medium">Total</th></tr></thead>
      <tbody>
        {members.map((m) => {
          const k = r.marks.find((x) => x.student_id === m.id);
          return (
            <tr key={m.id}><td className="py-1">{m.name}</td>
              {r.criteria.map((_, i) => <td key={i} className="py-1">{k?.absent ? "" : k?.scores?.[i] ?? ""}</td>)}
              <td className="py-1">{k ? (k.absent ? "Absent" : k.total) : ""}</td></tr>
          );
        })}
      </tbody>
    </table>
  );
}

function MarksEntry({ g, r }: { g: Group; r: GroupReview }) {
  const { pending, msg, run } = useRun();
  const members = g.members.filter((m) => m.state === "member");
  const [rows, setRows] = useState<MarkInput[]>(members.map((m) => {
    const k = r.marks.find((x) => x.student_id === m.id);
    return { student_id: m.id, scores: k?.scores ?? r.criteria.map(() => null), absent: k?.absent ?? false, remark: k?.remark ?? "" };
  }));
  const set = (i: number, p: Partial<MarkInput>) => setRows((x) => x.map((y, k) => (k === i ? { ...y, ...p } : y)));
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[12px] text-ink-500">
              <th className="py-1 pr-2 font-medium">Student</th>
              {r.criteria.map((c, i) => <th key={i} className="py-1 pr-2 font-medium">{c.label} /{c.max}</th>)}
              <th className="py-1 pr-2 font-medium">Total</th><th className="py-1 pr-2 font-medium">Absent</th><th className="py-1 font-medium">Remark</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m, i) => {
              const row = rows[i];
              const total = row.absent ? null : (row.scores ?? []).reduce<number>((a, v) => a + (v ?? 0), 0);
              return (
                <tr key={m.id}>
                  <td className="py-1 pr-2">{m.name}</td>
                  {r.criteria.map((c, j) => (
                    <td key={j} className="py-1 pr-2">
                      <Input aria-label={`${c.label}, ${m.name}`} type="number" min={0} max={c.max} step={0.5} className="w-20" disabled={row.absent}
                        value={row.scores?.[j] ?? ""} onChange={(e) => set(i, { scores: (row.scores ?? r.criteria.map(() => null)).map((v, k) => (k === j ? (e.target.value === "" ? null : Number(e.target.value)) : v)) })} />
                    </td>
                  ))}
                  <td className="py-1 pr-2 tabular-nums">{total ?? ""}</td>
                  <td className="py-1 pr-2"><input type="checkbox" aria-label={`Absent, ${m.name}`} checked={row.absent} onChange={(e) => set(i, { absent: e.target.checked })} /></td>
                  <td className="py-1"><Input aria-label={`Remark, ${m.name}`} maxLength={300} value={row.remark} onChange={(e) => set(i, { remark: e.target.value })} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-3">
        <Button size="sm" disabled={pending} onClick={() => run(() => saveMarks(r.id, g.id, rows))}>Save marks</Button>
        <span className="text-[12px] text-ink-500">Rows not filled in are skipped.{r.released ? " Students can see these marks." : ""}</span>
        <Msg msg={msg} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------ files and the similarity check
function Files({ g }: { g: Group }) {
  const { pending, msg, run, setMsg } = useRun();
  const staff = staffSide(g);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState(staff ? "similarity" : "synopsis");
  const [review, setReview] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const canAdd = staff || (g.me.member && g.offering_status === "open");
  const kinds = staff ? ["similarity", "report", "synopsis", "presentation", "other"] : ["synopsis", "report", "presentation", "other"];
  const upload = async () => {
    const file = input.current?.files?.[0];
    if (!file) { setMsg({ ok: false, text: "Choose a file." }); return; }
    setBusy(true); setMsg(null);
    try {
      const s = await signProjectFile(g.id, kind, file.type, file.size);
      if (!s.ok) { setMsg({ ok: false, text: s.error }); return; }
      const put = await fetch(s.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!put.ok) { setMsg({ ok: false, text: "The upload did not finish. Try again." }); return; }
      run(() => addProjectFile(g.id, kind, review ? Number(review) : null, s.key, file.name, file.size), (r) => { if (r.ok && input.current) input.current.value = ""; });
    } finally { setBusy(false); }
  };
  const open = (id: number) => run(async () => { const r = await projectFileLink(id); if (!r.ok) return r; window.location.assign(r.url); return { ok: true, message: "Opening." }; });
  const simFiles = g.files.filter((f) => f.kind === "similarity");
  return (
    <Card>
      <CardHeader title="Files" />
      <ul className="divide-y divide-hair">
        {g.files.length === 0 && <li className="px-6 py-2.5 text-[13.5px] text-ink-500">No files yet.</li>}
        {g.files.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-6 py-2 text-[13.5px]">
            <div className="min-w-0">
              <button type="button" className="text-[#2a5ee0] hover:underline" onClick={() => open(f.id)}>{f.name}</button>
              <p className="text-[12px] text-ink-500">{FILE_KIND[f.kind] ?? f.kind}{f.review ? `, ${f.review}` : ""}, {f.by ?? ""}, {when(f.at)}{f.size ? `, ${size(f.size)}` : ""}
                {f.late && <span className="text-down">, late</span>}</p>
            </div>
            {(f.mine || g.me.manager) && <AskButton size={28} kind="danger" icon="trash" label="Remove" name={`Remove ${f.name}`} ask={`Remove ${f.name}?`} disabled={pending} act={() => deleteProjectFile(f.id)} />}
          </li>
        ))}
      </ul>
      <CardBody className="space-y-4">
        {canAdd && (
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Kind" htmlFor="fl-kind">
              <Select id="fl-kind" value={kind} onChange={(e) => setKind(e.target.value)} className="w-44" required>
                {kinds.map((k) => <option key={k} value={k}>{FILE_KIND[k]}</option>)}
              </Select>
            </Field>
            {g.reviews.length > 0 && (
              <Field label="For" htmlFor="fl-review">
                <Select id="fl-review" value={review} onChange={(e) => setReview(e.target.value)} className="w-40">
                  <option value="">No review</option>
                  {g.reviews.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </Select>
              </Field>
            )}
            <Field label="File (PDF, PowerPoint, Word or ZIP, up to 25 MB)" htmlFor="fl-file">
              <input ref={input} id="fl-file" type="file" required accept=".pdf,.ppt,.pptx,.doc,.docx,.zip" className="text-[13px]" />
            </Field>
            <Button size="sm" disabled={busy || pending} onClick={upload}>{busy ? "Uploading" : "Upload"}</Button>
          </div>
        )}
        <Msg msg={msg} />
        <Similarity g={g} files={simFiles} />
      </CardBody>
    </Card>
  );
}

function Similarity({ g, files }: { g: Group; files: Group["files"] }) {
  const { pending, msg, run } = useRun();
  const staff = staffSide(g);
  const over = g.similarity != null && g.similarity > g.similarity_limit;
  if (!staff && g.similarity == null) return null;
  return (
    <div className="space-y-2 border-t border-hair pt-3 text-[13.5px]">
      <p className="t-label">Similarity check</p>
      {g.similarity != null ? (
        <p className={over ? "text-down" : ""}>{g.similarity}% (limit {g.similarity_limit}%){g.similarity_by ? `, recorded by ${g.similarity_by}` : ""}{g.similarity_at ? ` on ${day(g.similarity_at)}` : ""}</p>
      ) : <p className="text-ink-500">Not checked yet. Enter the % from the library&apos;s plagiarism tool and add its report above as a similarity report.</p>}
      {staff && (
        <form action={(f) => run(() => setSimilarity(g.id, f.get("pct") === "" ? null : Number(f.get("pct")), Number(f.get("file")) || null))} className="flex flex-wrap items-end gap-2">
          <Field label="Similarity (%)" htmlFor="sm-pct"><Input id="sm-pct" name="pct" type="number" min={0} max={100} step={0.01} required className="w-28" defaultValue={g.similarity ?? ""} /></Field>
          <Field label="Report" htmlFor="sm-file">
            <Select id="sm-file" name="file" defaultValue={g.similarity_file_id ?? ""} className="w-56">
              <option value="">None</option>
              {files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </Select>
          </Field>
          <Button type="submit" size="sm" disabled={pending}>Save</Button>
          <Msg msg={msg} />
        </form>
      )}
    </div>
  );
}

// ------------------------------------------------------------ weekly log
function WeeklyLog({ g }: { g: Group }) {
  const { pending, msg, run } = useRun();
  const [k, setK] = useState(0);
  const canComment = staffSide(g);
  return (
    <Card>
      <CardHeader title="Weekly log" />
      <CardBody className="space-y-3">
        {g.me.member && g.offering_status === "open" && (
          <form key={k} action={(f) => run(() => saveLog(g.id, String(f.get("week") ?? ""), String(f.get("done") ?? ""), String(f.get("next") ?? "")), (r) => { if (r.ok) setK((x) => x + 1); })} className="space-y-2">
            <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
              <Field label="Week of" htmlFor="lg-week"><Input id="lg-week" name="week" type="date" /></Field>
              <Field label="What I did" htmlFor="lg-done"><Textarea id="lg-done" name="done" rows={2} maxLength={2000} required /></Field>
            </div>
            <Field label="Next steps" htmlFor="lg-next"><Input id="lg-next" name="next" maxLength={1000} /></Field>
            <div className="flex items-center gap-3"><Button type="submit" size="sm" disabled={pending}>Save this week</Button><span className="text-[12px] text-ink-500">Leave the date empty for this week.</span><Msg msg={msg} /></div>
          </form>
        )}
        {g.logs.length === 0 ? <p className="text-[13.5px] text-ink-500">No entries yet.</p> : (
          <ul className="divide-y divide-hair border-t border-hair">
            {g.logs.map((l) => <LogLine key={l.id} l={l} canComment={canComment} />)}
          </ul>
        )}
        {!g.me.member && <Msg msg={msg} />}
      </CardBody>
    </Card>
  );
}

function LogLine({ l, canComment }: { l: Group["logs"][number]; canComment: boolean }) {
  const { pending, msg, run } = useRun();
  const [c, setC] = useState(l.comment ?? "");
  return (
    <li className="space-y-1 py-2.5 text-[13.5px]">
      <p className="text-[12.5px] text-ink-500">Week of {day(l.week_of)}, {l.student}</p>
      <p className="whitespace-pre-line text-ink-900">{l.done}</p>
      {l.next && <p className="text-ink-700">Next: {l.next}</p>}
      {l.comment && !canComment && <p className="text-ink-700">Guide: {l.comment}{l.comment_by ? ` (${l.comment_by})` : ""}</p>}
      {canComment && (
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label={`Comment on ${l.student}'s week of ${day(l.week_of)}`} value={c} maxLength={1000} onChange={(e) => setC(e.target.value)} placeholder="Comment" className="max-w-md" />
          <Button size="sm" variant="subtle" disabled={pending || c === (l.comment ?? "")} onClick={() => run(() => commentLog(l.id, c))}>Save</Button>
          <Msg msg={msg} />
        </div>
      )}
    </li>
  );
}

// ------------------------------------------------------------ coordinator / HoD
function ManagerTools({ g }: { g: Group }) {
  const router = useRouter();
  const { pending, msg, run } = useRun();
  const members = g.members.filter((m) => m.state === "member");
  const [picked, setPicked] = useState<number[]>(members.map((m) => m.id));
  const pool = [...members.map((m) => ({ id: m.id, name: m.name, adm: m.adm })), ...(g.free ?? [])];
  const hasMarks = g.reviews.some((r) => r.marks.length > 0);
  return (
    <Card>
      <CardHeader title="Coordinator" />
      <CardBody className="space-y-3">
        <p className="t-label">Members</p>
        <div className="grid gap-1 sm:grid-cols-3">
          {pool.map((s) => (
            <label key={s.id} className="flex items-center gap-2 text-[13.5px]">
              <input type="checkbox" checked={picked.includes(s.id)} onChange={() => setPicked((p) => (p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id]))} /> {s.name} <span className="text-ink-500">{s.adm}</span>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="subtle" disabled={pending || picked.length > g.settings.max_size} onClick={() => run(() => setMembers(g.id, picked, members.find((m) => m.leader)?.id ?? null))}>Save members</Button>
          <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => closeGroup(g.id, !g.closed_at))}>{g.closed_at ? "Open again" : "Mark completed"}</Button>
          {!hasMarks && <AskButton size={28} kind="danger" icon="trash" label="Remove group" ask="Remove this group?" confirm="Remove" disabled={pending} act={() => deleteGroup(g.id)} after={() => router.push(`/dashboard/projects/${g.offering_id}?tab=groups`)} />}
          <Msg msg={msg} />
        </div>
      </CardBody>
    </Card>
  );
}
