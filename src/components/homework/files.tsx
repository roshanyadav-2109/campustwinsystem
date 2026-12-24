"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, IconBtn, Note } from "@/ui/parts";
import { FileName, Icon } from "@/ui/kit";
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
            {!f.removed && f.can_remove && <IconBtn icon="trash" label={`Remove ${f.name}`} disabled={pending}
              onClick={() => { setErr(null); start(async () => { const r = await deleteHomeworkFile(f.id); if (r.ok) router.refresh(); else setErr(r.error); }); }} />}
          </li>
        ))}
      </ul>
      {err && <div className="mt-2"><Note ok={false}>{err}</Note></div>}
      {shown && <Preview file={shown} onClose={() => setShown(null)} />}
    </div>
  );
}

// Formats a browser can show by itself; Word, Excel, PowerPoint and zip are downloaded instead.
const SHOWABLE_IMAGE = /\.(jpe?g|png|webp|gif)$/i;
export function Preview({ file, onClose }: { file: ShownFile; onClose: () => void }) {
  const src = `/api/files/homework/${file.id}`;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  let body: React.ReactNode;
  if (file.kind === "pdf" || file.kind === "text") body = <iframe src={src} title={file.name} className="h-full w-full rounded bg-white" />;
  // eslint-disable-next-line @next/next/no-img-element -- a private file behind a permission check, not a site image
  else if (file.kind === "image" && SHOWABLE_IMAGE.test(file.name)) body = <img src={src} alt={file.name} className="mx-auto max-h-full max-w-full object-contain" />;
  else if (file.kind === "video") body = <video src={src} controls controlsList="nodownload" className="mx-auto max-h-full max-w-full" />;
  else if (file.kind === "audio") body = <audio src={src} controls controlsList="nodownload" className="mx-auto mt-10 w-full max-w-md" />;
  else if (file.kind === "word" || file.kind === "excel" || file.kind === "powerpoint") body = <OfficePreview id={file.id} kind={file.kind} name={file.name} />;
  else body = (
    <div className="mx-auto mt-16 max-w-sm text-center text-[14px] text-ink-700">
      <p>No preview. Download it to open.</p>
      <a href={`${src}?download=1`} className="mt-3 inline-block font-medium text-[#2a5ee0] hover:underline">Download {file.name}</a>
    </div>
  );
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={file.name} onClick={onClose}>
      <div className="mx-auto flex h-full w-full max-w-5xl flex-col rounded-md bg-white p-3" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center gap-3 text-[13px]">
          <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
          <span className="tabular text-ink-500">{fmtSize(file.size)}</span>
          <a href={`${src}?download=1`} className="text-ink-500 hover:underline">Download</a>
          <button type="button" onClick={onClose} className="font-medium hover:underline">Close</button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto rounded bg-ink-50">{body}</div>
      </div>
    </div>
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
  return (
    <div className="flex items-center gap-2 text-[12px] text-ink-700" aria-live="polite">
      <span className="min-w-0 truncate">{name}</span>
      <span className="h-1.5 w-28 shrink-0 overflow-hidden rounded-full bg-[#eee]"><span className="block h-full bg-[#c8102e]" style={{ width: `${Math.round(f * 100)}%` }} /></span>
      <span className="tabular">{Math.round(f * 100)}%</span>
    </div>
  );
}
