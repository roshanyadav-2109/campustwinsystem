/* eslint-disable @next/next/no-img-element -- Cloudinary already serves sized images; the other is a preview of a picked file */
"use client";
// Announcements as a teacher uses them: one table, a notice opens at the side (with who has read it, when the teacher sent it),
// and posting to the teacher's classes, batch or course at the side. The head and the office keep announcements-grid.tsx.
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/provider";
import { cldImage } from "@/lib/cloudinary-url";
import type { SectionOpt } from "@/lib/data/scope";
import { emptyChoices, type NoticeChoices, type NoticeExtra } from "@/lib/notice-types";
import { createAnnouncement, signAnnouncementUpload } from "@/app/dashboard/announcements/actions";
import { postCourseAnnouncement } from "@/app/dashboard/announcements/course-actions";
import { addNoticeComment, closeNoticePoll, getNoticeComments, getNoticeReaders, moderateNoticeComment, type NoticeComment, type NoticeReaders } from "@/app/dashboard/announcements/notice-actions";
import { Answer, type StudentNotice } from "@/components/announcements/student-notices";
import type { AnnounceCourse } from "@/components/announcements/course-announcement";
import { Facts, Records, usePanelOpen, type RecordRow } from "@/components/student/record-list";
import { Btn, Fld, Input, Note, PageHead, Select, Textarea } from "@/ui/parts";
import { Bar, Checkbox, Choices, ConfirmDialog, Icon, SidePanel, StateButton } from "@/ui/kit";

const LABEL = { urgent: "Urgent", important: "Important" } as const;
type Msg = { ok: boolean; text: string } | null;

