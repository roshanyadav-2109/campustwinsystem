"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, IconBtn, Note } from "@/ui/parts";
import { Bar, ConfirmDialog, FileName, Icon } from "@/ui/kit";
import { startHomeworkUpload, finishHomeworkUpload, deleteHomeworkFile } from "@/app/dashboard/homework/file-actions";
import { OfficePreview } from "@/components/homework/office-preview";
import { KINDS, KIND_SHORT, acceptFor, fmtSize, kindOf, mimeOf, type Kind } from "@/lib/files/kinds";

export type ClientFilePolicy = {
  kinds: Record<Kind, { on: boolean; mb: number }>;
  max_files: number;
  teacher_files: boolean;
  student_files: boolean;
};
export type ShownFile = { id: number; name: string; kind: string; size: number; can_remove: boolean; removed?: string };

export const onKinds = (p: ClientFilePolicy) => KINDS.filter((k) => p.kinds[k]?.on);

/** What this person may attach, in a short line ("PDF, Word up to 25 MB; video up to 200 MB"). */
export function allowedLine(p: ClientFilePolicy): string {
  const groups = new Map<number, Kind[]>();
  for (const k of onKinds(p)) groups.set(p.kinds[k].mb, [...(groups.get(p.kinds[k].mb) ?? []), k]);
  return [...groups.entries()].map(([mb, ks]) => `${ks.map((k) => KIND_SHORT[k]).join(", ")} up to ${mb} MB`).join("; ");
}

/** A check before anything is sent: kind on, size within its limit. Null when fine. */
export function fileProblem(file: File, p: ClientFilePolicy): string | null {
  const kind = kindOf(mimeOf(file));
  if (!kind || !p.kinds[kind]?.on) return `${file.name}: this kind of file is not allowed.`;
  if (file.size <= 0) return `${file.name} is empty.`;
  if (file.size > p.kinds[kind].mb * 1048576) return `${file.name} is over ${p.kinds[kind].mb} MB.`;
  return null;
}

// Send the bytes to the signed upload address (CampusTwin storage), with progress.
function put(url: string, file: File, mime: string, onProgress: (f: number) => void): Promise<{ ok: boolean }> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("Content-Type", mime || "application/octet-stream");
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => resolve({ ok: x.status >= 200 && x.status < 300 });
    x.onerror = () => resolve({ ok: false });
    x.send(file);
  });
}

/** Upload files one after another. Returns the first problem, or null when all went in. */
export async function uploadFiles(homeworkId: number, studentId: number | null, files: File[], onProgress: (name: string, f: number) => void): Promise<string | null> {
  for (const file of files) {
    const mime = mimeOf(file);
    onProgress(file.name, 0);
    const start = await startHomeworkUpload({ homeworkId, studentId, name: file.name, mime, size: file.size });
    if (!start.ok) return start.error;
    const sent = await put(start.uploadUrl, file, mime, (f) => onProgress(file.name, f));
    if (!sent.ok) { await finishHomeworkUpload(start.id); return `${file.name} did not upload. Check the connection and try again.`; }
    const done = await finishHomeworkUpload(start.id);
    if (!done.ok) return done.error;
    onProgress(file.name, 1);
  }
  return null;
}

