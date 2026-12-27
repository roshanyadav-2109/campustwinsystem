"use client";
// Projects as a student uses them (0980): the list, one project before there is a group, and the student's own group. Everything
// the student sends opens in the side panel. Guides, the coordinator and the HoD keep offering.tsx and group.tsx.
import { StaffFace, StaffName, StudentName } from "@/ui/student-name";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Btn, Note, PageHead } from "@/ui/parts";
import { Checkbox, Choices, ConfirmDialog, Icon, Sign, StateButton } from "@/ui/kit";
import { FactBlocks, Facts, None, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { day } from "@/components/graduation/bits";
import {
  addProjectFile, createGroup, decideJoin, deleteProjectFile, joinGroup, leaveGroup, projectFileLink, saveLog, sendTopic, setPrefs, signProjectFile,
} from "@/app/dashboard/projects/actions";
import { size, useRun, when } from "./shared";
import { Adder } from "./adder";
import { FILE_KIND, TOPIC_STATE, type Group, type GroupReview, type HomeOffering, type Offering } from "./types";

const Say = ({ msg }: { msg: { ok: boolean; text: string } | null }) => msg && <Note ok={msg.ok}>{msg.text}</Note>;
const warn = (words: React.ReactNode) => <span className="kc-word"><Icon name="warning-circle" size={18} />{words}</span>;
const good = (words: React.ReactNode) => <span className="kc-word"><Sign kind="ok" size={18} />{words}</span>;
const BACK = { href: "/dashboard/projects", label: "Projects" };

export function MyProjects({ list }: { list: HomeOffering[] }) {
  return (
    <div>
      <PageHead title="Projects" />
      <Records label="My projects" none="No project for you this semester yet."
        columns={[{ label: "Project" }, { label: "Course", width: "22%" }, { label: "Semester", width: "22%", wide: true }, { label: "Coordinator", width: "16%", wide: true }, { label: "Group", width: "14%" }, { label: "Status", width: "9%" }]}
        rows={list.map((o) => ({ id: o.id, name: o.title, href: `/dashboard/projects/${o.id}`,
          cells: [o.title, `${o.course}, ${o.credits} credits`, `${o.semester}, ${day(o.starts_on)} to ${day(o.ends_on)}`, o.coordinator ?? "", o.my_group ? "In a group" : <span key="g">{warn("Not in a group")}</span>, o.status === "open" ? "Open" : "Closed"] }))} />
    </div>
  );
}

// ------------------------------------------------------------ before there is a group
export function ProjectWithoutGroup({ o, many }: { o: Offering; many: boolean }) {
  const { pending, msg, run } = useRun();
  const s = o.settings, asked = o.me.requested ?? [];
  const forming = o.status === "open" && s.formation === "students";
  const dates: [string, string][] = [];
  if (s.groups_by) dates.push(["Form your group by", s.groups_by]);
  if (s.topics_by) dates.push(["Send your topic by", s.topics_by]);
  if (s.prefs_by) dates.push(["Choose guides by", s.prefs_by]);
  for (const r of o.reviews) {
    if (r.held_on) dates.push([r.name, r.held_on]);
    if (r.submit_kind && r.submit_by) dates.push([`${FILE_KIND[r.submit_kind] ?? r.submit_kind} due`, r.submit_by]);
  }
  return (
    <div>
      <PageHead title={o.title} back={many ? BACK : undefined}>
        {forming && <Btn kind="primary" icon="plus" disabled={pending} onClick={() => run(() => createGroup(o.id, "", null))}>Start a group</Btn>}
      </PageHead>
      <FactBlocks facts={[["Course", `${o.course.code} ${o.course.name}`], ["Credits", o.course.credits], ["Group size", s.min_size === s.max_size ? s.max_size : `${s.min_size} to ${s.max_size} students`], ["Form your group by", forming && s.groups_by && day(s.groups_by)]]} />
      {msg && <div className="mb-4"><Say msg={msg} /></div>}
      <div className="space-y-9">
        {!forming ? <None>{o.status === "closed" ? "This project is closed." : "Your head of department puts students in groups. You will see your group here."}</None> : (
          <Records label="Groups" title="Groups you can join" none="No group yet." search={o.groups.length > 10 ? "Group, title or a member" : undefined}
            columns={[{ label: "Group", width: "18%" }, { label: "Title" }, { label: "Members", width: "32%" }, { label: "Size", width: "10%", wide: true }, { label: "Join", width: "16%", wide: true }]}
            rows={o.groups.map((g) => {
              const full = g.size >= s.max_size, names = (g.members ?? []).map((m) => m.name).join(", ");
              const act = (main: boolean) => asked.includes(g.id) ? <Btn size={main ? 32 : 28} disabled={pending} onClick={() => run(() => leaveGroup(g.id))}>Take back</Btn>
                : full ? <span>Full</span> : <Btn size={main ? 32 : 28} kind={main ? "primary" : "secondary"} disabled={pending} onClick={() => run(() => joinGroup(g.id))}>Ask to join</Btn>;
              return { id: g.id, name: g.name, find: `${g.title ?? ""} ${names}`, cells: [g.name, g.title ?? "", names, `${g.size}/${s.max_size}`, <span key="j">{act(false)}</span>],
                body: <><Facts facts={[["Title", g.title], ["Members", names], ["Size", `${g.size}/${s.max_size}`], ["You", asked.includes(g.id) && "Asked to join"]]} /><Say msg={msg} /></>, foot: act(true) };
            })} />
        )}
        {(dates.length > 0 || o.topics.length > 0) && (
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
            {dates.length > 0 && <section><h2 className="t-h2 mb-3 text-ink-900">Dates</h2><Dates dates={dates} /></section>}
            {o.topics.length > 0 && (
              <Records label="Topics faculty offer" title="Topics faculty offer" columns={[{ label: "Topic" }, { label: "Domain", width: "24%" }, { label: "Offered by", width: "24%" }, { label: "Status", width: "13%" }]}
                rows={o.topics.map((t) => ({ id: t.id, name: t.title, cells: [t.title, t.domain ?? "", t.by ? <StaffName key="by" id={t.by_id} name={t.by} /> : "", t.taken ? "Taken" : "Free"],
                  body: <><Facts facts={[["Domain", t.domain], ["Offered by", t.by && <StaffName key="by" id={t.by_id} name={t.by} />], ["Status", t.taken ? "Taken" : "Free"]]} />{t.abstract && <p className="whitespace-pre-line text-[14px] leading-[22px] text-ink-900">{t.abstract}</p>}</> }))} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const Dates = ({ dates }: { dates: [string, string][] }) => (
  <table className="w-full" aria-label="Dates"><thead><tr><th scope="col">What</th><th scope="col">Date</th></tr></thead><tbody>{dates.map(([k, v], i) => <tr key={i}><th scope="row">{k}</th><td>{day(v)}</td></tr>)}</tbody></table>
);

// ------------------------------------------------------------ the student's own group
export function MyGroup({ g, many }: { g: Group; many: boolean }) {
  const open = g.offering_status === "open", member = g.me.member && open;
  const canTopic = member && g.topic_state !== "approved";
  const canGuides = member && !g.guide && g.guides.length > 0;
  const mine = (r: GroupReview) => r.marks.find((m) => m.student_id === g.me.student_id);
  const got = (r: GroupReview) => { const m = mine(r); return !r.released ? "Not shown yet" : !m ? "No marks for you" : m.absent ? "Absent" : `${m.total}/${r.max_marks}`; };
  const bad = g.status === "Topic returned" || g.status === "Needs guide";
  const sent = g.topic_state === "proposed";
  const addFile = (main: boolean) => <PanelButton label="Add a file" icon="upload-simple" kind={main ? "primary" : "secondary"}><FileForm g={g} /></PanelButton>;
  return (
    <div>
      <PageHead title={g.title ?? g.name} back={many ? BACK : undefined}>
        {canGuides && <PanelButton label="Choose guides" kind="secondary"><GuideForm g={g} /></PanelButton>}
        {canTopic && <PanelButton label={g.topic_state === "none" ? "Send your topic" : "Change the topic"} kind={sent ? "secondary" : "primary"}><TopicForm g={g} /></PanelButton>}
        {member && (!canTopic || sent) && addFile(true)}
      </PageHead>
      <FactBlocks facts={[["Status", bad ? warn(g.status) : g.closed_at ? good(g.status) : g.status], ["Group", g.name], ["Guide", g.guide ? <StaffName key="g" id={g.guide.id} name={g.guide.name} /> : "Not allotted yet"], ["Project", open ? g.offering : `${g.offering}, closed`]]} />
      {g.topic_state === "returned" && g.topic_note && <p role="alert" className="kc-warn mb-6"><Icon name="warning-circle" size={18} />Topic sent back: {g.topic_note}</p>}
      <div className="space-y-9">
        <div className="grid items-start gap-8 lg:grid-cols-2">
          <section>
            <h2 className="t-h2 mb-3 text-ink-900">Topic and guide</h2>
            <Facts facts={[
              ["Topic", g.title ?? `No topic yet${g.settings.topics_by ? `. Send it by ${day(g.settings.topics_by)}` : ""}`], ["Approval", g.title && (g.topic_state === "approved" ? good(TOPIC_STATE.approved) : TOPIC_STATE[g.topic_state])],
              ["Domain", g.domain], ["Industry", g.industry && `Done with ${g.company}`], ["Abstract", g.abstract && <span key="a" className="whitespace-pre-line">{g.abstract}</span>],
              ["Guide", g.guide && <StaffName key="g" id={g.guide.id} name={g.guide.name}>{g.guide.name}{g.guide.state === "proposed" ? ", waiting for the HoD to confirm" : ""}</StaffName>], ["Co-guide", g.co_guide && <StaffName key="c" id={g.co_guide.id} name={g.co_guide.name} />], ["External guide", g.external_guide && `${g.external_guide}${g.external_org ? `, ${g.external_org}` : ""}`],
              ["Guide choices", !g.guide && g.prefs.length > 0 && <span key="p">{g.prefs.map((p) => <span key={p.id} className="block py-0.5"><StaffName id={p.id} name={p.name} /></span>)}</span>],
              ["Similarity", g.similarity != null && <span key="s">{g.similarity > g.similarity_limit ? warn(`${g.similarity}%, limit ${g.similarity_limit}%`) : `${g.similarity}%, limit ${g.similarity_limit}%`}{g.similarity_by || g.similarity_at ? <span className="block">Recorded{g.similarity_by ? <> by <StaffFace id={g.similarity_by_id} name={g.similarity_by} size={20} /> {g.similarity_by}</> : ""}{g.similarity_at ? ` on ${day(g.similarity_at)}` : ""}</span> : null}</span>],
            ]} />
          </section>
          <Members g={g} />
        </div>
        {g.reviews.length > 0 && (
          <Records label="Reviews" title="Reviews"
            columns={[{ label: "Review" }, { label: "When", width: "18%" }, { label: "Where", width: "16%", wide: true }, { label: "To hand in", width: "24%" }, { label: "My marks", width: "16%" }]}
            rows={g.reviews.map((r) => {
              const m = mine(r), at = r.slot?.at ? when(r.slot.at) : r.held_on ? day(r.held_on) : "Date not set";
              const hand = r.submit_kind && r.submit_by ? `${FILE_KIND[r.submit_kind] ?? r.submit_kind} by ${day(r.submit_by)}` : "";
              return { id: r.id, name: r.name, cells: [r.name, at, r.slot?.venue ?? "", hand, got(r)],
                body: <><Facts facts={[["When", at], ["Where", r.slot?.venue], ["To hand in", hand], ["Panel", r.slot?.panel.join(", ")], ["External examiner", r.slot?.examiner && `${r.slot.examiner}${r.slot.examiner_org ? `, ${r.slot.examiner_org}` : ""}`], ["Out of", r.max_marks], ["My marks", got(r)]]} />
                  {r.released && m && !m.absent && m.scores && <Facts facts={r.criteria.map((c, i) => [c.label, `${m.scores?.[i] ?? ""}/${c.max}`])} />}
                  {r.released && m?.remark && <p className="text-[14px] text-ink-900">{m.remark}</p>}</> };
            })} />
        )}
        <Records label="Files" title="Files" none="No files yet." right={member && canTopic && !sent && addFile(false)}
          columns={[{ label: "File" }, { label: "Kind", width: "15%" }, { label: "For", width: "15%", wide: true }, { label: "Added by", width: "17%", wide: true }, { label: "Added", width: "17%" }, { label: "On time", width: "10%" }]}
          rows={g.files.map((f) => ({ id: f.id, name: f.name, cells: [f.name, FILE_KIND[f.kind] ?? f.kind, f.review ?? "", f.by ? <Adder key="by" f={f} /> : "", when(f.at), f.late ? <span key="l">{warn("Late")}</span> : ""],
            body: <OneFile f={f} canRemove={f.mine} /> }))} />
        {g.settings.log_on && (
          <Records label="Weekly log" title="Weekly log" none="No entries yet." right={member && <PanelButton label="Write this week" kind="secondary" icon="pencil-simple"><LogForm g={g} /></PanelButton>}
            columns={[{ label: "Week of", width: "14%" }, { label: "Student", width: "18%" }, { label: "Done" }, { label: "Guide's comment", width: "26%" }]}
            rows={g.logs.map((l) => ({ id: l.id, name: `Week of ${day(l.week_of)}, ${l.student}`, group: l.week_of, cells: [day(l.week_of), <StudentName key="s" id={l.student_id} name={l.student} />, <span key="d" className="line-clamp-2">{l.done}</span>, l.comment ? <span key="c" className="line-clamp-2">{l.comment}</span> : ""],
              body: <Facts facts={[["Done", <span key="d" className="whitespace-pre-line">{l.done}</span>], ["Next", l.next], ["Guide", l.comment && (l.comment_by ? <StaffName key="c" id={l.comment_by_id} name={l.comment_by} size={24}>{`${l.comment} (${l.comment_by})`}</StaffName> : l.comment)]]} /> }))} />
        )}
      </div>
    </div>
  );
}

function Members({ g }: { g: Group }) {
  const router = useRouter();
  const { pending, msg, run } = useRun();
  const [asking, setAsking] = useState(false);
  const members = g.members.filter((m) => m.state === "member"), requests = g.me.leader ? g.members.filter((m) => m.state === "requested") : [];
  return (
    <section>
      <h2 className="t-h2 mb-3 text-ink-900">Members {members.length}/{g.settings.max_size}</h2>
      <table className="w-full" aria-label="Members">
        <thead><tr><th scope="col">Name</th><th scope="col">Admission number</th><th scope="col">Role</th></tr></thead>
        <tbody>
          {members.map((m) => <tr key={m.id}><th scope="row"><StudentName id={m.id} name={m.name} /></th><td>{m.adm}</td><td>{m.leader ? "Leader" : "Member"}</td></tr>)}
          {requests.map((m) => (
            <tr key={m.id}><th scope="row"><StudentName id={m.id} name={m.name} /></th><td>{m.adm}</td>
              <td><span className="flex flex-wrap items-center gap-2">Asks to join
                <Btn size={28} disabled={pending} onClick={() => run(() => decideJoin(g.id, m.id, true))}>Add</Btn>
                <Btn size={28} kind="quiet" disabled={pending} onClick={() => run(() => decideJoin(g.id, m.id, false))}>Decline</Btn></span></td></tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 space-y-3">
        {members.length < g.settings.min_size && <p className="kc-warn"><Icon name="warning-circle" size={18} />A group needs at least {g.settings.min_size}.</p>}
        {g.me.member && g.offering_status === "open" && g.guide?.state !== "confirmed" && <Btn size={28} kind="danger" onClick={() => setAsking(true)}>Leave the group</Btn>}
        {!asking && <Say msg={msg} />}
      </div>
      <ConfirmDialog open={asking} title="Leave this group?" confirm="Leave" keep="Stay" busy={pending} error={msg && !msg.ok ? msg.text : null} onClose={() => setAsking(false)}
        onConfirm={() => run(() => leaveGroup(g.id), (r) => { if (r.ok) { setAsking(false); router.push(`/dashboard/projects/${g.offering_id}`); } })} />
    </section>
  );
}

function OneFile({ f, canRemove }: { f: Group["files"][number]; canRemove: boolean }) {
  const { pending, msg, run } = useRun();
  const close = useClosePanel();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Facts facts={[["Kind", FILE_KIND[f.kind] ?? f.kind], ["For", f.review], ["Added by", f.by && <Adder key="by" f={f} />], ["Added", when(f.at)], ["Size", size(f.size)], ["On time", f.late && warn("Late")]]} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="primary" icon="download-simple" disabled={pending} onClick={() => run(async () => { const r = await projectFileLink(f.id); if (!r.ok) return r; window.location.assign(r.url); return { ok: true, message: "Opening." }; })}>Open the file</Btn>
        {canRemove && <Btn kind="danger" icon="trash" disabled={pending} onClick={() => setAsking(true)}>Remove</Btn>}
      </div>
      {!asking && <Say msg={msg} />}
      <ConfirmDialog open={asking} title={`Remove ${f.name}?`} confirm="Remove" busy={pending} error={msg && !msg.ok ? msg.text : null} onClose={() => setAsking(false)}
        onConfirm={() => run(() => deleteProjectFile(f.id), (r) => { if (r.ok) { setAsking(false); close(); } })} />
    </>
  );
}

function TopicForm({ g }: { g: Group }) {
  const { pending, msg, run } = useRun();
  const pickable = g.settings.topics !== "propose" && g.topics.length > 0;
  const [mode, setMode] = useState<"own" | "pick">(pickable && (g.topic_id || g.settings.topics === "pick") ? "pick" : "own");
  const [industry, setIndustry] = useState(g.industry);
  const send = (f: FormData) => run(() => sendTopic(g.id, mode === "pick" ? Number(f.get("topic")) || null : null, String(f.get("title") ?? ""), String(f.get("abstract") ?? ""), String(f.get("domain") ?? ""), industry, String(f.get("company") ?? "")));
  return (
    <form action={send} className="space-y-5">
      {g.settings.topics_by && <p className="text-[14px] text-ink-900">Send it by {day(g.settings.topics_by)}.</p>}
      {g.settings.topics === "both" && pickable && <Choices label="Whose topic" options={[{ value: "own", label: "Our own topic" }, { value: "pick", label: "A faculty topic" }]} value={mode} onChange={(v) => setMode(v[0] as "own" | "pick")} />}
      {mode === "pick" ? (
        <Field label="Faculty topic" htmlFor="tp-topic">
          <Select id="tp-topic" name="topic" required defaultValue={g.topic_id ?? ""}><option value="" disabled>Choose</option>{g.topics.map((t) => <option key={t.id} value={t.id}>{t.title}{t.by ? ` (${t.by})` : ""}</option>)}</Select>
        </Field>
      ) : <Field label="Title" htmlFor="tp-title"><Input id="tp-title" name="title" required minLength={3} maxLength={200} defaultValue={g.topic_id ? "" : g.title ?? ""} /></Field>}
      <Field label="Domain" htmlFor="tp-domain"><Input id="tp-domain" name="domain" maxLength={80} defaultValue={g.domain ?? ""} placeholder="Machine learning, IoT, web" /></Field>
      <Field label="Abstract" htmlFor="tp-abs"><Textarea id="tp-abs" name="abstract" rows={5} maxLength={3000} defaultValue={g.abstract ?? ""} /></Field>
      <Checkbox label="Done with a company" checked={industry} onChange={(e) => setIndustry(e.target.checked)} />
      {industry && <Field label="Company" htmlFor="tp-company"><Input id="tp-company" name="company" required maxLength={120} defaultValue={g.company ?? ""} /></Field>}
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Send for approval" working="Sending" done="Sent" />
      <Say msg={msg} />
    </form>
  );
}

function GuideForm({ g }: { g: Group }) {
  const { pending, msg, run } = useRun();
  const [prefs, setP] = useState<string[]>(Array.from({ length: g.settings.pref_count }, (_, i) => String(g.prefs[i]?.id ?? "")));
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => setPrefs(g.id, prefs.filter(Boolean).map(Number))); }}>
      <p className="text-[14px] text-ink-900">Best first{g.settings.prefs_by ? `, by ${day(g.settings.prefs_by)}` : ""}. Guides are given by choice and by how many groups each can take.</p>
      {prefs.map((v, i) => (
        <Field key={i} label={`Choice ${i + 1}`} htmlFor={`gd-${i}`}>
          <Select id={`gd-${i}`} value={v} required={i === 0} onChange={(e) => setP((x) => x.map((y, k) => (k === i ? e.target.value : y)))}>
            <option value="">{i === 0 ? "Choose" : "None"}</option>
            {g.guides.filter((s) => s.id === Number(v) || !prefs.includes(String(s.id))).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
      ))}
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Save choices" working="Saving" done="Saved" disabled={!prefs[0]} />
      <Say msg={msg} />
    </form>
  );
}

function FileForm({ g }: { g: Group }) {
  const { pending, msg, run, setMsg } = useRun();
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState("synopsis");
  const input = useRef<HTMLInputElement>(null);
  const [review, setReview] = useState("");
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
    } catch { setMsg({ ok: false, text: "The upload did not finish. Try again." }); } finally { setBusy(false); }
  };
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void upload(); }}>
      <Field label="What it is"><Choices label="What it is" options={["synopsis", "report", "presentation", "other"].map((k) => ({ value: k, label: FILE_KIND[k] }))} value={kind} onChange={(v) => setKind(v[0])} /></Field>
      {g.reviews.length > 0 && <Field label="For" htmlFor="fl-review"><Select id="fl-review" value={review} onChange={(e) => setReview(e.target.value)}><option value="">No review</option>{g.reviews.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>}
      <Field label="File" htmlFor="fl-file" hint="PDF, PowerPoint, Word or ZIP, up to 25 MB"><input ref={input} id="fl-file" type="file" required accept=".pdf,.ppt,.pptx,.doc,.docx,.zip" className="block w-full text-[14px]" /></Field>
      <StateButton type="submit" state={busy || pending ? "working" : "ready"} ready="Add the file" working="Uploading" done="Added" />
      <Say msg={msg} />
    </form>
  );
}

function LogForm({ g }: { g: Group }) {
  const { pending, msg, run } = useRun();
  const [k, setK] = useState(0);
  return (
    <form key={k} className="space-y-5" action={(f) => run(() => saveLog(g.id, String(f.get("week") ?? ""), String(f.get("done") ?? ""), String(f.get("next") ?? "")), (r) => { if (r.ok) setK((x) => x + 1); })}>
      <Field label="What I did" htmlFor="lg-done"><Textarea id="lg-done" name="done" rows={5} maxLength={2000} required /></Field>
      <Field label="Next steps" htmlFor="lg-next"><Input id="lg-next" name="next" maxLength={1000} /></Field>
      <Field label="Week of" htmlFor="lg-week" hint="Leave empty for this week"><Input id="lg-week" name="week" type="date" className="w-48" /></Field>
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Save" working="Saving" done="Saved" />
      <Say msg={msg} />
    </form>
  );
}
