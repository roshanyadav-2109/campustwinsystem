"use client";
// What the voice call's tutor may teach this class from (1176): files, notes and lectures the teacher adds, and the files shared with lessons.
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { addStudy, readStudy, removeStudy, signStudyFile, studyList, type Source } from "@/app/dashboard/lessons/tutor-actions";
import { Btn, Empty, Fld, IconBtn, Input, Note, Textarea } from "@/ui/parts";
import { Checkbox, ConfirmDialog, SidePanel, Sign, StateButton } from "@/ui/kit";
import tb from "@/components/teacher/teacher.module.css";

type Kind = Source["kind"];
const KIND: Record<Kind, string> = { file: "File", notes: "Notes", lecture: "Lecture" };

export function StudyMaterial({ sectionId, subjectId, others }: { sectionId: number; subjectId: number; others: { id: number; label: string }[] }) {
  const [list, setList] = useState<Source[] | null>(null), [error, setError] = useState(""), [add, setAdd] = useState<Kind | null>(null), [gone, setGone] = useState<Source | null>(null), [running, setRunning] = useState(false), [busy, start] = useTransition();
  const reading = useRef(false);
  const load = useCallback(async () => { const r = await studyList(sectionId, subjectId).catch(() => null); if (!r?.ok) { setError(r?.error ?? "Could not open the study material."); setList((l) => l ?? []); return null; } setError(""); setList(r.list); return r.list; }, [sectionId, subjectId]);
  // files not read yet are read one after another while the page is open
  const readAll = useCallback(async (now: Source[] | null) => {
    if (reading.current || !now) return; reading.current = true;
    setRunning(true); let list: Source[] | null = now;
    for (const s of now.filter((x) => x.kind === "file" && (x.state === "waiting" || x.left > 0))) {
      if (!s.left) { const r = await readStudy(s.id).catch(() => null); if (!r?.ok) { setError(r?.error ?? "Could not read a file. Try again."); break; } list = await load(); }
      // then its pictures, one after another
      let left = list?.find((x) => x.id === s.id)?.left ?? 0, bad = 0, why = "";
      while (left > 0 && !why) {
        const r = await fetch("/api/study/look", { method: "POST", headers: { "content-type": "application/json", "x-call": "1" }, body: JSON.stringify({ id: s.id }) }).then((x) => x.json() as Promise<{ left?: number; again?: boolean; error?: string }>).catch(() => null);
        if (!r || r.error || r.left === undefined) { why = r?.error ?? "The line dropped. Try again."; break; }
        left = r.left; bad = r.again ? bad + 1 : 0; if (bad >= 2) why = "Some pictures could not be read. Try again.";
      }
      list = await load(); if (why) { setError(why); break; }
    }
    reading.current = false; setRunning(false);
  }, [load]);
  useEffect(() => { const t = setTimeout(() => void load().then(readAll), 0); return () => clearTimeout(t); }, [load, readAll]);
  const again = (s: Source) => start(async () => { const r = await readStudy(s.id).catch(() => null); if (!r?.ok) setError(r?.error ?? "Could not read it. Try again."); else void readAll(await load()); });

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2"><Btn icon="new" onClick={() => setAdd("file")}>Add a file</Btn><Btn icon="new" onClick={() => setAdd("notes")}>Add notes</Btn><Btn icon="new" onClick={() => setAdd("lecture")}>Add a lecture</Btn></div>
      {error && <div className="mb-3"><Note ok={false}>{error}</Note></div>}
      {list === null ? <p role="status">Opening</p> : list.length === 0 ? <Empty icon="classes" title="No study material yet" line="Students can ask the voice tutor about what you add here." /> : (
        <table className={`w-full text-left ${tb.table}`}>
          <thead><tr><th>Name</th><th className="max-lg:hidden">Kind</th><th>Tutor can use it</th><th className="w-[60px]"><span className="sr-only">Remove</span></th></tr></thead>
          <tbody>{list.map((s) => (
            <tr key={s.id}><th scope="row" className="font-normal">{s.title}</th><td className="max-lg:hidden">{s.lesson ? "Lesson file" : KIND[s.kind]}</td>
              <td>{s.state === "ready" ? <span className="flex flex-wrap items-center gap-2"><Sign kind="ok" size={18} />Yes{s.left > 0 && (running ? <span role="status">Reading the pictures</span> : <Btn size={28} onClick={() => void load().then(readAll)}>Read the pictures</Btn>)}</span> : s.state === "waiting" ? (running ? <span role="status">Reading</span> : <Btn size={28} onClick={() => void load().then(readAll)}>Try again</Btn>)
                : <span className="flex flex-wrap items-center gap-2"><Sign kind="no" size={18} /><span>{s.note ?? "Could not be read"}</span>{s.kind === "file" && <Btn size={28} disabled={busy} onClick={() => again(s)}>Try again</Btn>}</span>}</td>
              <td>{!s.lesson && <IconBtn icon="trash" label={`Remove ${s.title}`} disabled={busy} onClick={() => { setError(""); setGone(s); }} />}</td></tr>
          ))}</tbody>
        </table>
      )}
      <SidePanel open={!!add} onClose={() => setAdd(null)} title={add === "file" ? "Add a file" : add === "notes" ? "Add notes" : "Add a lecture"}>
        {add && <AddForm key={add} kind={add} sectionId={sectionId} subjectId={subjectId} others={others} onDone={() => { setAdd(null); void load().then(readAll); }} />}
      </SidePanel>
      <ConfirmDialog open={!!gone} onClose={() => setGone(null)} title={`Remove ${gone?.title ?? ""}?`} confirm="Remove" busy={busy} error={error || null}
        onConfirm={() => gone && start(async () => { const r = await removeStudy(gone.id).catch(() => null); if (!r?.ok) { setError(r?.error ?? "Could not remove it."); return; } setGone(null); await load(); })} />
    </div>
  );
}