export function TeacherNotices({ title, items, sections, courses, parents, colleges }: { title: string; items: StudentNotice[]; sections: SectionOpt[]; courses: AnnounceCourse[]; parents: boolean; colleges: boolean }) {
  const [live, setLive] = useState<Record<number, Partial<NoticeExtra>>>({});
  const [write, setWrite] = usePanelOpen<boolean>(null);
  // "Post a notice" on Home opens the form
  useEffect(() => { if (window.location.hash === "#new-notice") setWrite(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const all = items.map((a) => (a.extra ? { ...a, extra: { ...a.extra, ...live[a.id] } } : a));
  const is = { new: (e: NoticeExtra | null) => !!e && !e.read && !e.sender };
  const marked = all.some((a) => a.extra?.label || a.extra?.poll);
  const rows: RecordRow[] = all.map((a) => {
    const e = a.extra, isNew = is.new(e);
    return {
      id: a.id, name: a.title, group: a.date, find: `${a.body} ${a.from} ${a.audience}`,
      tags: { show: [isNew && "new", e?.sender && "mine", e?.label, e?.poll && "polls"].filter(Boolean).join("|") },
      cells: [a.date, <span key="t" className={isNew ? "font-semibold" : undefined}>{a.title}</span>, a.from, a.audience,
        ...(marked ? [e?.label === "urgent" ? <span key="l" className="kc-word"><Icon name="warning-circle" size={18} />Urgent</span> : e?.label ? LABEL[e.label] : e?.poll ? "Poll" : ""] : []),
        e?.sender ? "Sent by me" : isNew ? <b key="n" className="font-semibold">New</b> : e ? "Read" : ""],
      body: (
        <>
          {a.imageUrl && <img src={cldImage(a.imageUrl, "c_limit,w_1000,q_auto,f_auto")} alt="" className="w-full rounded-[8px] object-contain" />}
          <p className="whitespace-pre-wrap">{a.body}</p>
          <Facts facts={[["From", a.from], ["For", a.audience], ["Sent", `${a.date}, ${a.time}`], ["Label", e?.label && LABEL[e.label]]]} />
          {e && <Opened id={a.id} extra={e} onChanged={(patch) => setLive((cur) => ({ ...cur, [a.id]: { ...cur[a.id], ...patch } }))} />}
        </>
      ),
    };
  });
  const has = (f: (e: NoticeExtra) => boolean) => all.some((a) => a.extra && f(a.extra));
  return (
    <div id="new-notice">
      <PageHead title={title}>{(sections.length > 0 || courses.length > 0) && <Btn kind="primary" icon="new" onClick={() => setWrite(true)}>New announcement</Btn>}</PageHead>
      <Records label={title} rows={rows} none="No announcements yet." search={rows.length > 10 ? "Search announcements" : undefined}
        columns={[{ label: "Date", width: "13%" }, { label: "Announcement" }, { label: "From", width: "16%" }, { label: "For", width: "20%", wide: true }, ...(marked ? [{ label: "Label", width: "12%" }] : []), { label: "Status", width: "12%" }]}
        filters={[{ key: "show", label: "Show", options: [{ value: "", label: "All" }, ...(has(is.new) ? [{ value: "new", label: "New" }] : []), ...(has((e) => e.sender) ? [{ value: "mine", label: "Sent by me" }] : []),
          ...(has((e) => e.label === "urgent") ? [{ value: "urgent", label: "Urgent" }] : []), ...(has((e) => e.label === "important") ? [{ value: "important", label: "Important" }] : []), ...(has((e) => !!e.poll) ? [{ value: "polls", label: "Polls" }] : [])] }]} />
      <SidePanel open={!!write} onClose={() => setWrite(null)} title="New announcement"><Write sections={sections} courses={courses} parents={parents} colleges={colleges} /></SidePanel>
    </div>
  );
}

// ---------------------------------------------------------------- an open notice
type Part = { id: number; extra: NoticeExtra; onChanged: (patch: Partial<NoticeExtra>) => void };
function Opened({ id, extra, onChanged }: Part) {
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!extra.sender) return <Answer id={id} extra={extra} onChanged={onChanged} />;
  return (
    <>
      <Readers id={id} />
      <Answer id={id} extra={extra} onChanged={onChanged} comments={<Moderated id={id} extra={extra} onChanged={onChanged} />} />
      {extra.poll && !extra.poll.closed && <div><Btn disabled={pending} onClick={() => start(async () => { const r = await closeNoticePoll(id); if (r.ok) onChanged({ poll: { ...extra.poll!, closed: true, show: true } }); else setErr(r.error); })}>Close the poll</Btn></div>}
      {err && <Note ok={false}>{err}</Note>}
    </>
  );
}

function Readers({ id }: { id: number }) {
  const [data, setData] = useState<NoticeReaders | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { getNoticeReaders(id).then((r) => { if (r.ok) setData(r.data); else setErr(r.error); }); }, [id]);
  if (err) return <Note ok={false}>{err}</Note>;
  if (!data) return <p>Counting readers</p>;
  const more = data.total - data.read - data.unread.length;
  return (
    <section className="space-y-2">
      <p>Read by <b className="font-semibold">{data.read} of {data.total}</b> students</p>
      <Bar pct={data.total ? (100 * data.read) / data.total : 0} label={`Read by ${data.read} of ${data.total}`} />
      {data.unread.length > 0 && <Btn size={28} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide the names" : "Who has not read it"}</Btn>}
      {open && <ul className="max-h-60 space-y-1 overflow-y-auto rounded-[8px] bg-panel px-4 py-3">{data.unread.map((u) => <li key={u.id} className="flex justify-between gap-3"><span>{u.name}</span><span>{u.admission_no}</span></li>)}{more > 0 && <li>and {more} more</li>}</ul>}
    </section>
  );
}

function Moderated({ id, extra, onChanged }: Part) {
  const [list, setList] = useState<NoticeComment[]>([]);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [gone, setGone] = useState<NoticeComment | null>(null);
  const [pending, start] = useTransition();
  const load = () => getNoticeComments(id).then((r) => { if (r.ok) setList(r.data); else setErr(r.error); });
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = (c: NoticeComment, what: "hide" | "show" | "delete") => start(async () => { const r = await moderateNoticeComment(c.id, what); setErr(r.ok ? null : r.error); setGone(null); await load(); });
  return (
    <section className="space-y-3" aria-label="Comments">
      <h3 className="t-h3 text-ink-900">Comments</h3>
      {list.length === 0 && <p>No comments yet.</p>}
      <ul className="space-y-2">{list.map((c) => (
        <li key={c.id} className="rounded-[8px] bg-panel px-4 py-3">
          <b className="font-semibold">{c.name}{c.hidden ? ", hidden from others" : ""}</b><p className="whitespace-pre-wrap">{c.body}</p>
          <span className="mt-2 flex gap-2"><Btn size={28} disabled={pending} onClick={() => act(c, c.hidden ? "show" : "hide")}>{c.hidden ? "Show again" : "Hide"}</Btn><Btn size={28} kind="danger" icon="trash" disabled={pending} onClick={() => setGone(c)}>Delete</Btn></span>
        </li>))}</ul>
      {extra.can && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await addNoticeComment(id, text); if (!r.ok) { setErr(r.error); return; } setErr(null); setText(""); await load(); onChanged({ comment_count: extra.comment_count + 1 }); }); }}>
          <Textarea aria-label="Write a comment" placeholder="Write a comment" rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          <Btn type="submit" disabled={pending || !text.trim()}>{pending ? "Saving" : "Post"}</Btn>
        </form>
      )}
      {err && <Note ok={false}>{err}</Note>}
      <ConfirmDialog open={!!gone} onClose={() => setGone(null)} onConfirm={() => gone && act(gone, "delete")} title="Delete this comment?" confirm="Delete" busy={pending}>{gone?.name}: {gone?.body}</ConfirmDialog>
    </section>
  );
}

