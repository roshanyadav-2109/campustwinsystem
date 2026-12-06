/* eslint-disable @next/next/no-img-element -- Cloudinary already serves sized, compressed images */
"use client";
import { useEffect, useState } from "react";
import { Card } from "@/ui/parts";
import { Icon } from "@/components/console/icons";
import { cldImage } from "@/lib/cloudinary-url";
import { shortDay } from "@/components/dashboards/family-parts";
import type { NoticeItem, NoticeFile } from "@/components/dashboards/family-data";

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
    <Card title={<span className="inline-flex items-center gap-2"><span className="ct-title-mark" aria-hidden><Icon name="announcements" size={16} /></span>Notices &amp; Announcements</span>} href="/dashboard/announcements" className="w-full">
      {items.length === 0 ? <div className="ct-meta">No notices yet</div> : (
        <ul className="ct-scroll -my-1 -mr-3 flex max-h-[560px] flex-col gap-1 overflow-y-auto pr-3">
          {items.map((a) => (
            <li key={a.id}>
              {/* title, two lines of the notice itself, then a row with the published date (capsule) and what is
                  attached (owner, 5 Dec) */}
              <button type="button" onClick={() => setSel(a)} className="ct-row-link -mx-2 flex w-[calc(100%+16px)] flex-col items-stretch gap-1 px-2 py-2 text-left">
                <span className="line-clamp-2 text-[14px] font-semibold leading-5 text-[var(--ct-text)]" title={a.title}>{a.title}</span>
                {a.body && (
                  <span className="text-[13px] leading-[19px] text-[#4b5565]">
                    <span className="line-clamp-2">{a.body}</span>
                    <span className="font-medium text-[#2a5ee0]">More</span>
                  </span>
                )}
                {/* a picture shows itself, as a small rounded preview (owner, 5 Dec) */}
                {picOf(a) && <img src={picOf(a)!} alt="" loading="lazy" className="mt-1.5 aspect-[16/7] w-full rounded-[8px] border border-[#e3e5e4] object-cover" />}
                <span className="mt-1 flex items-center gap-2">
                  <span className="ct-capsule">{shortDay(a.date)}</span>
                  <Attached a={a} />
                </span>
                {/* who sent it, below the date: "By name, position" (owner, 5 Dec) */}
                {a.by && <span className="text-[12px] text-[var(--ct-muted)]">By <span className="font-medium text-[#4b5565]">{a.by.name}</span>{a.by.position ? `, ${a.by.position}` : ""}</span>}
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
              <span className="inline-flex rounded-full bg-[#eef0f2] px-2.5 py-0.5 text-[12px] font-medium text-[#4b5565]">{shortDay(sel.date)}</span>
              <h2 className="mt-1 text-[16px] font-bold text-[var(--ct-text)]">{sel.title}</h2>
              {sel.by && <div className="mt-1 text-[13px] text-[var(--ct-muted)]">By <span className="font-medium text-[var(--ct-text)]">{sel.by.name}</span>{sel.by.position ? `, ${sel.by.position}` : ""}</div>}
            </div>
            <div className="mt-4 flex-1 overflow-y-auto">
              {sel.imageUrl && <img src={cldImage(sel.imageUrl, "c_limit,w_1400,q_auto,f_auto")} alt="" className="mb-4 max-h-[50vh] w-full rounded-[8px] border border-[#e3e5e4] object-contain" />}
              <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--ct-text)]">{sel.body}</p>
              <NoticeFiles files={sel.files ?? []} />
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

// what a notice carries, as a small overlapping row: the picture (a small circle), then up to 3 file icons, then "+2"
const picOf = (a: NoticeItem) => a.imageUrl ?? a.files?.find((f) => f.kind === "image")?.url ?? null;
function Attached({ a }: { a: NoticeItem }) {
  const pic = picOf(a); // shown above as a preview, so not repeated in the stack
  const all = (a.files ?? []).filter((f) => !(f.kind === "image" && f.url === pic)).map((f) => ({ f }));
  if (!all.length) return null;
  const shown = all.slice(0, 3), more = all.length - shown.length;
  return (
    <span className="ct-stack" aria-label={`${all.length} attachments`}>
      {shown.map((x, i) => <span key={i} className="ct-stack-item"><FileIcon kind={x.f.kind} size={14} /></span>)}
      {more > 0 && <span className="ct-stack-more">+{more}</span>}
    </span>
  );
}

// ---------------------------------------------------------------- attachments
// Files show the makers' own icons (owner, 5 Dec: official Google / Microsoft / Adobe icons; CampusTwin is their
// partner). Pictures show themselves; links and videos get a plain line icon.
const OFFICIAL: Partial<Record<NoticeFile["kind"], string>> = {
  pdf: "/brand/files/pdf.svg", word: "/brand/files/word.svg", excel: "/brand/files/excel.svg", powerpoint: "/brand/files/powerpoint.svg",
  gdoc: "/brand/files/gdocs.svg", gsheet: "/brand/files/gsheets.svg", gslide: "/brand/files/gslides.svg",
};
function FileIcon({ kind, size = 20 }: { kind: NoticeFile["kind"]; size?: number }) {
  const src = OFFICIAL[kind];
  if (src) return <img src={src} alt="" width={size} height={size} className="shrink-0 object-contain" style={{ width: size, height: size }} />;
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="#4b5565" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      {kind === "video" ? <><rect x="2.5" y="4.5" width="15" height="11" rx="2.5" /><path d="M8.5 7.75V12.25L12.5 10L8.5 7.75Z" fill="#4b5565" /></>
        : kind === "link" ? <><path d="M8.5 11.5L11.5 8.5" /><path d="M9.25 6.25L10.5 5A3 3 0 0 1 15 9.5L13.75 10.75" /><path d="M10.75 13.75L9.5 15A3 3 0 0 1 5 10.5L6.25 9.25" /></>
        : <><rect x="3" y="3.5" width="14" height="13" rx="2" /><circle cx="7.5" cy="8" r="1.5" /><path d="M3.5 14L8 10.5L11 13L13.5 11L16.5 13.5" /></>}
    </svg>
  );
}
const ytId = (url: string) => url.match(/(?:youtu\.be\/|v=|embed\/)([\w-]{11})/)?.[1] ?? null;

// Inside an opened notice: pictures in a grid, a video playing in place, documents as rows with a download, links as
// small preview cards.
function NoticeFiles({ files }: { files: NoticeFile[] }) {
  if (!files.length) return null;
  const pics = files.filter((f) => f.kind === "image"), vids = files.filter((f) => f.kind === "video"), docs = files.filter((f) => !!OFFICIAL[f.kind]), links = files.filter((f) => f.kind === "link");
  return (
    <div className="mt-5 flex flex-col gap-4">
      {pics.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {pics.map((f) => <a key={f.url} href={f.url} target="_blank" rel="noopener" className="block overflow-hidden rounded-[8px] border border-[#e3e5e4]"><img src={f.url} alt={f.name} className="aspect-[4/3] w-full object-cover" /></a>)}
        </div>
      )}
      {vids.map((f) => { const id = ytId(f.url); return id ? (
        <div key={f.url} className="aspect-video overflow-hidden rounded-[8px] border border-[#e3e5e4]">
          <iframe src={`https://www.youtube-nocookie.com/embed/${id}`} title={f.name} className="h-full w-full" allow="encrypted-media; picture-in-picture" allowFullScreen loading="lazy" />
        </div>
      ) : <a key={f.url} href={f.url} target="_blank" rel="noopener" className="text-[14px] text-[#2a5ee0] underline">{f.name}</a>; })}
      {docs.length > 0 && (
        <ul className="flex flex-col gap-1">
          {docs.map((f) => (
            <li key={f.url}>
              <a href={f.url} download className="ct-row-link -mx-2 flex items-center gap-3 px-2 py-2">
                <FileIcon kind={f.kind} size={24} />
                <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-[var(--ct-text)]" title={f.name}>{f.name}</span>
                {f.size && <span className="text-[12px] tabular-nums text-[var(--ct-muted)]">{f.size}</span>}
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="text-[var(--ct-muted)]"><path d="M10 3.5V12.5M6 9L10 13L14 9M4 16.5H16" /></svg>
              </a>
            </li>
          ))}
        </ul>
      )}
      {links.map((f) => (
        <a key={f.url} href={f.url} target="_blank" rel="noopener" className="flex items-center gap-3 rounded-[8px] border border-[#e3e5e4] px-3 py-2.5 hover:bg-[#f6f8fa]">
          <FileIcon kind="link" size={22} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-medium text-[var(--ct-text)]">{f.name}</span>
            <span className="block truncate text-[12px] text-[var(--ct-muted)]">{f.site ?? f.url.replace(/^https?:\/\//, "").split("/")[0]}</span>
          </span>
        </a>
      ))}
    </div>
  );
}
