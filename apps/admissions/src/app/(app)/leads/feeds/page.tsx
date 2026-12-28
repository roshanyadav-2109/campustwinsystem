import Link from "next/link";
import { requireCounsellor } from "@/lib/context";
import { loose } from "@/lib/loose";
import { when, phoneText } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, Facts, inputCls, labelCls, btnPrimary, btnGhost, btnDanger, linkCls } from "@/components/ui";
import { Student } from "@/components/people";
import { SourceMark } from "@/components/dash/marks";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { acceptFeed, mergeFeed, rejectFeed } from "./actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneFeeds } from "@/phone/leads/feeds";

export const metadata = { title: "Leads from other sites" };
export const dynamic = "force-dynamic";

type M = { full_name?: string; phone?: string; email?: string; city?: string; programme_code?: string; note?: string };
type I = { id: number; feed_id: number; external_id: string; mapped: M; problems: string[]; status: string; lead_id: number | null; duplicate_of: number | null; reason: string | null; created_at: string; decided_at: string | null };
const DONE: Record<string, [string, "ok" | "info" | "bad"]> = { accepted: ["Added", "ok"], merged: ["Merged", "info"], rejected: ["Rejected", "bad"] };
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
const step = "space-y-3 border-t border-cx-line pt-4";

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
  const from = (i: I) => { const n = fname.get(i.feed_id) ?? "Another site"; return <span className="flex items-center gap-2.5"><SourceMark kind="aggregator" name={n} />{n}</span>; };
  const sheet = (i: I) => (
    <div className="space-y-4">
      <Facts rows={[["From", from(i)], ["Received", when(i.created_at)], ...(i.mapped.city ? [["City", i.mapped.city] as [string, string]] : []), ...(i.mapped.note ? [["Note", i.mapped.note] as [string, string]] : []),
        ...(i.duplicate_of ? [["Looks like", <Link key="d" href={`/leads/${i.duplicate_of}`} className={linkCls}>{no.get(i.duplicate_of) ?? "An enquiry here"}</Link>] as [string, React.ReactNode]] : [])]} />
      {i.problems.length > 0 && <p className="rounded-md bg-[#fff1f3] px-3 py-2 text-[13px] text-cx-bad">{i.problems.join(". ")}.</p>}
      <ActionForm action={acceptFeed} className={step}>
        <input type="hidden" name="intake" value={i.id} />
        <h3 className="text-[14px] font-semibold">Add as a new enquiry</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor={`a-n-${i.id}`} className={labelCls}>Name<Req /></label><input id={`a-n-${i.id}`} name="full_name" required maxLength={120} defaultValue={i.mapped.full_name ?? ""} className={inputCls} /></div>
          <div><label htmlFor={`a-p-${i.id}`} className={labelCls}>Mobile</label><input id={`a-p-${i.id}`} name="phone" maxLength={20} defaultValue={i.mapped.phone ?? ""} className={inputCls} /></div>
          <div><label htmlFor={`a-e-${i.id}`} className={labelCls}>Email</label><input id={`a-e-${i.id}`} name="email" maxLength={160} defaultValue={i.mapped.email ?? ""} className={inputCls} /></div>
          <div><label htmlFor={`a-c-${i.id}`} className={labelCls}>Programme code</label><input id={`a-c-${i.id}`} name="programme_code" maxLength={40} defaultValue={i.mapped.programme_code ?? ""} className={inputCls} /></div>
        </div>
        <Submit className={btnPrimary} pending="Adding">Add</Submit>
      </ActionForm>
      <ActionForm action={mergeFeed} className={step}>
        <input type="hidden" name="intake" value={i.id} />
        {i.duplicate_of && <input type="hidden" name="lead_id" value={i.duplicate_of} />}
        <h3 className="text-[14px] font-semibold">{i.duplicate_of ? `Merge into ${no.get(i.duplicate_of) ?? "the one found"}` : "Merge into an enquiry"}</h3>
        <div><label htmlFor={`m-n-${i.id}`} className={labelCls}>{i.duplicate_of ? "Or another enquiry number" : "Enquiry number"}</label>
          <input id={`m-n-${i.id}`} name="lead_no" maxLength={40} className={inputCls} /></div>
        <Submit className={btnGhost} pending="Merging">Merge</Submit>
      </ActionForm>
      <ActionForm action={rejectFeed} className={step}>
        <input type="hidden" name="intake" value={i.id} />
        <h3 className="text-[14px] font-semibold">Reject</h3>
        <div><label htmlFor={`r-${i.id}`} className={labelCls}>Why<Req /></label><input id={`r-${i.id}`} name="reason" required maxLength={300} className={inputCls} /></div>
        <Submit className={btnDanger} pending="Saving">Reject</Submit>
      </ActionForm>
    </div>
  );
  const problem = (i: I) => i.problems.length > 0 ? <Chip tone="bad">{i.problems.join(", ")}</Chip> : i.duplicate_of ? <Chip tone="warn">Already here</Chip> : <Chip tone="off">Waiting</Chip>;
  const result = (i: I) => DONE[i.status] ?? ([i.status, "info"] as const);
  const phone = await onPhone();
  return (
    <div className="space-y-4">
      <PageHeader title="Leads from other sites" back={{ href: "/leads", label: "All enquiries" }} />
      {phone && (list.length > 0 || handled.length > 0) ? (
        <PhoneFeeds
          open={list.map((i) => ({ id: i.id, name: i.mapped.full_name || "No name", from: fname.get(i.feed_id) ?? "Another site", problem: problem(i), sheet: sheet(i) }))}
          done={handled.map((i) => { const [label, tone] = result(i); return { id: i.id, name: i.mapped.full_name || "No name", small: i.decided_at ? when(i.decided_at) : "", label, tone }; })} />
      ) : <>
        <Section title={list.length ? `To check (${list.length})` : undefined} flush>
          {list.length ? (
            <Table head={[{ label: "Name" }, { label: "From", hide: true }, { label: "Received", hide: true }, { label: "Problem", hide: true }, { label: <span className="sr-only">Check</span>, right: true }]}>
              {list.map((i) => (
                <tr key={i.id}>
                  <td className={`${td} max-w-[200px]`}><Student name={i.mapped.full_name || "No name"} small={phoneText(i.mapped.phone) || i.mapped.email || "No details"} /></td>
                  <td className={tdHide}>{from(i)}</td>
                  <td className={`${tdHide} whitespace-nowrap`}>{when(i.created_at)}</td>
                  <td className={tdHide}>{problem(i)}</td>
                  <td className={`${td} text-right`}>
                    <Panel button="Check" title={i.mapped.full_name || "No name"}>
                      {sheet(i)}
                    </Panel>
                  </td>
                </tr>
              ))}
            </Table>
          ) : <Empty>Nothing to check</Empty>}
        </Section>
        {handled.length > 0 && (
          <Section title="Handled lately" flush>
            <Table head={[{ label: "Name" }, { label: "Result" }, { label: "Enquiry", hide: true }, { label: "Reason", hide: true }, { label: "When", right: true, hide: true }]}>
              {handled.map((i) => {
                const [label, tone] = result(i);
                return (
                  <tr key={i.id}>
                    <td className={td}><Student name={i.mapped.full_name || "No name"} small={phoneText(i.mapped.phone) || i.mapped.email} /></td>
                    <td className={td}><Chip tone={tone}>{label}</Chip></td>
                    <td className={tdHide}>{i.lead_id && no.get(i.lead_id) ? <Link href={`/leads/${i.lead_id}`} className={linkCls}>{no.get(i.lead_id)}</Link> : null}</td>
                    <td className={tdHide}>{i.reason}</td>
                    <td className={`${tdHide} whitespace-nowrap text-right text-cx-text-2`}>{i.decided_at ? when(i.decided_at) : ""}</td>
                  </tr>
                );
              })}
            </Table>
          </Section>
        )}
      </>}
    </div>
  );
}
