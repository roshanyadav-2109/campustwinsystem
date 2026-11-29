"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { startHomeworkUpload, finishHomeworkUpload, deleteHomeworkFile } from "@/app/dashboard/homework/file-actions";
import { KINDS, KIND_SHORT, acceptFor, fmtSize, kindOf, mimeOf, type Kind } from "@/lib/files/kinds";

export type ClientFilePolicy = {
  kinds: Record<Kind, { on: boolean; mb: number }>;
  max_files: number;
  teacher_files: boolean;
  student_files: boolean;
};
export type ShownFile = { id: number; name: string; kind: string; size: number; can_remove: boolean };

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

export function FileList({ files, empty }: { files: ShownFile[]; empty?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  if (!files.length) return empty ? <p className="text-[13px] text-ink-500">{empty}</p> : null;
  return (
    <div>
      <ul className="space-y-1">
        {files.map((f) => (
          <li key={f.id} className="flex items-center gap-2 text-[13px]">
            <a href={`/api/files/homework/${f.id}`} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate font-medium text-[#0F6CBD] hover:underline">{f.name}</a>
            <span className="shrink-0 tabular text-ink-500">{fmtSize(f.size)}</span>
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
    <div className="space-y-1">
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

export function Progress({ name, f }: { name: string; f: number }) {
  return (
    <div className="flex items-center gap-2 text-[12px] text-ink-700" aria-live="polite">
      <span className="min-w-0 truncate">{name}</span>
      <span className="h-1.5 w-28 shrink-0 overflow-hidden rounded-full bg-[#eee]"><span className="block h-full bg-[#0F6CBD]" style={{ width: `${Math.round(f * 100)}%` }} /></span>
      <span className="tabular">{Math.round(f * 100)}%</span>
    </div>
  );
}
