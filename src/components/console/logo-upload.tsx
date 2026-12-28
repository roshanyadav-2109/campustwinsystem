"use client";
/* eslint-disable @next/next/no-img-element -- a small public picture, already sized */
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveLogo, signLogo } from "@/app/console/actions";
import { btnGhost, labelCls } from "./ui";

// The logo is uploaded, never typed as an address (owner, 28 Dec 2026). It is saved as soon as it is picked.
const SIDE = 512;
async function small(file: File): Promise<File> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  // PNG keeps a see-through background
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
  if (!blob) throw new Error("unreadable");
  return new File([blob], "logo.png", { type: "image/png" });
}

export function LogoUpload({ kind, id, name, url }: { kind: "school" | "university"; id: number; name: string; url: string | null }) {
  const [now, setNow] = useState(url && url.trim() !== "none" ? url : null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const run = async (work: () => Promise<string | null>, done: string) => {
    setBusy(true); setMsg(null);
    try { setNow(await work()); setMsg({ ok: true, text: done }); router.refresh(); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error && e.message.length < 120 ? e.message : "The logo did not upload. Please try again." }); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(f.type)) { setMsg({ ok: false, text: "Choose a picture (PNG, JPEG, WebP or SVG)." }); return; }
    void run(async () => {
      const pic = await small(f).catch(() => { throw new Error("This picture could not be read. Try a PNG."); });
      const t = await signLogo(kind, id, pic.type);
      if (!t.ok) throw new Error(t.error);
      const put = await fetch(t.uploadUrl, { method: "PUT", body: pic, headers: { "content-type": pic.type } });
      if (!put.ok) throw new Error("The logo did not upload. Please try again.");
      const s = await saveLogo(kind, id, t.publicUrl);
      if (!s.ok) throw new Error(s.error);
      return t.publicUrl;
    }, "Logo saved");
  };

  return (
    <div>
      <p className={labelCls}>Logo</p>
      <div className="flex items-center gap-3">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-cx-raised text-[12px] text-cx-muted">
          {now ? <img src={now} alt={`Logo of ${name}`} className="h-full w-full object-contain p-1" /> : "No logo"}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnGhost} disabled={busy} onClick={() => input.current?.click()}>{busy ? "Saving" : now ? "Change logo" : "Upload logo"}</button>
          {now && !busy && <button type="button" className="h-8 px-1 text-[13px] text-cx-bad hover:underline" onClick={() => void run(async () => {
            const r = await saveLogo(kind, id, null);
            if (!r.ok) throw new Error(r.error);
            return null;
          }, "Logo removed")}>Remove</button>}
        </div>
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" aria-label="Upload a logo" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-1 text-[12.5px] ${msg.ok ? "text-cx-ok" : "text-cx-bad"}`}>{msg.text}</p>}
    </div>
  );
}
