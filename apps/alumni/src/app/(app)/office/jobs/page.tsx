import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, btnPrimary, btnGhost, inputCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { moderateJob } from "../../jobs/actions";

export const metadata = { title: "Job posts" };
type J = { id: number; title: string; company: string; location: string | null; description: string | null; apply_url: string | null; poster: string | null; poster_batch: number | null; moderation: string; created_at: string };

// Jobs waiting for approval (office admins and moderators). Settings: Manage events, Community settings (publish without review).
export default async function OfficeJobs() {
  const c = await requireSetUp();
  if (!c.isOffice || !c.hasAny(["owner", "office_admin", "moderator"])) redirect("/home");
  const { data } = await loose(c.db).rpc("job_board", { p_org: c.org.id, p_limit: 100 });
  const all = (data ?? []) as J[];
  const wait = all.filter((j) => j.moderation === "pending");
  return (
    <div className="space-y-4">
      <PageHeader title="Job posts" sub="Check new posts before they show on the board."><Link href="/jobs" className={btnGhost}>Open the board</Link></PageHeader>
      <Section title="Waiting for approval" flush>
        {wait.length ? <ul className="divide-y divide-cx-line">{wait.map((j) => (
          <li key={j.id} className="px-5 py-4">
            <p className="text-[15px] font-semibold text-cx-text">{j.title} <span className="font-normal text-cx-text-2">at {j.company}{j.location ? `, ${j.location}` : ""}</span></p>
            <p className="text-[12.5px] text-cx-muted">By {j.poster ?? "the office"}{j.poster_batch ? ` (${j.poster_batch})` : ""} · {fmtWhen(j.created_at)}</p>
            {j.description && <p className="mt-1.5 whitespace-pre-line text-[14px] text-cx-text-2">{j.description}</p>}
            {j.apply_url && <p className="mt-1 break-all text-[13px] text-cx-muted">Apply: {j.apply_url}</p>}
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <ActionForm action={moderateJob}><input type="hidden" name="id" value={j.id} /><input type="hidden" name="approve" value="1" /><Submit className={btnPrimary} pending="…">Approve</Submit></ActionForm>
              <ActionForm action={moderateJob} className="flex gap-2"><input type="hidden" name="id" value={j.id} /><input type="hidden" name="approve" value="0" /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required placeholder="Reason" maxLength={300} className={`${inputCls} w-56`} /></label><Submit className={btnGhost} pending="…">Reject</Submit></ActionForm>
            </div>
          </li>))}</ul> : <Empty>Nothing waiting.</Empty>}
      </Section>
      <Section title="Live and past posts"><p className="text-[13.5px] text-cx-text-2">{all.length - wait.length} posts on the board or closed. Use the job board to see them; reject a live post by opening the poster&apos;s edit (an edit sends it back here).</p></Section>
    </div>
  );
}
