"use client";
/* eslint-disable @next/next/no-img-element -- R2/CDN already serves the image directly */
import { useRef, useState } from "react";
import { smallPhoto } from "@/lib/small-photo";
import { ConfirmDialog } from "@/ui/kit";
import { Btn, Note, faceKind } from "@/ui/parts";

type Ticket = { ok: true; uploadUrl: string; publicUrl: string } | { ok: false; error: string };
type Res = { ok: true } | { ok: false; error: string };
const MAX = 8 * 1024 * 1024;

// A square photo with a small corner radius (not a circle). Uploads straight to
// R2 via a presigned URL, then records it; replacing or removing deletes the old
// object from storage server-side.
export function PhotoUpload({
  url, name, gender, sign, save, remove,
}: {
  url: string | null;
  name?: string;
  gender?: string | null;
  sign: (contentType: string) => Promise<Ticket>;
  save: (publicUrl: string) => Promise<Res>;
  remove: () => Promise<Res>;
}) {
  const [current, setCurrent] = useState<string | null>(url);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function onPick(f: File | null) {
    if (!f) return;
    setErr(null);
    if (!f.type.startsWith("image/")) { setErr("Please choose an image."); return; }
    if (f.size > MAX) { setErr("Image must be under 8 MB."); return; }
    setBusy(true);
    try {
      const small = await smallPhoto(f);
      const t = await sign(small.type);
      if (!t.ok) throw new Error(t.error);
      const put = await fetch(t.uploadUrl, { method: "PUT", body: small, headers: { "content-type": small.type } });
      if (!put.ok) throw new Error("Upload failed, please try again.");
      const s = await save(t.publicUrl);
      if (!s.ok) throw new Error(s.error);
      setCurrent(`${t.publicUrl}?t=${Date.now()}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function onRemove() {
    setBusy(true); setErr(null);
    try {
      const r = await remove();
      if (!r.ok) throw new Error(r.error);
      setCurrent(null); setAsking(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not remove the photo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-4">
      {/* Square frame, gently rounded corners. */}
      <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-panel text-[22px] font-semibold text-ink-900">
        <img src={current ?? `/brand/avatars/${faceKind(gender)}.svg`} alt={current || !name ? "" : `${name}, no photo yet`} className="h-full w-full object-cover" />
      </div>
      <div className="flex flex-col gap-2">
        <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => onPick(e.target.files?.[0] ?? null)} />
        <div className="flex flex-wrap gap-2">
<Btn icon="upload-simple" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading" : current ? "Change photo" : "Upload photo"}</Btn>
          {current && !busy && (
            <Btn kind="danger" icon="trash" onClick={() => { setErr(null); setAsking(true); }}>Remove</Btn>
          )}
        </div>
        <p className="text-[13px]">Square photo, up to 8 MB</p>
        {err && !asking && <Note ok={false}>{err}</Note>}
        <ConfirmDialog open={asking} onClose={() => setAsking(false)} onConfirm={onRemove} title="Remove this photo?" confirm="Remove" busy={busy} error={err} />
      </div>
    </div>
  );
}
