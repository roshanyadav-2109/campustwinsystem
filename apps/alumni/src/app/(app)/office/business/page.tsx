import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, btnPrimary, btnGhost, inputCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { moderateItem } from "../../business/actions";

export const metadata = { title: "Business approvals" };
type Item = { id: number; kind: string; title: string; body: string | null; status: string };
type Biz = { id: number; name: string; industry: string | null; description: string | null; city: string | null; website: string | null; status: string; owner: string; owner_batch: number | null; items: Item[] };

export default async function OfficeBusiness() {
  const c = await requireSetUp();
  if (!c.isOffice || !c.hasAny(["owner", "office_admin", "moderator"])) redirect("/home");
  const { data } = await loose(c.db).rpc("business_directory", { p_org: c.org.id, p_limit: 100 });
  const rows = (data ?? []) as Biz[];
  const Decide = ({ kind, id }: { kind: "business" | "offer"; id: number }) => (
    <div className="mt-2 flex flex-wrap items-end gap-2">
      <ActionForm action={moderateItem}><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} /><input type="hidden" name="approve" value="1" /><Submit className={btnPrimary} pending="…">Approve</Submit></ActionForm>
      <ActionForm action={moderateItem} className="flex gap-2"><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} /><input type="hidden" name="approve" value="0" /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required maxLength={300} placeholder="Reason" className={`${inputCls} w-52`} /></label><Submit className={btnGhost} pending="…">Reject</Submit></ActionForm>
    </div>
  );
  const bizWait = rows.filter((b) => b.status === "pending");
  const offerWait = rows.filter((b) => b.status === "approved" && b.items.some((i) => i.status === "pending"));
  return (
    <div className="space-y-4">
      <PageHeader title="Business approvals" sub="Listings and offers wait here before other alumni see them."><Link href="/business" className={btnGhost}>Open Business connect</Link></PageHeader>
      <Section title="Businesses" flush>
        {bizWait.length ? <ul className="divide-y divide-cx-line">{bizWait.map((b) => (
          <li key={b.id} className="px-5 py-4"><p className="text-[15px] font-semibold text-cx-text">{b.name} <span className="font-normal text-cx-text-2">by {b.owner}{b.owner_batch ? ` (${b.owner_batch})` : ""}</span></p>
            <p className="text-[13px] text-cx-muted">{[b.industry, b.city, b.website].filter(Boolean).join(" · ")}</p>{b.description && <p className="mt-1 text-[14px] text-cx-text-2">{b.description}</p>}<Decide kind="business" id={b.id} /></li>))}</ul> : <Empty>No businesses waiting.</Empty>}
      </Section>
      <Section title="Offers and services" flush>
        {offerWait.length ? <ul className="divide-y divide-cx-line">{offerWait.flatMap((b) => b.items.filter((i) => i.status === "pending").map((i) => (
          <li key={i.id} className="px-5 py-4"><p className="text-[14.5px] text-cx-text">{i.kind === "service" ? "Hire an alumnus" : "Offer"}: <span className="font-medium">{i.title}</span> <span className="text-cx-text-2">from {b.name}</span></p>{i.body && <p className="text-[13.5px] text-cx-text-2">{i.body}</p>}<Decide kind="offer" id={i.id} /></li>)))}</ul> : <Empty>No offers waiting. Offers of a business that is itself waiting appear after you approve it.</Empty>}
      </Section>
    </div>
  );
}
