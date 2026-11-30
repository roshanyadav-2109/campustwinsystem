"use client";
import { useState } from "react";
import { labelCls } from "@/components/ui";

// Picks a logo and shrinks it in the browser (the Worker does no image work):
// at most 320 px on the long side, saved as a small PNG or WebP under 200 KB.
const MAX = 320;

export function LogoField({ current }: { current?: string | null }) {
  const [data, setData] = useState("");
  const [note, setNote] = useState<string | null>(null);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setNote(null);
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { setData(""); return setNote("Choose a PNG, JPEG or WebP picture."); }
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bmp.width * scale));
      canvas.height = Math.max(1, Math.round(bmp.height * scale));
      canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      let url = canvas.toDataURL("image/png");
      if (url.length > 280000) url = canvas.toDataURL("image/webp", 0.85);
      if (url.length > 280000) { setData(""); return setNote("That picture is too detailed. Try a simpler logo."); }
      setData(url);
    } catch {
      setData("");
      setNote("Could not read that picture.");
    }
  }

  const shown = data || current;
  return (
    <div>
      <label htmlFor="logo-file" className={labelCls}>Logo</label>
      <div className="flex items-center gap-3">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown} alt="Logo preview" className="h-12 max-w-[160px] rounded border border-cx-line bg-white object-contain p-1" />
        ) : (
          <span className="flex h-12 w-24 items-center justify-center rounded border border-dashed border-cx-line-strong text-[12px] text-cx-faint">No logo</span>
        )}
        <input id="logo-file" type="file" accept="image/png,image/jpeg,image/webp" onChange={pick} className="text-[13px] text-cx-text-2 file:mr-3 file:h-8 file:rounded-md file:border file:border-cx-line-strong file:bg-cx-card file:px-3 file:text-[13px] file:font-medium file:text-cx-text" />
      </div>
      <input type="hidden" name="logo_data" value={data} />
      {note && <p role="alert" className="mt-1 text-[12.5px] text-cx-bad">{note}</p>}
      {current && (
        <label className="mt-2 flex items-center gap-2 text-[13px] text-cx-text-2">
          <input type="checkbox" name="clear_logo" /> Remove the current logo
        </label>
      )}
    </div>
  );
}
