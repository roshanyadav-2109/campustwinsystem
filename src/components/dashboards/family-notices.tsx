/* eslint-disable @next/next/no-img-element -- Cloudinary already serves sized, compressed images */
"use client";
import { useEffect, useState } from "react";
import { Card } from "@/ui/parts";
import { cldImage } from "@/lib/cloudinary-url";
import { DateTile, shortDay } from "@/components/dashboards/family-parts";
import type { NoticeItem } from "@/components/dashboards/family-data";

// The latest notices; a row opens the whole notice (text and picture) over the page. Escape or the X closes it.
export function NoticesCard({ items }: { items: NoticeItem[] }) {
  const [sel, setSel] = useState<NoticeItem | null>(null);
  useEffect(() => {
    if (!sel) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSel(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sel]);
  return (
    <Card title="Notices" href="/dashboard/announcements" className="w-full">
      {items.length === 0 ? <div className="ct-meta">No notices yet</div> : (
        <ul className="-my-1 flex flex-col gap-1">
          {items.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => setSel(a)} className="ct-row-link -mx-2 flex w-[calc(100%+16px)] items-center gap-3 px-2 py-1.5 text-left">
                <DateTile iso={a.date} hue="var(--ct-crimson)" />
                <span className="line-clamp-2 min-w-0 flex-1 text-[14px] font-medium text-[var(--ct-text)]" title={a.title}>{a.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {sel && (
        <div role="dialog" aria-modal="true" aria-label={sel.title} className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setSel(null)} />
          <div className="relative z-10 flex max-h-[88vh] w-full flex-col rounded-t-[12px] border border-[#e3e5e4] bg-white p-5 sm:max-w-[640px] sm:rounded-[12px] sm:p-6">
            <button type="button" aria-label="Close" title="Close" onClick={() => setSel(null)} className="ct-icon-btn absolute right-3 top-3" autoFocus>
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden><path d="M5 5L15 15M15 5L5 15" /></svg>
            </button>
            <div className="pr-10">
              <div className="ct-meta">{shortDay(sel.date)}</div>
              <h2 className="mt-1 text-[16px] font-bold text-[var(--ct-text)]">{sel.title}</h2>
            </div>
            <div className="mt-4 flex-1 overflow-y-auto">
              {sel.imageUrl && <img src={cldImage(sel.imageUrl, "c_limit,w_1400,q_auto,f_auto")} alt="" className="mb-4 max-h-[50vh] w-full rounded-[8px] border border-[#e3e5e4] object-contain" />}
              <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--ct-text)]">{sel.body}</p>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
