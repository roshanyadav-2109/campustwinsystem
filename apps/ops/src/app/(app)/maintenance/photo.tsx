"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { btnGhost } from "@/components/ui";
import { preparePhoto, finishPhoto } from "./actions";

// Add (or replace) the photo of a problem: straight to private storage, then checked and recorded.
export function PhotoUpload({ requestId, has }: { requestId: number; has: boolean }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className={`${btnGhost} cursor-pointer ${pending ? "opacity-50" : ""}`}>
        {pending ? "Uploading…" : has ? "Replace photo" : "Add a photo"}
        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={pending} onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          start(async () => {
            setMsg(null);
            const p = await preparePhoto(requestId, file.type, file.size);
            if ("error" in p) { setMsg(p.error); return; }
            const put = await fetch(p.url, { method: "PUT", body: file, headers: { "Content-Type": file.type } }).catch(() => null);
            if (!put || !put.ok) { setMsg("The upload failed. Please try again."); return; }
            const r = await finishPhoto(requestId, p.key);
            if (r?.error) setMsg(r.error); else router.refresh();
          });
        }} />
      </label>
      {msg && <p role="alert" className="text-[13px] text-cx-bad">{msg}</p>}
    </div>
  );
}
