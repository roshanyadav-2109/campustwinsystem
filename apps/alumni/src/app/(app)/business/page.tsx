import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Status, btnPrimary, btnGhost, btnQuiet, inputBase, inputCls, labelCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveBusiness, saveOffer, closeItem } from "./actions";

export const metadata = { title: "Business connect" };
type Item = { id: number; kind: string; title: string; body: string | null; benefit: string | null; valid_until: string | null; apply_url: string | null; status: string; reject_reason: string | null };
type Biz = { id: number; name: string; industry: string | null; description: string | null; city: string | null; website: string | null; contact_email: string | null; contact_phone: string | null; status: string; reject_reason: string | null; owner: string; owner_batch: number | null; mine: boolean; items: Item[]; total: number };
const tone = (s: string) => (s === "approved" ? "ok" : s === "rejected" ? "bad" : s === "closed" ? "off" : "warn") as "ok" | "bad" | "off" | "warn";
const word = (s: string) => (s === "approved" ? "Live" : s === "pending" ? "Waiting for approval" : s === "rejected" ? "Not approved" : "Closed");

export default async function BusinessPage({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string; page?: string }> }) {
  const { db, org, memberId, isOffice } = await requireSetUp();
  const sp = await searchParams; const page = Math.max(1, Number(sp.page) || 1);
  const L = loose(db);
  const kind = sp.kind === "offer" || sp.kind === "service" ? sp.kind : null;
  const [all, mine] = await Promise.all([
    L.rpc("business_directory", { p_org: org.id, p_q: sp.q || null, p_kind: kind, p_mine: false, p_limit: 30, p_offset: (page - 1) * 30 }),
    memberId ? L.rpc("business_directory", { p_org: org.id, p_mine: true, p_limit: 10 }) : Promise.resolve({ data: [] }),
  ]);
  const list = ((all.data ?? []) as Biz[]).filter((b) => b.status === "approved" || isOffice); const own = (mine.data ?? []) as Biz[];
  return (
    <div className="space-y-4">
      <PageHeader title="Business connect" sub="Businesses run by alumni, offers for fellow alumni, and people you can hire.">
        {isOffice && <Link href="/office/business" className={btnGhost}>Approvals</Link>}
      </PageHeader>
      <form action="/business" className="flex flex-wrap gap-2">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search name, field, city" className={`${inputBase} w-64`} />
        <select name="kind" defaultValue={kind ?? ""} className={inputBase}><option value="">Everything</option><option value="offer">Offers for alumni</option><option value="service">Hire an alumnus</option></select>
        <button className={btnGhost} type="submit">Search</button>
      </form>
      {list.length ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {list.map((b) => (
            <article key={b.id} className="rounded-[10px] border border-cx-line bg-cx-card p-5">
              <div className="flex items-start justify-between gap-3"><h2 className="text-[16px] font-semibold text-cx-text">{b.name}</h2>{b.status !== "approved" && <Status tone={tone(b.status)}>{word(b.status)}</Status>}</div>
              <p className="text-[13px] text-cx-muted">{[b.industry, b.city].filter(Boolean).join(" · ")}{(b.industry || b.city) ? " · " : ""}by {b.owner}{b.owner_batch ? ` (${b.owner_batch})` : ""}</p>
              {b.description && <p className="mt-2 text-[14px] leading-6 text-cx-text-2">{b.description}</p>}
              <ul className="mt-3 space-y-2">
                {b.items.map((i) => (
                  <li key={i.id} className="rounded-md border border-cx-line px-3 py-2 text-[13.5px]">
                    <p className="font-medium text-cx-text">{i.kind === "service" ? "Hire an alumnus: " : "Offer: "}{i.title}{i.benefit ? ` (${i.benefit})` : ""}</p>
                    {i.body && <p className="text-cx-text-2">{i.body}</p>}
                    <p className="text-[12.5px] text-cx-muted">{i.valid_until ? `Until ${fmtDate(i.valid_until)}` : ""}{i.status !== "approved" ? ` ${word(i.status)}` : ""}{i.apply_url && <> · <a href={i.apply_url} target={i.apply_url.startsWith("https") ? "_blank" : undefined} rel="noreferrer" className="text-cx-link hover:underline">Contact</a></>}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-3 flex flex-wrap gap-x-4 text-[13px] text-cx-text-2">{b.website && <a href={b.website} target="_blank" rel="noreferrer" className="text-cx-link hover:underline">Website</a>}{b.contact_email && <a href={`mailto:${b.contact_email}`} className="text-cx-link hover:underline">{b.contact_email}</a>}{b.contact_phone && <span>{b.contact_phone}</span>}</p>
            </article>
          ))}
        </div>
      ) : <Section><Empty>{sp.q || kind ? "Nothing matches your search." : "No businesses listed yet."}</Empty></Section>}
      {memberId && (
        <Section title="Your listings" keep desc="List your own business or practice. The alumni office checks every listing and offer before others see it.">
          {own.map((b) => (
            <div key={b.id} className="mb-5 rounded-md border border-cx-line p-4">
              <div className="flex items-center justify-between gap-3"><p className="text-[15px] font-semibold text-cx-text">{b.name}</p>
                <span className="flex items-center gap-3"><Status tone={tone(b.status)}>{word(b.status)}{b.reject_reason ? `: ${b.reject_reason}` : ""}</Status>
                  {b.status !== "closed" && <ActionForm action={closeItem}><input type="hidden" name="kind" value="business" /><input type="hidden" name="id" value={b.id} /><Submit className={btnQuiet} pending="…">Close</Submit></ActionForm>}</span></div>
              <ul className="mt-2 space-y-1 text-[13.5px] text-cx-text-2">{b.items.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3"><span>{i.kind === "service" ? "Service" : "Offer"}: {i.title} <span className="text-cx-muted">· {word(i.status)}{i.reject_reason ? `: ${i.reject_reason}` : ""}</span></span>
                  <ActionForm action={closeItem}><input type="hidden" name="kind" value="offer" /><input type="hidden" name="id" value={i.id} /><Submit className={btnQuiet} pending="…">Close</Submit></ActionForm></li>))}</ul>
              {b.status !== "closed" && b.status !== "rejected" && (
                <ActionForm action={saveOffer} reset className="mt-3 grid gap-2 sm:grid-cols-4">
                  <input type="hidden" name="business_id" value={b.id} />
                  <select name="kind" className={inputCls}><option value="offer">Offer for alumni</option><option value="service">Hire an alumnus (service)</option></select>
                  <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Title <input name="title" required maxLength={160} placeholder="Title" className={inputCls} /></label>
                  <input name="benefit" maxLength={120} placeholder="Benefit, e.g. 10% off" className={inputCls} />
                  <input name="valid_until" type="date" className={inputCls} />
                  <input name="body" maxLength={2000} placeholder="Details" className={`${inputCls} sm:col-span-2`} />
                  <input name="apply_url" maxLength={300} placeholder="Contact link (https or mailto)" className={`${inputCls} sm:col-span-1`} />
                  <Submit className={btnGhost} pending="Adding">Add item</Submit>
                </ActionForm>
              )}
            </div>
          ))}
          <ActionForm action={saveBusiness} reset className="grid gap-3 sm:grid-cols-2">
            <div><label className={labelCls} htmlFor="name">Business name</label><input id="name" name="name" required maxLength={120} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="industry">Field</label><input id="industry" name="industry" maxLength={80} className={inputCls} /></div>
            <div className="sm:col-span-2"><label className={labelCls} htmlFor="description">What you do</label><textarea id="description" name="description" rows={3} maxLength={2000} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="city">City</label><input id="city" name="city" maxLength={80} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="website">Website (https)</label><input id="website" name="website" maxLength={300} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="email">Contact email (shown to alumni)</label><input id="email" name="email" type="email" maxLength={200} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="phone">Contact phone (shown to alumni)</label><input id="phone" name="phone" maxLength={20} className={inputCls} /></div>
            <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Saving">List my business</Submit></div>
          </ActionForm>
        </Section>
      )}
      {(((all.data as Biz[] | null)?.[0]?.total) ?? 0) > 30 && <div className="flex gap-2">{page > 1 && <Link className={btnGhost} href={`/business?page=${page - 1}`}>Previous</Link>}<Link className={btnGhost} href={`/business?page=${page + 1}`}>Next</Link></div>}
    </div>
  );
}
