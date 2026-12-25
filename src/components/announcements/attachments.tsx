// What a notice carries (owner, 25 Dec 2026): in a list only a paperclip says there is something attached; opening the
// notice shows the attachments under its words. Today a notice can carry one picture (0032); files of other kinds
// would join this same list.
/* eslint-disable @next/next/no-img-element -- Cloudinary already serves a sized image */
import { Icon } from "@/ui/kit";
import { cldImage } from "@/lib/cloudinary-url";

export type Attachment = { url: string; kind: "image"; name?: string };
export const attachmentsOf = (a: { imageUrl?: string | null }): Attachment[] => (a.imageUrl ? [{ url: a.imageUrl, kind: "image", name: "Picture" }] : []);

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

/** Inside an open notice, after its words: each picture as a tile that opens full size in a new page. */
export function Attachments({ items }: { items: Attachment[] }) {
  if (!items.length) return null;
  return (
    <section aria-label="Attachments" className="mt-1">
      <h3 className="mb-2 flex items-center gap-1.5 text-[14px] font-semibold"><Icon name="paperclip" size={15} />Attachments<span className="font-normal">{items.length}</span></h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
        {items.map((f) => (
          <a key={f.url} href={cldImage(f.url, "q_auto,f_auto")} target="_blank" rel="noopener" className="group block overflow-hidden rounded-[8px] bg-[var(--k-sec,#f4f4f4)]" aria-label={`${f.name ?? "Picture"}, opens full size in a new page`}>
            <img src={cldImage(f.url, "c_fill,w_400,h_260,q_auto,f_auto")} alt="" loading="lazy" className="aspect-[20/13] w-full object-cover transition-transform group-hover:scale-[1.02]" />
            <span className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]"><span className="truncate">{f.name ?? "Picture"}</span><Icon name="external" size={13} /></span>
          </a>
        ))}
      </div>
    </section>
  );
}
