import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Status, btnPrimary, btnGhost, btnQuiet, inputCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { AlbumUpload } from "@/components/album-upload";
import { addEntry, saveYearbookPhoto, entryAction } from "../actions";

export const metadata = { title: "Yearbook" };
type E = { id: number; author: string; author_programme: string | null; kind: string; body: string | null; has_photo: boolean; status: string; reason: string | null; mine: boolean; created_at: string };

export default async function YearbookPage({ params }: { params: Promise<{ year: string }> }) {
  const { db, org, memberId } = await requireSetUp();
  const { year: raw } = await params;
  if (!/^\d{4}$/.test(raw)) notFound();
  const year = Number(raw); const L = loose(db);
  const [list, pend, mine] = await Promise.all([
    L.rpc("yearbook_entries", { p_org: org.id, p_year: year, p_status: "approved", p_limit: 60 }),
    L.rpc("yearbook_entries", { p_org: org.id, p_year: year, p_status: "pending", p_limit: 60 }),
    L.rpc("_my_batch", { p_org: org.id }),
  ]);
  const { data: yl } = await L.rpc("yearbook_list", { p_org: org.id });
  const known = ((yl ?? []) as { batch_year: number }[]).some((y) => y.batch_year === year);
  if (!known && mine.data !== year) notFound();
  const entries = (list.data ?? []) as E[]; const waiting = (pend.data ?? []) as E[];
  const canWrite = !!memberId && mine.data === year;
  const Entry = ({ e, admin }: { e: E; admin?: boolean }) => (
    <li className="px-5 py-4">
      <p className="text-[13px] text-cx-muted"><span className="font-medium text-cx-text">{e.author}</span>{e.author_programme ? `, ${e.author_programme}` : ""} · {fmtWhen(e.created_at)} · {e.kind === "memory" ? "Memory" : e.kind === "photo" ? "Photo" : "Message"}
        {e.status !== "approved" && <span className="ml-2"><Status tone={e.status === "pending" ? "warn" : "bad"}>{e.status === "pending" ? "Waiting for approval" : e.status === "rejected" ? `Not approved${e.reason ? `: ${e.reason}` : ""}` : "Hidden"}</Status></span>}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {e.has_photo && (<img src={`/api/album?kind=yearbook&id=${e.id}`} alt={e.body ?? `Photo by ${e.author}`} loading="lazy" className="mt-2 max-h-80 rounded-md border border-cx-line object-cover" />)}
      {e.body && <p className="mt-1 whitespace-pre-line text-[14.5px] leading-6 text-cx-text-2">{e.body}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {e.mine && <ActionForm action={entryAction}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="action" value="remove" /><Submit className={btnQuiet} pending="…">Remove mine</Submit></ActionForm>}
        {admin && e.status === "pending" && <ActionForm action={entryAction}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="action" value="approve" /><Submit className={btnPrimary} pending="…">Approve</Submit></ActionForm>}
        {admin && e.status === "pending" && <ActionForm action={entryAction} className="flex gap-2"><input type="hidden" name="id" value={e.id} /><input type="hidden" name="action" value="reject" /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required maxLength={300} placeholder="Reason" className={`${inputCls} w-48`} /></label><Submit className={btnGhost} pending="…">Reject</Submit></ActionForm>}
        {admin && e.status === "approved" && <ActionForm action={entryAction} className="flex gap-2"><input type="hidden" name="id" value={e.id} /><input type="hidden" name="action" value="hide" /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason to hide <input name="reason" required maxLength={300} placeholder="Reason to hide" className={`${inputCls} w-44`} /></label><Submit className={btnQuiet} pending="…">Hide</Submit></ActionForm>}
      </div>
    </li>
  );
  return (
    <div className="space-y-4">
      <PageHeader title={`Batch of ${year}`} keep sub="Yearbook"><Link href="/yearbook" className={btnGhost}>All yearbooks</Link></PageHeader>
      {waiting.length > 0 && <Section title="Waiting for approval" keep desc="Only you and the other organisers of this batch see these." flush><ul className="divide-y divide-cx-line">{waiting.map((e) => <Entry key={e.id} e={e} admin />)}</ul></Section>}
      <Section title="Entries" right={canWrite ? <AlbumUpload scope="yearbook" id={year} save={saveYearbookPhoto} extra={String(year)} label="Add a photo" /> : undefined} flush>
        {entries.length ? <ul className="divide-y divide-cx-line">{entries.map((e) => <Entry key={e.id} e={e} />)}</ul> : <Empty>Nothing here yet. Be the first to write.</Empty>}
        {canWrite && (
          <div className="border-t border-cx-line px-5 py-4">
            <ActionForm action={addEntry} reset>
              <input type="hidden" name="year" value={year} />
              <label className="block text-[12.5px] text-cx-muted">Write a message or a memory for your batch <textarea name="body" required rows={3} maxLength={1500} placeholder="Write a message or a memory for your batch" className={inputCls} /></label>
              <div className="mt-2 flex items-center gap-3"><select name="kind" className={`${inputCls} w-40`}><option value="message">Message</option><option value="memory">Memory</option></select><Submit className={btnPrimary} pending="Adding">Add</Submit></div>
            </ActionForm>
          </div>
        )}
      </Section>
    </div>
  );
}
