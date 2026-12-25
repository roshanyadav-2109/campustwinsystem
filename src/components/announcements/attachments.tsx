// What a notice carries (owner, 25 Dec 2026): in a list only a paperclip says there is something attached; opening the
// notice shows the attachments under its words. Older notices carry one picture (0032, image_url); newer ones a list of
// pictures and documents (1061, files). Both show as one list.
/* eslint-disable @next/next/no-img-element -- Cloudinary already serves a sized image */
import { Icon } from "@/ui/kit";
import { cldImage } from "@/lib/cloudinary-url";
import { sizeWords, type NoticeFileKind } from "@/lib/notice-files";

export type Attachment = { url: string; kind: NoticeFileKind; name: string; size?: string };
// the homes hold the size already in words, the notice pages in bytes
type Stored = { url: string; kind: string; name: string; size?: number | string };
const KINDS: string[] = ["image", "pdf", "word", "excel", "powerpoint"];
export const attachmentsOf = (a: { imageUrl?: string | null; files?: Stored[] }): Attachment[] => [
  ...(a.imageUrl ? [{ url: a.imageUrl, kind: "image" as const, name: "Picture" }] : []),
  ...(a.files ?? []).filter((f) => KINDS.includes(f.kind)).map((f) => ({ url: f.url, kind: f.kind as NoticeFileKind, name: f.name, size: typeof f.size === "number" ? sizeWords(f.size) : f.size })),
];

/** Beside a title in a list: a paperclip and how many, nothing when there are none. */
export function ClipMark({ n }: { n: number }) {
  if (!n) return null;
  const say = `${n} ${n === 1 ? "attachment" : "attachments"}`;
  return <span className="inline-flex shrink-0 items-center gap-0.5 align-middle font-normal tabular-nums" role="img" aria-label={say} title={say}><Icon name="paperclip" size={15} />{n > 1 ? n : null}</span>;
}

/** A title with its paperclip, for the first column of a notice list. */
export function TitleWithClip({ title, n, bold }: { title: string; n: number; bold?: boolean }) {
  return <span className="inline-flex max-w-full items-center gap-2"><span className={`min-w-0 truncate ${bold ? "font-semibold" : ""}`}>{title}</span><ClipMark n={n} /></span>;
}

/** Inside an open notice, after its words: each picture as a tile that opens full size in a new page, then each
 *  document as a row with its maker's icon, name and size. */
export function Attachments({ items }: { items: Attachment[] }) {
  if (!items.length) return null;
  const pics = items.filter((f) => f.kind === "image"), docs = items.filter((f) => f.kind !== "image");
  return (
    <section aria-label="Attachments" className="mt-1 min-w-0 max-w-full">
      <h3 className="mb-2 flex items-center gap-1.5 text-[14px] font-semibold"><Icon name="paperclip" size={15} />Attachments<span className="font-normal">{items.length}</span></h3>
      {pics.length > 0 && <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
        {pics.map((f) => (
          <a key={f.url} href={cldImage(f.url, "q_auto,f_auto")} target="_blank" rel="noopener" className="group block overflow-hidden rounded-[8px] bg-[var(--k-sec,#f4f4f4)]" aria-label={`${f.name}, opens full size in a new page`}>
            <img src={cldImage(f.url, "c_fill,w_400,h_260,q_auto,f_auto")} alt="" loading="lazy" className="aspect-[20/13] w-full object-cover transition-transform group-hover:scale-[1.02]" />
            <span className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]"><span className="truncate" title={f.name}>{f.name}</span><Icon name="external" size={13} /></span>
          </a>
        ))}
      </div>}
      {docs.length > 0 && <ul className={`flex flex-col gap-2 ${pics.length ? "mt-2" : ""}`}>
        {docs.map((f) => (
          <li key={f.url}>
            <a href={f.url} target="_blank" rel="noopener" className="flex min-h-[46px] items-center gap-3 rounded-[8px] bg-[var(--k-sec,#f4f4f4)] px-3 py-2 text-[14px]" aria-label={`${f.name}, opens in a new page`}>
              <img src={`/brand/files/${f.kind}.svg`} alt="" width={24} height={24} className="h-6 w-6 shrink-0 object-contain" />
              <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
              {f.size && <span className="shrink-0 tabular-nums">{f.size}</span>}
              <Icon name="external" size={13} />
            </a>
          </li>
        ))}
      </ul>}
    </section>
  );
}
