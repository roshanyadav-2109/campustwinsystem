"use client";
import { useRef, useState } from "react";
import { finishPhoto, preparePhoto, removePhoto } from "@/app/(app)/photo-actions";
import { btnGhost, btnQuiet } from "@/components/ui";

// Choose a picture and it is sent at once; no cropping. A square-ish passport-size picture looks best.
export function PhotoUpload({ employeeId, has }: { employeeId: number; has: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function chosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return setError("Use a JPEG, PNG or WebP picture.");
    if (file.size > 2 * 1024 * 1024) return setError("The picture can be up to 2 MB.");
    setBusy(true);
    try {
      const p = await preparePhoto(employeeId, file.type, file.size);
      if ("error" in p) return setError(p.error);
      const put = await fetch(p.url, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!put.ok) return setError("The picture could not be sent. Please try again.");
      const r = await finishPhoto(employeeId, p.key);
      if (r?.error) return setError(r.error);
      window.location.reload();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    const f = new FormData();
    f.set("employee_id", String(employeeId));
    const r = await removePhoto(null, f);
    setBusy(false);
    if (r?.error) setError(r.error);
    else window.location.reload();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Choose a photo" onChange={chosen} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className={btnGhost}>{busy ? "Working" : has ? "Change photo" : "Add photo"}</button>
      {has && <button type="button" disabled={busy} onClick={remove} className={btnQuiet}>Remove</button>}
      {error && <p role="alert" className="w-full text-[13px] text-cx-bad">{error}</p>}
    </div>
  );
}