function AddForm({ kind, sectionId, subjectId, others, onDone }: { kind: Kind; sectionId: number; subjectId: number; others: { id: number; label: string }[]; onDone: () => void }) {
  const [title, setTitle] = useState(""), [text, setText] = useState(""), [link, setLink] = useState(""), [file, setFile] = useState<File | null>(null), [also, setAlso] = useState<number[]>([]), [error, setError] = useState(""), [busy, start] = useTransition();
  const save = () => start(async () => {
    setError(""); let key: string | undefined;
    try {
      if (kind === "file") {
        if (!file) { setError("Choose a file."); return; }
        const s = await signStudyFile(subjectId, file.type, file.size); if (!s.ok) { setError(s.error); return; }
        const put = await fetch(s.url, { method: "PUT", body: file, headers: { "Content-Type": file.type } }); if (!put.ok) { setError("The upload failed. Try again."); return; }
        key = s.key;
      }
      const r = await addStudy({ sections: [sectionId, ...also], subjectId, kind, title: title.trim() || (file?.name ?? "").replace(/\.[^.]+$/, ""), key, link, text });
      if (r.ok) onDone(); else setError(r.error);
    } catch { setError("The line dropped. Try again."); }
  });
  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); if (kind !== "file" && !title.trim()) { setError("Give it a name."); return; } save(); }}>
      {kind === "file" && <Fld label="PDF, Word, PowerPoint or photo" htmlFor="sm-file"><Input required id="sm-file" type="file" accept=".pdf,.docx,.pptx,.jpg,.jpeg,.png" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, "").slice(0, 160)); }} /></Fld>}
      <Fld label="Name" htmlFor="sm-name"><Input required id="sm-name" maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></Fld>
      {kind === "lecture" && <Fld label="Link of the video" htmlFor="sm-link"><Input id="sm-link" inputMode="url" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} /></Fld>}
      {kind !== "file" && <Fld label={kind === "lecture" ? "What was said (transcript)" : "Notes"} htmlFor="sm-text"><Textarea required id="sm-text" rows={12} value={text} onChange={(e) => setText(e.target.value)} /></Fld>}
      {others.length > 0 && <fieldset><legend className="mb-1 font-semibold">Also for</legend><div className="grid grid-cols-2 gap-x-4">{others.map((o) => <Checkbox key={o.id} label={o.label} checked={also.includes(o.id)} onChange={(e) => setAlso(e.target.checked ? [...also, o.id] : also.filter((x) => x !== o.id))} />)}</div></fieldset>}
      {error && <Note ok={false}>{error}</Note>}
      <StateButton type="submit" state={busy ? "working" : "ready"} ready="Add" working="Adding" done="Added" />
    </form>
  );
}
