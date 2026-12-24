"use client";
import { FileName, Icon } from "@/ui/kit";

/** One file to send with a form: a grey field to press, then the file's real icon and name with a way to take it off. */
export function FilePick({ file, onPick, label, accept, required, disabled }: { file: File | null; onPick: (file: File | null) => void; label: string; accept?: string; required?: boolean; disabled?: boolean }) {
  if (file) return (
    <div className="flex min-h-[46px] items-center gap-3 rounded-lg bg-panel pl-3.5 pr-1.5">
      <span className="min-w-0 flex-1"><FileName name={file.name} kind={file.type} /></span>
      <button type="button" className="ct-icon-btn" aria-label={`Remove ${file.name}`} title="Remove" disabled={disabled} onClick={() => onPick(null)}><Icon name="trash" size={16} /></button>
    </div>
  );
  return (
    <label data-req className="flex min-h-[46px] cursor-pointer items-center gap-2.5 rounded-lg bg-panel px-3.5 hover:bg-[var(--k-sec2)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink-900">
      <Icon name="upload-simple" size={18} /><span data-req>Choose a file</span>
      <input type="file" className="sr-only" required={required} disabled={disabled} aria-label={label} accept={accept} onChange={(e) => { onPick(e.target.files?.[0] ?? null); e.target.value = ""; }} />
    </label>
  );
}
