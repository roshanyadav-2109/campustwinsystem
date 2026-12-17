import Link from "next/link";
import { requireCounsellor } from "@/lib/context";
import { loose } from "@/lib/loose";
import { when, phoneText } from "@/lib/leads";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnDanger, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { acceptFeed, mergeFeed, rejectFeed } from "./actions";

export const metadata = { title: "Leads from other sites" };
export const dynamic = "force-dynamic";

type M = { full_name?: string; phone?: string; email?: string; city?: string; programme_code?: string; note?: string };
type I = { id: number; feed_id: number; external_id: string; mapped: M; problems: string[]; status: string; lead_id: number | null; duplicate_of: number | null; reason: string | null; created_at: string; decided_at: string | null };
const DONE: Record<string, string> = { accepted: "Added", merged: "Merged", rejected: "Rejected" };

// Entries from lead feeds that need a person: something was wrong, or the feed is set to wait for review.
export default async function FeedReview() {
  const ctx = await requireCounsellor();
  const db = loose(ctx.db);
  const cols = "id, feed_id, external_id, mapped, problems, status, lead_id, duplicate_of, reason, created_at, decided_at";
  const [{ data: open }, { data: done }, { data: feeds }] = await Promise.all([
    db.from("feed_intake").select(cols).eq("org_id", ctx.org.id).eq("status", "new").order("created_at", { ascending: false }).limit(100),
    db.from("feed_intake").select(cols).eq("org_id", ctx.org.id).neq("status", "new").order("decided_at", { ascending: false }).limit(30),
    ctx.isHead ? db.from("feed").select("id, name").eq("org_id", ctx.org.id) : Promise.resolve({ data: [] }),
  ]);
  const list = (open ?? []) as I[], handled = (done ?? []) as I[];
  const fname = new Map(((feeds ?? []) as { id: number; name: string }[]).map((f) => [f.id, f.name]));
  const ids = [...new Set([...list, ...handled].flatMap((i) => [i.duplicate_of, i.lead_id]).filter((x): x is number => !!x))];
  const { data: leads } = ids.length ? await db.from("lead").select("id, lead_no").in("id", ids) : { data: [] };
  const no = new Map(((leads ?? []) as { id: number; lead_no: string }[]).map((l) => [l.id, l.lead_no]));
  return (
    <div className="max-w-[1000px] space-y-4">
      <PageHeader title="Leads from other sites" sub="Check each entry, fix what is wrong, then add it, merge it into an enquiry you already have, or reject it." />
      {list.length ? list.map((i) => (
        <Section key={i.id} title={i.mapped.full_name || "No name"} desc={`${fname.get(i.feed_id) ?? "Another site"} · ${when(i.created_at)}`}>
          <p className="text-[13.5px] text-cx-text-2">{[phoneText(i.mapped.phone), i.mapped.email, i.mapped.city, i.mapped.programme_code].filter(Boolean).join(" · ") || "No details"}</p>
          {i.mapped.note && <p className="mt-1 text-[13px] text-cx-muted">{i.mapped.note}</p>}
          {i.problems.length > 0 && <p className="mt-2 text-[13px] text-cx-bad">{i.problems.join(". ")}.</p>}
          {i.duplicate_of && <p className="mt-2 text-[13px] text-cx-text-2">Looks like the enquiry <Link href={`/leads/${i.duplicate_of}`} className={linkCls}>{no.get(i.duplicate_of) ?? "already here"}</Link>.</p>}
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <ActionForm action={acceptFeed} className="space-y-2">
              <input type="hidden" name="intake" value={i.id} />
              <p className="text-[13px] font-medium text-cx-text">Add as a new enquiry</p>
              <div><label htmlFor={`a-n-${i.id}`} className={labelCls}>Name<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id={`a-n-${i.id}`} name="full_name" required maxLength={120} defaultValue={i.mapped.full_name ?? ""} className={inputCls} /></div>
              <div><label htmlFor={`a-p-${i.id}`} className={labelCls}>Mobile</label><input id={`a-p-${i.id}`} name="phone" maxLength={20} defaultValue={i.mapped.phone ?? ""} className={inputCls} /></div>
              <div><label htmlFor={`a-e-${i.id}`} className={labelCls}>Email</label><input id={`a-e-${i.id}`} name="email" maxLength={160} defaultValue={i.mapped.email ?? ""} className={inputCls} /></div>
              <div><label htmlFor={`a-c-${i.id}`} className={labelCls}>Programme code</label><input id={`a-c-${i.id}`} name="programme_code" maxLength={40} defaultValue={i.mapped.programme_code ?? ""} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Adding">Add</Submit>
            </ActionForm>
            <ActionForm action={mergeFeed} className="space-y-2">
              <input type="hidden" name="intake" value={i.id} />
              {i.duplicate_of && <input type="hidden" name="lead_id" value={i.duplicate_of} />}
              <p className="text-[13px] font-medium text-cx-text">Merge into an enquiry</p>
              <div><label htmlFor={`m-n-${i.id}`} className={labelCls}>{i.duplicate_of ? `Or another enquiry number (now ${no.get(i.duplicate_of) ?? "the duplicate"})` : "Enquiry number"}</label>
                <input id={`m-n-${i.id}`} name="lead_no" maxLength={40} placeholder="As shown on the enquiry" className={inputCls} /></div>
              <Submit className={btnGhost} pending="Merging">Merge</Submit>
            </ActionForm>
            <ActionForm action={rejectFeed} className="space-y-2">
              <input type="hidden" name="intake" value={i.id} />
              <p className="text-[13px] font-medium text-cx-text">Reject</p>
              <div><label htmlFor={`r-${i.id}`} className={labelCls}>Why<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id={`r-${i.id}`} name="reason" required maxLength={300} className={inputCls} /></div>
              <Submit className={btnDanger} pending="Saving">Reject</Submit>
            </ActionForm>
          </div>
        </Section>
      )) : <Section><Empty>Nothing to review.</Empty></Section>}
      {handled.length > 0 && (
        <Section title="Handled lately" flush>
          <ul className="divide-y divide-cx-line">
            {handled.map((i) => (
              <li key={i.id} className="px-5 py-2.5 text-[13.5px]">
                <span className="text-cx-text">{i.mapped.full_name || "No name"}</span>
                <span className="text-cx-muted"> · {DONE[i.status] ?? i.status}{i.lead_id && no.get(i.lead_id) ? ` (${no.get(i.lead_id)})` : ""}{i.reason ? `: ${i.reason}` : ""}{i.decided_at ? ` · ${when(i.decided_at)}` : ""}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