// ---------------------------------------------------------------- writing one
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function Write({ sections, courses, parents, colleges }: { sections: SectionOpt[]; courses: AnnounceCourse[]; parents: boolean; colleges: boolean }) {
  const t = useT();
  const router = useRouter();
  const [to, setTo] = useState<"classes" | "course">(sections.length ? "classes" : "course");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [choices, setChoices] = useState<NoticeChoices>(emptyChoices);
  // one class or batch only: nothing to choose
  const [chosen, setChosen] = useState<number[]>(sections.length === 1 ? [sections[0].id] : []);
  const [course, setCourse] = useState(courses[0]?.course_id ?? 0);
  const [batches, setBatches] = useState<number[]>([]); // none = the whole course
  const [file, setFile] = useState<File | null>(null);
  const [picks, setPicks] = useState(0);
  const [stage, setStage] = useState<"" | "uploading" | "saving">("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const cur = courses.find((c) => c.course_id === course);
  const clear = () => { setTitle(""); setBody(""); setChoices(emptyChoices); setFile(null); setPicks((n) => n + 1); };

  function pick(f: File | null) {
    setMsg(null);
    if (!f) return setFile(null);
    const bad = !f.type.startsWith("image/") ? t("announce.imageWrongType") : f.size > MAX_IMAGE_BYTES ? t("announce.imageTooBig") : null;
    if (bad) { setMsg({ ok: false, text: bad }); setPicks((n) => n + 1); return; }
    setFile(f);
  }
  async function upload(f: File) {
    const ticket = await signAnnouncementUpload(f.type);
    if (!ticket.ok) throw new Error(ticket.error);
    const res = await fetch(ticket.uploadUrl, { method: "PUT", body: f, headers: { "content-type": f.type } });
    if (!res.ok) throw new Error(t("announce.imageUploadFailed"));
    return ticket.publicUrl;
  }
  const send = () => {
    setMsg(null);
    if (to === "classes" && !chosen.length) { setMsg({ ok: false, text: t("announce.needSection") }); return; }
    start(async () => {
      if (to === "course") {
        if (!cur) return;
        const r = await postCourseAnnouncement(cur.course_id, cur.semester_id, title, body, batches, choices);
        setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
        if (r.ok) { clear(); setBatches([]); router.refresh(); }
        return;
      }
      try {
        let imageUrl: string | null = null;
        if (file) { setStage("uploading"); imageUrl = await upload(file); }
        setStage("saving");
        const r = await createAnnouncement({ title, body, audience: "sections", sectionIds: chosen, imageUrl, choices });
        if (!r.ok) { setMsg({ ok: false, text: r.error ?? t("common.error") }); return; }
        clear(); if (sections.length !== 1) setChosen([]);
        setMsg({ ok: true, text: "Your announcement is posted" }); router.refresh();
      } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : t("common.error") }); } finally { setStage(""); }
    });
  };
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); send(); }}>
      {sections.length > 0 && courses.length > 0 && <Fld label="Post to"><Choices label="Post to" value={to} onChange={([v]) => { setTo(v as typeof to); setMsg(null); }} options={[{ value: "classes", label: "My batch" }, { value: "course", label: "A course" }]} /></Fld>}
      {to === "classes" ? <Classes sections={sections} chosen={chosen} onChange={setChosen} /> : (
        <>
          <Fld label="Course" htmlFor="tn-course"><Select id="tn-course" required value={course} onChange={(e) => { setCourse(Number(e.target.value)); setBatches([]); }}>{courses.map((c) => <option key={c.course_id} value={c.course_id}>{c.code} {c.name} ({c.students} students)</option>)}</Select></Fld>
          {(cur?.sections?.length ?? 0) > 1 && <Fld label="Batches" hint="Choose none to reach the whole course"><Choices label="Batches" many value={batches.map(String)} onChange={(v) => setBatches(v.map(Number))} options={cur!.sections!.map((b) => ({ value: String(b.id), label: b.label }))} /></Fld>}
          <p>The students registered for this course this semester and its teachers{parents ? ", and the parents," : ""} see it.</p>
        </>
      )}
      <Fld label="Title" htmlFor="tn-title"><Input id="tn-title" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("x.announceTitle")} /></Fld>
      <Fld label={t("feedback.message")} htmlFor="tn-body"><Textarea id="tn-body" required rows={5} value={body} onChange={(e) => setBody(e.target.value)} /></Fld>
      {to === "classes" && (
        <Fld label="Picture" htmlFor="tn-file">
          {preview && <span className="mb-2 block space-y-2"><img src={preview} alt="" className="max-h-48 w-full rounded-[8px] object-cover" /><Btn size={28} onClick={() => { setFile(null); setPicks((n) => n + 1); }}>{t("announce.removeImage")}</Btn></span>}
          <input key={picks} id="tn-file" type="file" accept="image/*" className={file ? "sr-only" : "block min-h-10 w-full text-[14px]"} onChange={(e) => pick(e.target.files?.[0] ?? null)} />
        </Fld>
      )}
      <Extras value={choices} onChange={setChoices} colleges={colleges} />
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Post" working={stage === "uploading" ? t("announce.uploading") : "Posting"} done="Posted" disabled={!title || !body} />
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </form>
  );
}