/** The files, each with Preview / Download (and Remove where allowed). */
export function FileList({ files, empty }: { files: ShownFile[]; empty?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [shown, setShown] = useState<ShownFile | null>(null);
  const [gone, setGone] = useState<ShownFile | null>(null);   // the file asked about before it is removed
  const remove = (f: ShownFile) => { setErr(null); start(async () => { const r = await deleteHomeworkFile(f.id); if (r.ok) { setGone(null); router.refresh(); } else setErr(r.error); }); };
  if (!files.length) return empty ? <p>{empty}</p> : null;
  return (
    <div>
      <ul className="space-y-2">
        {files.map((f) => (
          <li key={f.id} className="flex min-h-[46px] items-center gap-2 rounded-[8px] bg-panel py-1 pl-3.5 pr-1">
            {f.removed ? <span className="min-w-0 flex-1"><s>{f.name}</s><span className="block">{f.removed}</span></span>
              : <button type="button" onClick={() => setShown(f)} className="min-w-0 flex-1 text-left" title={`Open ${f.name}`}><FileName name={f.name} kind={f.kind} /></button>}
            <span className="shrink-0 tabular-nums">{fmtSize(f.size)}</span>
            {!f.removed && <a href={`/api/files/homework/${f.id}?download=1`} className="ct-icon-btn" aria-label={`Download ${f.name}`} title="Download"><Icon name="download-simple" size={18} /></a>}
            {!f.removed && f.can_remove && <IconBtn icon="trash" label={`Remove ${f.name}`} disabled={pending} onClick={() => { setErr(null); setGone(f); }} />}
          </li>
        ))}
      </ul>
      <ConfirmDialog open={!!gone} onClose={() => setGone(null)} onConfirm={() => gone && remove(gone)} title="Remove this file?" confirm="Remove" busy={pending} error={err}>{gone?.name}</ConfirmDialog>
      {shown && <Preview file={shown} onClose={() => setShown(null)} />}
    </div>
  );
}

// Formats a browser can show by itself; Word, Excel, PowerPoint and zip are downloaded instead.
const SHOWABLE_IMAGE = /\.(jpe?g|png|webp|gif)$/i;
/** One file, large, over the page: the browser's own dialog keeps the focus inside and closes on Escape. */
export function Preview({ file, onClose }: { file: ShownFile; onClose: () => void }) {
  const src = `/api/files/homework/${file.id}`;
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); }, []);
  let body: React.ReactNode;
  if (file.kind === "pdf" || file.kind === "text") body = <iframe src={src} title={file.name} className="h-full w-full bg-white" />;
  // eslint-disable-next-line @next/next/no-img-element -- a private file behind a permission check, not a site image
  else if (file.kind === "image" && SHOWABLE_IMAGE.test(file.name)) body = <img src={src} alt={file.name} className="mx-auto max-h-full max-w-full object-contain" />;
  else if (file.kind === "video") body = <video src={src} controls controlsList="nodownload" className="mx-auto max-h-full max-w-full" />;
  else if (file.kind === "audio") body = <audio src={src} controls controlsList="nodownload" className="mx-auto mt-10 w-full max-w-md" />;
  else if (file.kind === "word" || file.kind === "excel" || file.kind === "powerpoint") body = <OfficePreview id={file.id} kind={file.kind} name={file.name} />;
  else body = <p className="p-6">This kind of file cannot be shown here. Download it to open it.</p>;
  return (
    <dialog ref={box} aria-label={file.name} className="kc-dialog h-[calc(100dvh-32px)] w-[min(1100px,calc(100vw-32px))]! overflow-hidden! p-0!"
      onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { e.stopPropagation(); if (e.target === box.current) onClose(); }}>
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-3 py-3 pl-5 pr-3">
          <span className="min-w-0 flex-1"><FileName name={file.name} kind={file.kind} /></span>
          <span className="shrink-0 tabular-nums max-sm:hidden">{fmtSize(file.size)}</span>
          <a href={`${src}?download=1`} className="kc-btn kc-btn-subtle kc-btn-sm"><Icon name="download-simple" size={18} />Download</a>
          <IconBtn icon="x" label="Close" autoFocus onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-panel">{body}</div>
      </div>
    </dialog>
  );
}

/** Pick files and upload them now (for homework that already exists). */
export function FileUploader({ homeworkId, studentId, policy, count, label = "Attach files" }: {
  homeworkId: number; studentId: number | null; policy: ClientFilePolicy; count: number; label?: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ name: string; f: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const max = studentId === null ? Math.max(policy.max_files, 10) : policy.max_files;
  const kinds = onKinds(policy);
  if (!kinds.length || !(studentId === null ? policy.teacher_files : policy.student_files)) return null;

  async function picked(list: FileList | null) {
    const files = [...(list ?? [])];
    if (input.current) input.current.value = "";
    if (!files.length) return;
    setErr(null);
    if (count + files.length > max) { setErr(`You can attach up to ${max} files here.`); return; }
    const bad = files.map((f) => fileProblem(f, policy)).find(Boolean);
    if (bad) { setErr(bad); return; }
    setBusy(true);
    const problem = await uploadFiles(homeworkId, studentId, files, (name, f) => setProgress({ name, f }));
    setBusy(false); setProgress(null);
    if (problem) setErr(problem);
    router.refresh();
  }

  return (
    <div className="space-y-2">
      <input ref={input} type="file" multiple hidden accept={acceptFor(kinds)} onChange={(e) => picked(e.target.files)} />
      <div className="flex flex-wrap items-center gap-2">
        <Btn size={28} icon="paperclip" disabled={busy || count >= max} onClick={() => input.current?.click()}>{busy ? "Uploading" : label}</Btn>
        <span className="text-[13px]">{allowedLine(policy)}. Up to {max} files.</span>
      </div>
      {progress && <Progress name={progress.name} f={progress.f} />}
      {err && <Note ok={false}>{err}</Note>}
    </div>
  );
}

export function Progress({ name, f }: { name: string; f: number }) {
  const pct = Math.round(f * 100);
  return (
    <div className="flex items-center gap-3" aria-live="polite">
      <span className="min-w-0 truncate">{name}</span>
      <Bar pct={pct} label={`${name} sent`} width={120} />
      <span className="tabular-nums">{pct}%</span>
    </div>
  );
}
