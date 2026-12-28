"use client";
// One project group for its staff (the coordinator, the HoD, the guide, the panel): where it stands and its topic first, then the
// reviews, files and weekly log as tables. Marks, comments and every change open at the side. Students have student-project.tsx.
import { StaffName, StudentName, StudentFace } from "@/ui/student-name";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { day } from "@/components/graduation/bits";
import { PickOne } from "@/components/lead/pick";
import { FactBlocks, Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, useAct } from "@/components/student/records";
import { FilePick } from "@/components/student/file-pick";
import { Btn, BtnRow, Fld, Input, Note, PageHead, Select, Textarea } from "@/ui/parts";
import { Checkbox, Choices, ConfirmDialog, SidePanel } from "@/ui/kit";
import {
  addProjectFile, closeGroup, commentLog, decideJoin, decideTopic, deleteGroup, deleteProjectFile, projectFileLink, saveMarks,
  sendTopic, setMembers, setPrefs, setSimilarity, signProjectFile, type MarkInput,
} from "@/app/dashboard/projects/actions";
import { Stands } from "./offering";
import { size, when } from "./shared";
import { Adder } from "./adder";
import { FILE_KIND, TOPIC_STATE, type Group, type GroupReview } from "./types";

type Act = ReturnType<typeof useAct>;
type P = { g: Group; act: Act; done: () => void };
const Oops = ({ act }: { act: Act }) => (act.problem ? <Note ok={false}>{act.problem}</Note> : null);
const inGroup = (g: Group) => g.members.filter((m) => m.state === "member");