/** The teacher's classes: a whole class by one tick, or some of its sections. */
function Classes({ sections, chosen, onChange }: { sections: SectionOpt[]; chosen: number[]; onChange: (ids: number[]) => void }) {
  const t = useT();
  const classes = useMemo(() => {
    const m = new Map<number, { id: number; name: string; level: number; sections: SectionOpt[] }>();
    for (const s of sections) { const c = m.get(s.class_id) ?? { id: s.class_id, name: s.class_name, level: s.class_level, sections: [] }; c.sections.push(s); m.set(s.class_id, c); }
    return [...m.values()].sort((a, b) => a.level - b.level);
  }, [sections]);
  if (sections.length === 1) return <p>For <b className="font-semibold">{sections[0].class_name} {sections[0].name}</b></p>;
  return (
    <fieldset>
      <legend className="mb-2 font-semibold">{t("announce.sendTo")}<span className="text-down" aria-hidden> *</span></legend>
      <div className="mb-3 flex gap-2"><Btn size={28} onClick={() => onChange(sections.map((s) => s.id))}>{t("leave.selectAll")}</Btn>{chosen.length > 0 && <Btn size={28} kind="quiet" onClick={() => onChange([])}>{t("announce.clear")}</Btn>}</div>
      <ul className="max-h-72 space-y-3 overflow-y-auto">{classes.map((c) => {
        const ids = c.sections.map((s) => s.id), rest = chosen.filter((x) => !ids.includes(x));
        return (
          <li key={c.id} className="space-y-2">
            <Checkbox label={`${t("common.class")} ${c.name}${ids.length === 1 && c.sections[0].name ? ` ${c.sections[0].name}` : ""}`} checked={ids.every((x) => chosen.includes(x))} onChange={(e) => onChange(e.target.checked ? [...rest, ...ids] : rest)} />
            {ids.length > 1 && <Choices label={`${t("common.class")} ${c.name}`} many value={ids.filter((x) => chosen.includes(x)).map(String)} onChange={(v) => onChange([...rest, ...v.map(Number)])} options={c.sections.map((s) => ({ value: String(s.id), label: s.name }))} />}
          </li>
        );
      })}</ul>
    </fieldset>
  );
}

