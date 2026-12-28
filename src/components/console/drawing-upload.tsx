"use client";
/* eslint-disable @next/next/no-img-element -- a small public picture, already sized */
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveDrawing, signLogo } from "@/app/console/actions";
import { CampusArt } from "@/components/auth/campus-art";
import { brandInk } from "@/lib/brand-ink";
import { drawingPrompt } from "./drawing-prompt";
import { smallDrawing } from "./picture-file";
import { btnGhost, labelCls } from "./ui";

// The institution's drawing at the bottom of its sign-in screens (owner, 28 Dec 2026), shown here as it will look there. Saved
// as soon as it is picked; until then the built-in school drawing shows in the institution's colour.
export function DrawingUpload({ kind, id, name, url, color }: { kind: "school" | "university"; id: number; name: string; url: string | null; color: string | null }) {
  const [now, setNow] = useState(url || null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [prompt, setPrompt] = useState<"copied" | "show" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const run = async (work: () => Promise<string | null>, done: string) => {
    setBusy(true); setMsg(null);
    try { setNow(await work()); setMsg({ ok: true, text: done }); router.refresh(); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error && e.message.length < 120 ? e.message : "The drawing did not upload. Please try again." }); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(f.type)) { setMsg({ ok: false, text: "Choose a picture (PNG, JPEG, WebP or SVG)." }); return; }
    void run(async () => {
      const pic = await smallDrawing(f).catch(() => { throw new Error("This picture could not be read. Try a PNG."); });
      const t = await signLogo(kind, id, pic.type, "drawing");
      if (!t.ok) throw new Error(t.error);
      const put = await fetch(t.uploadUrl, { method: "PUT", body: pic, headers: { "content-type": pic.type } });
      if (!put.ok) throw new Error("The drawing did not upload. Please try again.");
      const s = await saveDrawing(kind, id, t.publicUrl);
      if (!s.ok) throw new Error(s.error);
      return t.publicUrl;
    }, "Drawing saved");
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(drawingPrompt(name, color)); setPrompt("copied"); }
    catch { setPrompt("show"); } // the browser does not allow copying: show it to copy by hand
  };
  const art = "absolute bottom-0 left-1/2 h-full w-auto max-w-none -translate-x-1/2";

  return (
    <div>
      <p className={labelCls}>Drawing on the phone sign-in page</p>
      <div className="relative h-[120px] w-full overflow-hidden rounded-lg border border-cx-line bg-white" style={{ "--auth": brandInk(color) } as React.CSSProperties}>
        <div className="absolute inset-x-0 bottom-0 h-[104px]">{now ? <img src={now} alt="The drawing on the sign-in page" className={art} /> : <CampusArt className={art} />}</div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost} disabled={busy} onClick={() => input.current?.click()}>{busy ? "Saving" : now ? "Change drawing" : "Upload drawing"}</button>
        {now && !busy && <button type="button" className="h-8 px-1 text-[13px] text-cx-bad hover:underline" onClick={() => void run(async () => {
          const r = await saveDrawing(kind, id, null);
          if (!r.ok) throw new Error(r.error);
          return null;
        }, "Drawing removed")}>Remove</button>}
        <button type="button" className={btnGhost} onClick={() => void copy()}>{prompt === "copied" ? "Prompt copied" : "Copy ChatGPT prompt"}</button>
      </div>
      <p role="status" className="mt-1.5 text-[12px] text-cx-muted">{prompt === "copied" ? "Paste it in ChatGPT with a photo of the building, then upload the result here" : "Wide picture, white or clear background"}</p>
      {prompt === "show" && <textarea readOnly aria-label="Prompt for ChatGPT" rows={8} value={drawingPrompt(name, color)} onFocus={(e) => e.target.select()} className="mt-2 w-full rounded-lg border border-cx-line p-3 text-[12.5px]" />}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" aria-label="Upload a drawing" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-1 text-[12.5px] ${msg.ok ? "text-cx-ok" : "text-cx-bad"}`}>{msg.text}</p>}
    </div>
  );
}
