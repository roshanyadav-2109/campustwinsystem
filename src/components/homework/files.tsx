"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { startHomeworkUpload, finishHomeworkUpload, deleteHomeworkFile, disconnectMyDrive } from "@/app/dashboard/homework/file-actions";
import { OfficePreview } from "@/components/homework/office-preview";
import { KINDS, KIND_SHORT, acceptFor, fmtSize, kindOf, mimeOf, type Kind } from "@/lib/files/kinds";

export type ClientFilePolicy = {
  kinds: Record<Kind, { on: boolean; mb: number }>;
  max_files: number;
  teacher_files: boolean;
  student_files: boolean;
};
/** Where a file sits: the school's storage, or the student's own Google Drive (and whether it is still there). */
export type ShownPlace = { personal: boolean; problem: "removed" | "disconnected" | null; schoolCopy: boolean };
export type ShownFile = { id: number; name: string; kind: string; size: number; can_remove: boolean; place?: ShownPlace; removed?: string };
/** Where a student's or parent's new files will go, for the line above their uploader. */
export type HandInStorage = { ownDrive: boolean; institutionDrive: boolean; connected: boolean; email?: string; broken?: boolean };

const onKinds = (p: ClientFilePolicy) => KINDS.filter((k) => p.kinds[k]?.on);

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

// Send the bytes straight to the storage the institution chose, with progress.
function put(url: string, file: File, mime: string, onProgress: (f: number) => void): Promise<{ ok: boolean; body: string }> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("Content-Type", mime || "application/octet-stream");
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => resolve({ ok: x.status >= 200 && x.status < 300, body: x.responseText });
    x.onerror = () => resolve({ ok: false, body: "" });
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
    let driveId: string | null = null;
    if (start.provider === "gdrive") { try { driveId = (JSON.parse(sent.body) as { id?: string }).id ?? null; } catch { driveId = null; } }
    if (!sent.ok) { await finishHomeworkUpload(start.id, driveId); return `${file.name} did not upload. Check the connection and try again.`; }
    const done = await finishHomeworkUpload(start.id, driveId);
    if (!done.ok) return done.error;
    onProgress(file.name, 1);
  }
  return null;
}

// A small note on a hand-in file: where it is, and what happened if it is no longer in the student's Drive.
function PlaceTag({ place, viewer }: { place: ShownPlace; viewer: "own" | "staff" }) {
  if (place.problem) {
    const what = place.problem === "removed"
      ? (viewer === "own" ? "Removed from your Drive" : "Removed from the student's Drive")
      : (viewer === "own" ? "Your Drive is disconnected" : "Student's Drive disconnected");
    return (
      <span className={`shrink-0 text-[12px] font-medium ${place.schoolCopy ? "text-ink-500" : "text-down"}`}>
        {what}{place.schoolCopy ? " · opens the school's copy" : ""}
      </span>
    );
  }
  const text = place.personal ? (viewer === "own" ? "in your Drive" : "in student's Drive") : "in school storage";
  return <span className="shrink-0 rounded-sm bg-[#f3f3f3] px-1.5 py-px text-[11px] text-ink-500">{text}{place.personal && place.schoolCopy ? " · school copy kept" : ""}</span>;
}