function Extras({ value, onChange, colleges }: { value: NoticeChoices; onChange: (v: NoticeChoices) => void; colleges: boolean }) {
  const [open, setOpen] = useState(false);
  const set = (p: Partial<NoticeChoices>) => onChange({ ...value, ...p });
  const lines = value.options.split("\n").filter((x) => x.trim()).length;
  if (!open) return <div><Btn size={28} aria-expanded={false} onClick={() => setOpen(true)}>Label, comments or a poll</Btn></div>;
  return (
    <fieldset className="flex flex-col gap-4">
      <Fld label="Label"><Choices label="Label" value={value.label} onChange={([v]) => set({ label: (v ?? "") as NoticeChoices["label"] })} options={[{ value: "", label: "None" }, { value: "important", label: "Important" }, { value: "urgent", label: "Urgent, stays on top" }]} /></Fld>
      <Checkbox label="Allow reactions" checked={value.reactions} onChange={(e) => set({ reactions: e.target.checked })} />
      <Checkbox label="Allow comments" help={`${colleges ? "Students" : "Students and parents"} can write. You can hide a comment.`} checked={value.comments} onChange={(e) => set({ comments: e.target.checked })} />
      <Checkbox label="Add a poll" checked={value.poll} onChange={(e) => set({ poll: e.target.checked })} />
      {value.poll && (
        <>
          <Fld label="Answers, one on each line" htmlFor="tn-poll" hint="2 to 8 answers" error={lines === 1 ? "Add at least 2 answers." : undefined}><Textarea id="tn-poll" required rows={4} placeholder={"Yes\nNo"} value={value.options} onChange={(e) => set({ options: e.target.value })} /></Fld>
          <Checkbox label="More than one answer allowed" checked={value.multiple} onChange={(e) => set({ multiple: e.target.checked })} />
          <Fld label="Results show"><Choices label="Results show" value={value.results} onChange={([v]) => set({ results: v as NoticeChoices["results"] })} options={[{ value: "after_vote", label: "After a person votes" }, { value: "after_close", label: "After the poll closes" }]} /></Fld>
          <Fld label="Closes on" htmlFor="tn-close"><Input id="tn-close" type="date" value={value.closesOn} onChange={(e) => set({ closesOn: e.target.value })} /></Fld>
        </>
      )}
    </fieldset>
  );
}
