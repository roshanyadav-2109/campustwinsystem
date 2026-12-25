/* eslint-disable @next/next/no-img-element -- local previews of picked files (blob URLs) and the small file icons */
"use client";
// The one "Attachments" field of the notice forms: several pictures and documents, each a row with its icon or a small
// preview, name, size and a way to take it off. Files are sent one after another when the notice is posted.
import { useEffect, useState } from "react";
import { signAnnouncementUpload } from "@/app/dashboard/announcements/actions";
import { noticeType, sizeWords, NOTICE_ACCEPT, NOTICE_MAX_BYTES, NOTICE_MAX_FILES, type NoticeUpload } from "@/lib/notice-files";
import { Fld } from "@/ui/parts";
import { Icon } from "@/ui/kit";

export function AttachmentField({ files, onChange, disabled }: { files: File[]; onChange: (files: File[]) => void; disabled?: boolean }) {
  const [problem, setProblem] = useState<string | null>(null);
  function add(picked: File[]) {
    const next = [...files], bad: string[] = [];
    for (const f of picked) {
      if (!noticeType(f.name, f.type)) bad.push(`${f.name} is not a picture, PDF, Word, Excel or PowerPoint file.`);
      else if (f.size > NOTICE_MAX_BYTES) bad.push(`${f.name} is larger than 10 MB.`);
      else if (!f.size) bad.push(`${f.name} is empty.`);
      else if (next.length >= NOTICE_MAX_FILES) { bad.push(`Attach up to ${NOTICE_MAX_FILES} files.`); break; }
      else next.push(f);
    }
    setProblem(bad.join(" ") || null);
    onChange(next);
  }
  return (
    <Fld label="Attachments" hint={`Pictures, PDF, Word, Excel or PowerPoint. Up to ${NOTICE_MAX_FILES} files, 10 MB each.`} error={problem}>
      {files.length > 0 && <ul className="mb-2 flex flex-col gap-2">{files.map((f, i) => <Row key={`${i}-${f.name}-${f.size}`} file={f} disabled={disabled} onRemove={() => { setProblem(null); onChange(files.filter((x) => x !== f)); }} />)}</ul>}
      {files.length < NOTICE_MAX_FILES && (
        <label className="flex min-h-[46px] cursor-pointer items-center gap-2.5 rounded-lg bg-panel px-3.5 hover:bg-[var(--k-sec2)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink-900">
          <Icon name="upload-simple" size={18} /><span>{files.length ? "Add more files" : "Choose files"}</span>
          <input type="file" multiple className="sr-only" disabled={disabled} aria-label="Attachments" accept={NOTICE_ACCEPT} onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ""; }} />
        </label>
      )}
    </Fld>
  );
}

function Row({ file, onRemove, disabled }: { file: File; onRemove: () => void; disabled?: boolean }) {
  const kind = noticeType(file.name, file.type)?.kind;
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (kind !== "image") return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file, kind]);
  return (
    <li className="flex min-h-[46px] items-center gap-3 rounded-lg bg-panel py-1 pl-3.5 pr-1.5">
      {kind === "image" ? (preview && <img src={preview} alt="" className="h-9 w-9 shrink-0 rounded-[6px] object-cover" />)
        : <img src={`/brand/files/${kind}.svg`} alt="" width={24} height={24} className="h-6 w-6 shrink-0 object-contain" />}
      <span className="min-w-0 flex-1 truncate" title={file.name}>{file.name}</span>
      <span className="shrink-0 tabular-nums">{sizeWords(file.size)}</span>
      <button type="button" className="ct-icon-btn" aria-label={`Remove ${file.name}`} title="Remove" disabled={disabled} onClick={onRemove}><Icon name="trash" size={16} /></button>
    </li>
  );
}

/** Straight from this browser to our media store, one after another, each with its own one-time upload link. */
export async function uploadAttachments(files: File[], onProgress: (words: string) => void): Promise<NoticeUpload[]> {
  const out: NoticeUpload[] = [];
  for (const [i, f] of files.entries()) {
    onProgress(`Uploading ${i + 1} of ${files.length}`);
    const type = noticeType(f.name, f.type)!;
    const ticket = await signAnnouncementUpload(type.mime);
    if (!ticket.ok) throw new Error(ticket.error);
    const res = await fetch(ticket.uploadUrl, { method: "PUT", body: f, headers: { "content-type": type.mime } }).catch(() => null);
    if (!res?.ok) throw new Error(`${f.name} could not be uploaded. Please try again.`);
    out.push({ url: ticket.publicUrl, name: f.name, size: f.size, kind: type.kind });
  }
  return out;
}
