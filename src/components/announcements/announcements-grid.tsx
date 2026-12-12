/* eslint-disable @next/next/no-img-element -- Cloudinary already serves sized, compressed images */
"use client";
import { useState } from "react";
import { AnnounceIcon, CloseIcon } from "@/components/icons";
import { cldImage } from "@/lib/cloudinary-url";
import type { NoticeExtra } from "@/lib/notice-types";
import { NoticeInteract } from "./notice-interact";

export type AnnItem = { id: number; poster: string; time: string; title: string; body: string; scope: string; imageUrl?: string | null; extra?: NoticeExtra | null };

const chipCls = "rounded-sm border px-1.5 py-0.5 text-[11px] font-semibold";
// a small chip for a notice the sender marked
export function LabelChip({ label }: { label: "urgent" | "important" | null | undefined }) {
  if (!label) return null;
  return <span className={`${chipCls} ${label === "urgent" ? "border-[#c8102e] bg-[#c8102e] text-white" : "border-[#c8102e]/40 text-[#c8102e]"}`}>{label === "urgent" ? "Urgent" : "Important"}</span>;
}

// Clickable announcement cards; a card opens a ~70% modal with the full text.
export function AnnouncementsGrid({ items }: { items: AnnItem[] }) {
  const [sel, setSel] = useState<number | null>(null);
  const [live, setLive] = useState<Record<number, Partial<NoticeExtra>>>({});
  const [filter, setFilter] = useState<"all" | "urgent" | "important" | "polls">("all");
  // what the person did in the open notice (a like, a vote, a comment) shows on the card straight away
  const withLive = (a: AnnItem): AnnItem => (a.extra ? { ...a, extra: { ...a.extra, ...live[a.id] } } : a);
  const all = items.map(withLive);
  const sel0 = sel != null ? all.find((a) => a.id === sel) ?? null : null;
  const count = { urgent: all.filter((a) => a.extra?.label === "urgent").length, important: all.filter((a) => a.extra?.label === "important").length, polls: all.filter((a) => a.extra?.poll).length };
  const shown = all.filter((a) => filter === "all" || (filter === "polls" ? !!a.extra?.poll : a.extra?.label === filter));
  const showChips = count.urgent + count.important + count.polls > 0;
  return (
    <div>
      {showChips && (
        <nav aria-label="Filter notices" className="mb-3 flex flex-wrap gap-1.5">
          {([["all", `All ${all.length}`], ["urgent", `Urgent ${count.urgent}`], ["important", `Important ${count.important}`], ["polls", `Polls ${count.polls}`]] as const).map(([k, label]) => (
            <button key={k} type="button" onClick={() => setFilter(k)} aria-pressed={filter === k}
              className={`rounded-sm border px-3 py-1.5 text-[13px] font-medium ${filter === k ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700 hover:bg-panel"}`}>{label}</button>
          ))}
        </nav>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((a) => (
          <button
            key={a.id}
            onClick={() => setSel(a.id)}
            className="flex flex-col rounded-sm border border-hair bg-surface p-4 text-left sm:p-5 transition-colors hover:border-[#2a5ee0]/40"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center">
                <AnnounceIcon size={30} />
              </span>
              <div className="min-w-0">
                <div className="text-[14px] font-bold text-ink-900">{a.poster}</div>
                <div className="text-[12px] text-ink-900">{a.time}</div>
              </div>
              <span className="ml-auto self-start"><LabelChip label={a.extra?.label} /></span>
            </div>

            {a.imageUrl && (
              <img src={cldImage(a.imageUrl, "c_fill,w_640,h_320,q_auto,f_auto")} alt="" loading="lazy"
                className="mt-4 h-36 w-full rounded-sm border border-hair object-cover" />
            )}

            <div className="mt-4 flex gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-[16px] font-bold leading-snug text-ink-900">{a.title}</h2>
                <div className="relative mt-1.5 max-h-[3rem] overflow-hidden sm:max-h-[5.5rem]">
                  <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-ink-900">{a.body}</p>
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-7 bg-gradient-to-t from-surface to-transparent" />
                </div>
              </div>
              <span aria-hidden className="w-[3px] shrink-0 self-stretch rounded-full bg-[#c8102e]/25" />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 text-[12px] font-medium text-ink-700">
              <span>{a.scope}</span>
              {a.extra?.poll && <span>Poll</span>}
              {a.extra?.reactions && (a.extra.like + a.extra.ack > 0) && <span>{a.extra.like + a.extra.ack} reactions</span>}
              {a.extra?.comments && a.extra.comment_count > 0 && <span>{a.extra.comment_count} comments</span>}
              {a.extra && !a.extra.read && !a.extra.sender && <span className="text-[#2a5ee0]">New</span>}
            </div>
          </button>
        ))}
      </div>

      {sel0 && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-ink-900/40 backdrop-blur-md" onClick={() => setSel(null)} />
          <div className="relative z-10 flex h-[85vh] w-[92vw] flex-col rounded-sm bg-surface p-6 shadow-[var(--shadow-pop)] sm:h-[70vh] sm:w-[70vw]">
            <button
              aria-label="Close"
              onClick={() => setSel(null)}
              className="absolute right-3 top-3 rounded-sm p-1.5 text-ink-900 hover:bg-panel"
            >
              <CloseIcon size={20} />
            </button>
            <div className="flex items-center gap-2.5 pr-8">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center">
                <AnnounceIcon size={32} />
              </span>
              <div>
                <div className="text-[14px] font-bold text-ink-900">{sel0.poster}</div>
                <div className="text-[12px] text-ink-900">{sel0.time}</div>
              </div>
              <LabelChip label={sel0.extra?.label} />
            </div>
            <h2 className="mt-4 text-[20px] font-bold leading-snug text-ink-900">{sel0.title}</h2>
            <div className="mt-3 flex-1 overflow-y-auto">
              {sel0.imageUrl && (
                <img src={cldImage(sel0.imageUrl, "c_limit,w_1400,q_auto,f_auto")} alt=""
                  className="mb-4 max-h-[50vh] w-full rounded-sm border border-hair object-contain" />
              )}
              <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-ink-900">{sel0.body}</p>
              {sel0.extra && <NoticeInteract key={sel0.id} id={sel0.id} extra={sel0.extra} onChanged={(patch) => setLive((cur) => ({ ...cur, [sel0.id]: { ...cur[sel0.id], ...patch } }))} />}
            </div>
            <div className="mt-4 border-t border-dashed border-hair pt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-900">{sel0.scope}</div>
          </div>
        </div>
      )}
    </div>
  );
}