export function GroupView({ g }: { g: Group }) {
  const router = useRouter(), act = useAct(), { pending, run, setProblem } = act;
  const [open, setOpen] = usePanelOpen<string>(null);
  const [ask, setAsk] = useState<"group" | "file" | null>(null);
  const show = (k: string | null) => { setProblem(null); setOpen(k); }, shut = () => show(null);
  const mgr = g.me.manager, staff = mgr || g.me.guide, members = inGroup(g), asking = g.members.filter((m) => m.state === "requested");
  const id = open?.split(":")[1], review = open?.startsWith("r:") ? g.reviews.find((r) => String(r.id) === id) : null, file = open?.startsWith("f:") ? g.files.find((f) => String(f.id) === id) : null, log = open?.startsWith("l:") ? g.logs.find((l) => String(l.id) === id) : null;
  const hasMarks = g.reviews.some((r) => r.marks.length > 0), over = g.similarity != null && g.similarity > g.similarity_limit;
  return (
    <div>
      <PageHead title={g.name} back={{ href: `/dashboard/projects/${g.offering_id}`, label: g.offering }}>
        {mgr && <Btn icon="students" onClick={() => show("members")}>Members</Btn>}
        {staff && <Btn onClick={() => show("similarity")}>Similarity check</Btn>}
        {mgr && <Btn kind={g.closed_at ? "secondary" : "primary"} disabled={pending} onClick={() => run(() => closeGroup(g.id, !g.closed_at))}>{g.closed_at ? "Open again" : "Mark completed"}</Btn>}
      </PageHead>
      {act.problem && !open && !ask && <div className="mb-4"><Note ok={false}>{act.problem}</Note></div>}
      <FactBlocks facts={[["Stands at", <Stands key="s" word={g.status} />], ["Project", g.offering_status === "closed" && "Closed"], ["Guide", g.guide ? <StaffName key="g" id={g.guide.id} name={g.guide.name}>{g.guide.name}{g.guide.state === "proposed" ? ", for the HoD to confirm" : ""}</StaffName> : "Not allotted yet"], ["Co-guide", g.co_guide && <StaffName key="c" id={g.co_guide.id} name={g.co_guide.name} />], ["External guide", g.external_guide && `${g.external_guide}${g.external_org ? `, ${g.external_org}` : ""}`],
        ["Members", <span key="m">{members.map((m) => <span key={m.id} className="block py-0.5"><StudentName id={m.id} name={m.name}>{m.name}{m.leader ? " (leader)" : ""}</StudentName></span>)}{members.length < g.settings.min_size && <State kind="act" word={`Needs at least ${g.settings.min_size}`} />}</span>],
        ["Similarity", g.similarity == null ? "Not checked yet" : over ? <State key="o" kind="act" word={`${g.similarity}%, limit ${g.similarity_limit}%`} /> : `${g.similarity}%, limit ${g.similarity_limit}%`]]} />

      {(g.me.leader || mgr) && asking.length > 0 && <section aria-label="Asking to join" className="mt-8"><h2 className="ct-h2 mb-3">Asking to join</h2>
        <ul className="space-y-2">{asking.map((m) => <li key={m.id} className="flex flex-wrap items-center gap-3 rounded-[8px] bg-panel py-2 pl-4 pr-2"><span className="min-w-0 flex-1"><StudentName id={m.id} name={m.name}><b className="font-semibold">{m.name}</b> ({m.adm})</StudentName></span>
          <Btn disabled={pending} onClick={() => run(() => decideJoin(g.id, m.id, false))}>Decline</Btn><Btn disabled={pending} onClick={() => run(() => decideJoin(g.id, m.id, true))}>Add</Btn></li>)}</ul></section>}

      <section aria-label="Topic" className="mt-8">
        <div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="ct-h2 mr-auto">Topic</h2>
          {mgr && !g.guide && g.guides.length > 0 && <Btn onClick={() => show("prefs")}>Guide choices</Btn>}
          {staff && <Btn icon="edit" onClick={() => show("topic")}>{g.title ? "Change the topic" : "Enter the topic"}</Btn>}
          {staff && g.topic_state === "proposed" && <><Btn disabled={pending} onClick={() => show("back")}>Send back</Btn><Btn disabled={pending} onClick={() => run(() => decideTopic(g.id, true, ""))}>Approve</Btn></>}</div>
        <div className="rounded-[8px] bg-panel p-5">
          {g.title ? <><h3 className="text-[16px] font-semibold">{g.title}</h3>{g.abstract && <p className="mt-2 whitespace-pre-line">{g.abstract}</p>}
            <div className="mt-4"><Facts facts={[["Status", TOPIC_STATE[g.topic_state]], ["What to change", g.topic_state === "returned" && g.topic_note], ["Domain", g.domain], ["Company", g.industry && g.company]]} /></div></>
            : <p>No topic yet{g.settings.topics_by ? `. It is due by ${day(g.settings.topics_by)}.` : "."}</p>}
          {!g.guide && !mgr && g.prefs.length > 0 && <div className="mt-4"><Facts facts={[["Guide choices", <span key="p">{g.prefs.map((p) => <span key={p.id} className="block py-0.5"><StaffName id={p.id} name={p.name} /></span>)}</span>]]} /></div>}
        </div>
      </section>

      {g.reviews.length > 0 && <Records title="Reviews" named rows={g.reviews} rowKey={(r) => `r:${r.id}`} name={(r) => r.name} none="No reviews" open={open} onOpen={show}
        cols={[{ head: "Review", cell: (r) => r.name, lead: true }, { head: "When", cell: (r) => (r.slot?.at ? when(r.slot.at) : r.held_on ? day(r.held_on) : "Not set"), width: "17%" }, { head: "Venue", cell: (r) => r.slot?.venue ?? "", width: "13%" }, { head: "File due", cell: (r) => (r.submit_kind && r.submit_by ? `${FILE_KIND[r.submit_kind]}, ${day(r.submit_by)}` : ""), width: "21%" }, { head: "Out of", cell: (r) => r.max_marks, align: "r", width: "8%" },
          { head: "Marks", cell: (r) => (r.marks.length ? `${r.marks.length}/${members.length} entered` : r.can_mark && !g.closed_at ? <State kind="act" word="To mark" /> : "Not entered"), width: "17%" }]} />}
      <Records title="Files" named rows={g.files} rowKey={(f) => `f:${f.id}`} name={(f) => f.name} none="No files yet" open={open} onOpen={show} right={staff && <Btn icon="upload-simple" onClick={() => show("upload")}>Add a file</Btn>}
        cols={[{ head: "File", cell: (f) => f.name, lead: true }, { head: "Kind", cell: (f) => FILE_KIND[f.kind] ?? f.kind, width: "16%" }, { head: "For", cell: (f) => f.review ?? "", width: "14%" }, { head: "Added by", cell: (f) => (f.by ? <Adder f={f} /> : ""), width: "17%" }, { head: "Added", cell: (f) => (f.late ? <State kind="act" word={`${when(f.at)}, late`} /> : when(f.at)), width: "20%" }]} />
      {g.settings.log_on && <Records title="Weekly log" named rows={g.logs} rowKey={(l) => `l:${l.id}`} name={(l) => `${l.student}, week of ${day(l.week_of)}`} none="No entries yet" open={open} onOpen={show}
        cols={[{ head: "Week of", cell: (l) => day(l.week_of), width: "13%" }, { head: "Student", cell: (l) => <StudentName id={l.student_id} name={l.student} />, width: "19%", lead: true }, { head: "Work done", cell: (l) => <span className="line-clamp-2">{l.done}</span> }, { head: "Comment", cell: (l) => <span className="line-clamp-2">{l.comment ?? ""}</span>, width: "26%" }]} />}

      <SidePanel open={!!review} onClose={shut} title={review?.name ?? ""}>{review && <Review key={review.id} g={g} r={review} act={act} />}</SidePanel>
      <SidePanel open={!!file} onClose={shut} title={file?.name ?? ""} foot={file && <>{(file.mine || mgr) && <Btn disabled={pending} onClick={() => { setProblem(null); setAsk("file"); }}>Remove</Btn>}<Btn kind="primary" icon="download" disabled={pending} onClick={() => act.make(async () => { const r = await projectFileLink(file.id); if (!r.ok) return r.error; window.location.assign(r.url); })}>Open the file</Btn></>}>
        {file && <div className="space-y-6"><Facts facts={[["Kind", FILE_KIND[file.kind] ?? file.kind], ["For", file.review], ["Added by", file.by && <Adder key="by" f={file} />], ["Added", when(file.at)], ["Size", size(file.size)], ["Handed in", file.late && "Late"]]} />{!ask && <Oops act={act} />}</div>}
      </SidePanel>
      <SidePanel open={!!log} onClose={shut} title={log ? `${log.student}, week of ${day(log.week_of)}` : ""}>{log && <Log key={log.id} l={log} staff={staff} act={act} done={shut} />}</SidePanel>
      <SidePanel open={open === "topic" && staff} onClose={shut} title="Topic"><Topic g={g} act={act} done={shut} /></SidePanel>
      <SidePanel open={open === "back" && staff} onClose={shut} title="Send the topic back"><SendBack g={g} act={act} done={shut} /></SidePanel>
      <SidePanel open={open === "prefs" && mgr} onClose={shut} title="Guide choices"><Prefs g={g} act={act} done={shut} /></SidePanel>
      <SidePanel open={open === "upload" && staff} onClose={shut} title="Add a file"><Upload g={g} act={act} done={shut} /></SidePanel>
      <SidePanel open={open === "similarity" && staff} onClose={shut} title="Similarity check"><Similarity g={g} act={act} done={shut} /></SidePanel>
      <SidePanel open={open === "members" && mgr} onClose={shut} title="Members" foot={!hasMarks && <Btn kind="danger" disabled={pending} onClick={() => { setProblem(null); setAsk("group"); }}>Remove the group</Btn>}><Members g={g} act={act} done={shut} /></SidePanel>
      <ConfirmDialog open={!!ask} onClose={() => setAsk(null)} title={ask === "group" ? "Remove this group?" : "Remove this file?"} confirm="Remove" busy={pending} error={act.problem}
        onConfirm={() => (ask === "group" ? run(() => deleteGroup(g.id), () => router.push(`/dashboard/projects/${g.offering_id}?tab=groups`)) : file && run(() => deleteProjectFile(file.id), () => { setAsk(null); shut(); }))} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

// ------------------------------------------------------------ one review: when, who, and the marks of each member
function Review({ g, r, act }: { g: Group; r: GroupReview; act: Act }) {
  const members = inGroup(g), can = r.can_mark && !g.closed_at;
  const [rows, setRows] = useState<MarkInput[]>(members.map((m) => {
    const k = r.marks.find((x) => x.student_id === m.id);
    return { student_id: m.id, scores: k?.scores ?? r.criteria.map(() => null), absent: k?.absent ?? false, remark: k?.remark ?? "" };
  }));
  const set = (i: number, p: Partial<MarkInput>) => setRows((x) => x.map((y, k) => (k === i ? { ...y, ...p } : y)));
  return (
    <div className="space-y-6">
      <Facts facts={[["When", r.slot?.at ? when(r.slot.at) : r.held_on ? day(r.held_on) : "Not set"], ["Venue", r.slot?.venue], ["Panel", r.slot?.panel.join(", ")], ["External examiner", r.slot?.examiner && `${r.slot.examiner}${r.slot.examiner_org ? `, ${r.slot.examiner_org}` : ""}`], ["File due", r.submit_kind && r.submit_by && `${FILE_KIND[r.submit_kind]}, ${day(r.submit_by)}`], ["Out of", r.max_marks], ["Students", r.released ? "Can see their marks" : "Cannot see their marks"]]} />
      {members.map((m, i) => {
        const row = rows[i], k = r.marks.find((x) => x.student_id === m.id), total = (row.scores ?? []).reduce<number>((a, v) => a + (v ?? 0), 0);
        return (
          <section key={m.id} aria-label={m.name} className="space-y-4 rounded-[8px] bg-panel p-4">
            <h3 className="flex items-center justify-between gap-3 text-[16px] font-semibold"><StudentName id={m.id} name={m.name} /><span className="tabular-nums">{can ? (row.absent ? "Absent" : `${total}/${r.max_marks}`) : k ? (k.absent ? "Absent" : `${k.total}/${r.max_marks}`) : "No marks"}</span></h3>
            {can ? <>
              <Checkbox label="Absent" checked={row.absent} onChange={(e) => set(i, { absent: e.target.checked })} />
              {!row.absent && <div className="grid grid-cols-2 gap-4">{r.criteria.map((c, j) => (
                <Fld key={j} label={`${c.label}, of ${c.max}`} htmlFor={`mk-${m.id}-${j}`}><Input id={`mk-${m.id}-${j}`} type="number" min={0} max={c.max} step={0.5} value={row.scores?.[j] ?? ""} onChange={(e) => set(i, { scores: (row.scores ?? r.criteria.map(() => null)).map((v, x) => (x === j ? (e.target.value === "" ? null : Number(e.target.value)) : v)) })} /></Fld>))}</div>}
              <Fld label="Remark" htmlFor={`mk-${m.id}-r`}><Input id={`mk-${m.id}-r`} maxLength={300} value={row.remark} onChange={(e) => set(i, { remark: e.target.value })} /></Fld>
            </> : k && <Facts facts={[...(k.absent ? [] : r.criteria.map((c, j): [string, React.ReactNode] => [`${c.label}, of ${c.max}`, k.scores?.[j] ?? null])), ["Remark", k.remark]]} />}
          </section>
        );
      })}
      <Oops act={act} />
      {can && <BtnRow align="start"><Btn kind="primary" disabled={act.pending} onClick={() => act.run(() => saveMarks(r.id, g.id, rows))}>{act.pending ? "Saving" : "Save marks"}</Btn><span>Members left empty are skipped.</span></BtnRow>}
    </div>
  );
}

function Log({ l, staff, act, done }: { l: Group["logs"][number]; staff: boolean; act: Act; done: () => void }) {
  const [c, setC] = useState(l.comment ?? "");
  return (
    <div className="space-y-6">
      <section><h3 className="mb-1 text-[16px] font-semibold">Work done</h3><p className="whitespace-pre-line">{l.done}</p></section>
      {l.next && <section><h3 className="mb-1 text-[16px] font-semibold">Next steps</h3><p className="whitespace-pre-line">{l.next}</p></section>}
      {l.comment_by && <Facts facts={[["Comment by", <StaffName key="c" id={l.comment_by_id} name={l.comment_by} />], ["On", l.comment_at && when(l.comment_at)]]} />}
      {staff ? <><Fld label="Comment" htmlFor="lg-c"><Textarea id="lg-c" rows={3} maxLength={1000} value={c} onChange={(e) => setC(e.target.value)} /></Fld><Oops act={act} />
        <Btn kind="primary" disabled={act.pending || c === (l.comment ?? "")} onClick={() => act.run(() => commentLog(l.id, c), done)}>Save the comment</Btn></> : l.comment && <p className="whitespace-pre-line">{l.comment}</p>}
    </div>
  );
}

// ------------------------------------------------------------ the topic
function Topic({ g, act, done }: P) {
  const [mode, setMode] = useState<string>(g.topic_id ? "pick" : g.settings.topics === "pick" ? "pick" : "own");
  const [industry, setIndustry] = useState(g.industry), [topic, setTopic] = useState(g.topic_id ? String(g.topic_id) : "");
  const pick = mode === "pick" && g.topics.length > 0;
  const submit = (f: FormData) => act.run(() => sendTopic(g.id, mode === "pick" ? Number(topic) || null : null, String(f.get("title") ?? ""), String(f.get("abstract") ?? ""), String(f.get("domain") ?? ""), industry, String(f.get("company") ?? "")), done);
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }}>
      {g.topics.length > 0 && <Choices label="Whose topic" value={mode} onChange={([v]) => setMode(v)} options={[{ value: "own", label: "Their own topic" }, { value: "pick", label: "A faculty topic" }]} />}
      {pick ? <PickOne label="Faculty topic" placeholder="Words of the topic" options={g.topics.map((t) => ({ value: String(t.id), label: t.title, help: t.by ?? undefined }))} value={topic} onChange={setTopic} />
        : <Fld label="Title" htmlFor="tp-t"><Input id="tp-t" name="title" required minLength={3} maxLength={200} defaultValue={g.topic_id ? "" : g.title ?? ""} /></Fld>}
      <Fld label="Domain" htmlFor="tp-d"><Input id="tp-d" name="domain" maxLength={80} defaultValue={g.domain ?? ""} placeholder="Machine learning, IoT, Web" /></Fld>
      <Checkbox label="Industry project" help="Done with a company" checked={industry} onChange={(e) => setIndustry(e.target.checked)} />
      {industry && <Fld label="Company" htmlFor="tp-c"><Input id="tp-c" name="company" required maxLength={120} defaultValue={g.company ?? ""} /></Fld>}
      <Fld label="Abstract" htmlFor="tp-a"><Textarea id="tp-a" name="abstract" rows={5} maxLength={3000} defaultValue={g.abstract ?? ""} /></Fld>
      <Oops act={act} /><Btn type="submit" kind="primary" disabled={act.pending || (pick && !topic)}>Save the topic</Btn>
    </form>
  );
}

