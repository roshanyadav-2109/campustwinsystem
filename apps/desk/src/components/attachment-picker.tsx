"use client";
import { useRef, useState } from "react";

type Presign = (i: { name: string; size: number; type: string }) => Promise<{ key: string; url: string; contentType: string } | { error: string }>;
type Item = { id: number; name: string; size: number; key?: string; state: "up" | "done" | "bad"; note?: string };

// Choose files, send each straight to private storage with a short-lived link, and post the list of stored keys as the
// hidden field "files" (JSON). The server checks every key again; nothing here is trusted.
export function AttachmentPicker({ presign, max = 5, media = false }: { presign: Presign; max?: number; media?: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [msg, setMsg] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  async function pick(list: FileList | null) {
    if (!list) return;
    setMsg("");
    const files = Array.from(list);
    if (items.filter((i) => i.state !== "bad").length + files.length > max) { setMsg(`At most ${max} files.`); if (input.current) input.current.value = ""; return; }
    for (const f of files) {
      const id = ++seq.current;
      setItems((a) => [...a, { id, name: f.name, size: f.size, state: "up" }]);
      try {
        const r = await presign({ name: f.name, size: f.size, type: f.type });
        if ("error" in r) throw new Error(r.error);
        const put = await fetch(r.url, { method: "PUT", headers: { "Content-Type": r.contentType }, body: f });
        if (!put.ok) throw new Error("The upload did not complete. Please try again.");
        setItems((a) => a.map((i) => (i.id === id ? { ...i, key: r.key, state: "done" } : i)));
      } catch (e) {
        setItems((a) => a.map((i) => (i.id === id ? { ...i, state: "bad", note: e instanceof Error ? e.message : "Upload failed" } : i)));
      }
    }
    if (input.current) input.current.value = "";
  }

  const done = items.filter((i) => i.state === "done");
  return (
    <div>
      <input type="hidden" name="files" value={JSON.stringify(done.map((i) => ({ key: i.key, name: i.name })))} />
      <label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-cx-line-strong bg-cx-card px-3 text-[13px] font-medium text-cx-text hover:bg-cx-raised">
        Attach files
        <input ref={input} type="file" multiple className="sr-only" onChange={(e) => pick(e.target.files)}
          accept={`.pdf,.jpg,.jpeg,.png,.webp,.docx${media ? ",.mp3,.mp4" : ""}`} />
      </label>
      <span className="ml-2 text-[12px] text-cx-faint">PDF, JPG, PNG, WEBP, DOCX{media ? ", MP3, MP4 (up to 25 MB)" : ""}. 10 MB each, {max} at most.</span>
      {msg && <p role="alert" className="mt-1 text-[12.5px] text-cx-bad">{msg}</p>}
      {items.length > 0 && (
        <ul className="mt-2 space-y-1 text-[13px]">
          {items.map((i) => (
            <li key={i.id} className="flex items-center gap-2 text-cx-text-2">
              <span className="truncate">{i.name}</span>
              <span className={i.state === "bad" ? "text-cx-bad" : "text-cx-muted"}>{i.state === "up" ? "Uploading" : i.state === "done" ? "Ready" : i.note}</span>
              {i.state !== "up" && <button type="button" onClick={() => setItems((a) => a.filter((x) => x.id !== i.id))} className="text-cx-muted underline">Remove</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
