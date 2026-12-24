/* eslint-disable @next/next/no-img-element -- Cloudinary already serves sized, compressed images */
"use client";
import { AnnounceIcon } from "@/components/icons";
import { useState } from "react";
import { EmptyState } from "@/components/ui/empty";
import { SidePanel } from "@/ui/kit";
import { cldImage } from "@/lib/cloudinary-url";

export type AnnItem = { id: number; title: string; body: string; date: string; imageUrl?: string | null };

// Clickable announcement rows; a row opens the full announcement at the side of the page.
export function AnnouncementsList({ items, emptyLabel }: { items: AnnItem[]; emptyLabel: string }) {
  const [sel, setSel] = useState<AnnItem | null>(null);
  if (!items.length) return <EmptyState title={emptyLabel} />;

  return (
    <>
      <ul className="space-y-1">
        {items.map((a) => (
          <li key={a.id}>
            <button
              onClick={() => setSel(a)}
              className="flex w-full gap-3 rounded-md p-2.5 text-left transition-colors hover:bg-panel"
            >
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center">
                <AnnounceIcon size={26} />
              </span>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-ink-900">{a.title}</div>
                <div className="line-clamp-1 hidden text-[13px] text-ink-900 sm:block">{a.body}</div>
                <div className="mt-0.5 text-[12px] text-ink-900">{a.date}</div>
              </div>
            </button>
          </li>
        ))}
      </ul>

      <SidePanel open={!!sel} onClose={() => setSel(null)} title={sel?.title ?? ""}>
        {sel && (
          <div className="space-y-4">
            <div className="text-[13px] font-medium text-ink-900">{sel.date}</div>
            {sel.imageUrl && (
              <img src={cldImage(sel.imageUrl, "c_limit,w_1400,q_auto,f_auto")} alt=""
                className="max-h-[50vh] w-full rounded-[8px] object-contain" />
            )}
            <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-ink-900">{sel.body}</p>
          </div>
        )}
      </SidePanel>
    </>
  );
}