function SendBack({ g, act, done }: P) {
  const [note, setNote] = useState("");
  return <div className="space-y-5"><Fld label="What to change" htmlFor="tp-n"><Textarea required id="tp-n" rows={4} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Fld><Oops act={act} /><Btn kind="primary" disabled={act.pending || !note.trim()} onClick={() => act.run(() => decideTopic(g.id, false, note), done)}>Send back</Btn></div>;
}

function Prefs({ g, act, done }: P) {
  const [prefs, setP] = useState<string[]>(Array.from({ length: g.settings.pref_count }, (_, i) => String(g.prefs[i]?.id ?? "")));
  return (
    <div className="space-y-5">
      {prefs.map((v, i) => <Fld key={i} label={i === 0 ? "First choice" : `Choice ${i + 1}`} htmlFor={`pf-${i}`}><Select id={`pf-${i}`} value={v} required={i === 0} onChange={(e) => setP((x) => x.map((y, k) => (k === i ? e.target.value : y)))}><option value="">{i === 0 ? "Choose" : "None"}</option>
        {g.guides.filter((s) => s.id === Number(v) || !prefs.includes(String(s.id))).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Fld>)}
      <Oops act={act} /><Btn kind="primary" disabled={act.pending || !prefs[0]} onClick={() => act.run(() => setPrefs(g.id, prefs.filter(Boolean).map(Number)), done)}>Save the choices</Btn>
    </div>
  );
}

// ------------------------------------------------------------ files and the similarity check
function Upload({ g, act, done }: P) {
  const [kind, setKind] = useState("similarity"), [review, setReview] = useState(""), [file, setFile] = useState<File | null>(null);
  const send = () => file && act.run(async () => {
    const s = await signProjectFile(g.id, kind, file.type, file.size);
    if (!s.ok) return s;
    const put = await fetch(s.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
    if (!put.ok) return { ok: false as const, error: "The upload did not finish. Try again." };
    return addProjectFile(g.id, kind, review ? Number(review) : null, s.key, file.name, file.size);
  }, done, "File added.");
  return (
    <div className="space-y-5">
      <Fld label="Kind"><Choices label="Kind" value={kind} onChange={([k]) => setKind(k)} options={["similarity", "report", "synopsis", "presentation", "other"].map((k) => ({ value: k, label: FILE_KIND[k] }))} /></Fld>
      {g.reviews.length > 0 && <Fld label="For" htmlFor="fl-r"><Select id="fl-r" value={review} onChange={(e) => setReview(e.target.value)}><option value="">No review</option>{g.reviews.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Fld>}
      <Fld label="File" hint="PDF, PowerPoint, Word or ZIP, up to 25 MB"><FilePick label="File" required file={file} onPick={setFile} accept=".pdf,.ppt,.pptx,.doc,.docx,.zip" disabled={act.pending} /></Fld>
      <Oops act={act} /><Btn kind="primary" disabled={act.pending || !file} onClick={send}>{act.pending ? "Uploading" : "Upload"}</Btn>
    </div>
  );
}

function Similarity({ g, act, done }: P) {
  const [pct, setPct] = useState(g.similarity == null ? "" : String(g.similarity)), [file, setFile] = useState(g.similarity_file_id ? String(g.similarity_file_id) : "");
  const files = g.files.filter((f) => f.kind === "similarity");
  return (
    <div className="space-y-5">
      <Facts facts={[["Limit", `${g.similarity_limit}%`], ["Recorded", g.similarity != null && `${g.similarity}%`], ["Recorded by", g.similarity_by && <StaffName key="r" id={g.similarity_by_id} name={g.similarity_by} />], ["On", day(g.similarity_at)]]} />
      <Fld label="Similarity, %" hint="From the library's plagiarism tool" htmlFor="sm-p"><Input id="sm-p" className="max-w-[140px]" type="number" min={0} max={100} step={0.01} required value={pct} onChange={(e) => setPct(e.target.value)} /></Fld>
      <Fld label="Its report" hint={files.length ? undefined : "Add it first under Files, as a similarity report"} htmlFor="sm-f"><Select id="sm-f" value={file} onChange={(e) => setFile(e.target.value)}><option value="">None</option>{files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select></Fld>
      <Oops act={act} /><Btn kind="primary" disabled={act.pending || pct.trim() === ""} onClick={() => act.run(() => setSimilarity(g.id, Number(pct), Number(file) || null), done)}>Save</Btn>
    </div>
  );
}

// ------------------------------------------------------------ members, by the coordinator or HoD
function Members({ g, act, done }: P) {
  const members = inGroup(g), most = g.settings.max_size;
  const [picked, setPicked] = useState<number[]>(members.map((m) => m.id)), [q, setQ] = useState("");
  const pool = [...members.map((m) => ({ id: m.id, name: m.name, adm: m.adm })), ...(g.free ?? [])];
  const shown = pool.filter((s) => picked.includes(s.id) || `${s.name} ${s.adm}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-5">
      <p><b className="font-semibold">{picked.length}</b> chosen, {g.settings.min_size} to {most} in a group</p>
      {pool.length > 12 && <Input type="search" aria-label="Find a student" placeholder="Name or admission number" value={q} onChange={(e) => setQ(e.target.value)} />}
      <ul className="space-y-1">{shown.map((s) => <li key={s.id} className="flex items-center gap-3"><StudentFace id={s.id} name={s.name} /><Checkbox label={s.name} help={s.adm} checked={picked.includes(s.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))} /></li>)}</ul>
      <Oops act={act} /><Btn kind="primary" disabled={act.pending || picked.length > most} onClick={() => act.run(() => setMembers(g.id, picked, members.find((m) => m.leader)?.id ?? null), done)}>Save the members</Btn>
    </div>
  );
}