/** The files, each with Preview / Download (and Remove where allowed). `tags` shows where hand-in files are kept. */
export function FileList({ files, empty, tags }: { files: ShownFile[]; empty?: string; tags?: "own" | "staff" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [shown, setShown] = useState<ShownFile | null>(null);
  if (!files.length) return empty ? <p className="text-[13px] text-ink-500">{empty}</p> : null;
  return (
    <div>
      <ul className="space-y-1">
        {files.map((f) => f.removed ? (
          <li key={f.id} className="flex items-center gap-2 text-[13px] text-ink-500">
            <span className="min-w-0 truncate line-through">{f.name}</span>
            <span className="shrink-0 tabular">{fmtSize(f.size)}</span>
            <span className="shrink-0">{f.removed}</span>
          </li>
        ) : (
          <li key={f.id} className="flex items-center gap-2 text-[13px]">
            <button type="button" onClick={() => setShown(f)} className="min-w-0 truncate text-left font-medium text-[#0F6CBD] hover:underline">{f.name}</button>
            <span className="shrink-0 tabular text-ink-500">{fmtSize(f.size)}</span>
            {tags && f.place && <PlaceTag place={f.place} viewer={tags} />}
            <button type="button" onClick={() => setShown(f)} className="shrink-0 text-ink-500 hover:underline">Preview</button>
            <a href={`/api/files/homework/${f.id}?download=1`} className="shrink-0 text-ink-500 hover:underline">Download</a>
            {f.can_remove && (
              <button type="button" disabled={pending} className="shrink-0 text-down hover:underline disabled:opacity-50"
                onClick={() => { setErr(null); start(async () => { const r = await deleteHomeworkFile(f.id); if (r.ok) router.refresh(); else setErr(r.error); }); }}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {err && <p className="mt-1 text-[12px] font-medium text-down" role="alert">{err}</p>}
      {shown && <Preview file={shown} onClose={() => setShown(null)} />}
    </div>
  );
}

// Formats a browser can show by itself; Word, Excel, PowerPoint and zip are downloaded instead.
const SHOWABLE_IMAGE = /\.(jpe?g|png|webp|gif)$/i;
function Preview({ file, onClose }: { file: ShownFile; onClose: () => void }) {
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
      <p>This file can&apos;t be previewed here. Download it to open it.</p>
      <a href={`${src}?download=1`} className="mt-3 inline-block font-medium text-[#0F6CBD] hover:underline">Download {file.name}</a>
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={file.name} onClick={onClose}>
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
export function FileUploader({ homeworkId, studentId, policy, count, label = "Attach files", storage }: {
  homeworkId: number; studentId: number | null; policy: ClientFilePolicy; count: number; label?: string; storage?: HandInStorage;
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
    <div className="space-y-1">
      {studentId !== null && storage && <StorageLine storage={storage} />}
      <input ref={input} type="file" multiple hidden accept={acceptFor(kinds)} onChange={(e) => picked(e.target.files)} />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="subtle" disabled={busy || count >= max} onClick={() => input.current?.click()}>{busy ? "Uploading" : label}</Button>
        <span className="text-[12px] text-ink-500">{allowedLine(policy)}. Up to {max} files.</span>
      </div>
      {progress && <Progress name={progress.name} f={progress.f} />}
      {err && <p className="text-[12px] font-medium text-down" role="alert">{err}</p>}
    </div>
  );
}

// Where this person's files go, with Connect / Change account / Disconnect for their own Google Drive.
function StorageLine({ storage }: { storage: HandInStorage }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const connect = () => {
    const here = window.location.pathname + window.location.search;
    // a full page load: this route sends the person on to Google's sign-in page
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/api/drive/personal/start?next=${encodeURIComponent(here)}`);
  };
  const disconnect = () => {
    setErr(null);
    start(async () => { const r = await disconnectMyDrive(); if (r.ok) router.refresh(); else setErr(r.error); });
  };
  const link = "font-medium text-[#0F6CBD] hover:underline disabled:opacity-50";
  const where = storage.institutionDrive ? "the institution's Google Drive" : "the school's storage";
  return (
    <div className="text-[12px] text-ink-700">
      {!storage.ownDrive ? (
        <span>Files go to {where}.</span>
      ) : storage.connected ? (
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span>Files go to your Google Drive{storage.email ? <> (<span className="font-medium text-ink-900">{storage.email}</span>)</> : null}</span>
          <span aria-hidden>·</span>
          <button type="button" className={link} disabled={pending} onClick={connect}>Change account</button>
          <span aria-hidden>·</span>
          <button type="button" className={link} disabled={pending} onClick={disconnect}>Disconnect</button>
        </span>
      ) : (
        <span>
          {storage.broken ? "Your Google Drive was disconnected, so files" : "Files"} go to {where}.{" "}
          <button type="button" className={link} onClick={connect}>{storage.broken ? "Connect it again" : "Connect your Google Drive"}</button>
          {" "}to keep your homework in your own Drive.
        </span>
      )}
      {err && <p className="mt-0.5 font-medium text-down" role="alert">{err}</p>}
    </div>
  );
}

export function Progress({ name, f }: { name: string; f: number }) {
  return (
    <div className="flex items-center gap-2 text-[12px] text-ink-700" aria-live="polite">
      <span className="min-w-0 truncate">{name}</span>
      <span className="h-1.5 w-28 shrink-0 overflow-hidden rounded-full bg-[#eee]"><span className="block h-full bg-[#0F6CBD]" style={{ width: `${Math.round(f * 100)}%` }} /></span>
      <span className="tabular">{Math.round(f * 100)}%</span>
    </div>
  );
}
