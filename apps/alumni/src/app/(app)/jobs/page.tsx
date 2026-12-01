import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Status, btnPrimary, btnGhost, btnQuiet, inputBase, inputCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { askReferral, closeJob, toggleSave } from "./actions";

export const metadata = { title: "Jobs" };
const TYPE_LABEL: Record<string, string> = { job: "Job", internship: "Internship", referral_offer: "Referral offer" };
const REMOTE: Record<string, string> = { onsite: "On site", hybrid: "Hybrid", remote: "Remote" };

type Job = { id: number; title: string; company: string; location: string | null; job_type: string; industry: string | null; experience: string | null; remote: string; apply_url: string | null; description: string | null;
  closes_on: string | null; status: string; moderation: string; reject_reason: string | null; poster_id: number | null; poster: string | null; poster_batch: number | null; mine: boolean; saved: boolean; my_referral: string | null; created_at: string; total: number };

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; remote?: string; view?: string; page?: string }> }) {
  const { db, org, memberId, isOffice } = await requireSetUp();
  const sp = await searchParams;
  const view = sp.view === "mine" || sp.view === "saved" ? sp.view : "all";
  const page = Math.max(1, Number(sp.page) || 1);
  const { data } = await loose(db).rpc("job_board", { p_org: org.id, p_q: sp.q || null, p_type: sp.type || null, p_remote: sp.remote || null, p_industry: null, p_mine: view === "mine", p_saved: view === "saved", p_limit: 30, p_offset: (page - 1) * 30 });
  const rows = (data ?? []) as Job[];
  const total = rows[0]?.total ?? 0;
  const tab = (v: string, l: string) => <Link key={v} href={v === "all" ? "/jobs" : `/jobs?view=${v}`} className={`${view === v ? btnPrimary : btnGhost}`}>{l}</Link>;
  return (
    <div className="space-y-4">
      <PageHeader title="Jobs" sub="Openings and referrals shared by alumni and the alumni office.">
        {memberId && tab("all", "All jobs")}{memberId && tab("saved", "Saved")}{memberId && tab("mine", "My posts")}
        <Link href="/jobs/referrals" className={btnGhost}>Referrals</Link>
        {(memberId || isOffice) && <Link href="/jobs/new" className={btnPrimary}>Post a job</Link>}
      </PageHeader>
      <form className="flex flex-wrap gap-2" action="/jobs">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search title, company, place" className={`${inputBase} w-64`} />
        <select name="type" defaultValue={sp.type ?? ""} className={inputBase}><option value="">All types</option>{Object.entries(TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select name="remote" defaultValue={sp.remote ?? ""} className={inputBase}><option value="">Any place</option>{Object.entries(REMOTE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {view !== "all" && <input type="hidden" name="view" value={view} />}
        <button className={btnGhost} type="submit">Search</button>
      </form>
      <Section flush>
        {rows.length ? (
          <ul className="divide-y divide-cx-line">
            {rows.map((j) => (
              <li key={j.id} className="px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-[15.5px] font-semibold text-cx-text">{j.title}</h3>
                    <p className="text-[13.5px] text-cx-text-2">{j.company}{j.location ? ` · ${j.location}` : ""} · {REMOTE[j.remote] ?? j.remote} · {TYPE_LABEL[j.job_type] ?? j.job_type}{j.industry ? ` · ${j.industry}` : ""}{j.experience ? ` · ${j.experience}` : ""}</p>
                    <p className="mt-0.5 text-[12.5px] text-cx-muted">{j.poster ? `Shared by ${j.poster}${j.poster_batch ? ` (${j.poster_batch})` : ""}` : "Shared by the alumni office"}{j.closes_on ? ` · apply by ${fmtDate(j.closes_on)}` : ""}</p>
                  </div>
                  <div className="flex items-center gap-3 text-[13px]">
                    {j.moderation === "pending" && <Status tone="warn">Waiting for approval</Status>}
                    {j.moderation === "rejected" && <Status tone="bad">Not approved{j.reject_reason ? `: ${j.reject_reason}` : ""}</Status>}
                    {j.status === "closed" && <Status tone="off">Closed</Status>}
                    {memberId && <ActionForm action={toggleSave}><input type="hidden" name="id" value={j.id} /><input type="hidden" name="saved" value={j.saved ? "1" : "0"} /><Submit className={btnQuiet} pending="…">{j.saved ? "Unsave" : "Save"}</Submit></ActionForm>}
                    {j.mine && <ActionForm action={closeJob}><input type="hidden" name="id" value={j.id} />{j.status === "closed" && <input type="hidden" name="open" value="1" />}<Submit className={btnQuiet} pending="…">{j.status === "closed" ? "Reopen" : "Close"}</Submit></ActionForm>}
                  </div>
                </div>
                {j.description && <p className="mt-2 whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{j.description}</p>}
                <div className="mt-3 flex flex-wrap items-start gap-3">
                  {j.apply_url && <a href={j.apply_url} target={j.apply_url.startsWith("https") ? "_blank" : undefined} rel="noreferrer" className={btnGhost}>Apply</a>}
                  {memberId && j.poster_id && !j.mine && j.moderation === "approved" && j.status === "open" && (
                    j.my_referral ? <span className="pt-1.5 text-[13px] text-cx-text-2">Referral request: {j.my_referral}</span> : (
                      <details className="w-full max-w-md">
                        <summary className={`${btnGhost} cursor-pointer list-none`}>Ask for a referral</summary>
                        <ActionForm action={askReferral} className="mt-2 space-y-2">
                          <input type="hidden" name="job_id" value={j.id} />
                          <textarea name="message" required rows={3} maxLength={1000} placeholder="A short note about you and why you are a fit" className={inputCls} />
                          <p className="text-[12.5px] text-cx-muted">The poster decides. Nothing is promised about hiring.</p>
                          <Submit className={btnPrimary} pending="Sending">Send request</Submit>
                        </ActionForm>
                      </details>
                    )
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty>{view === "saved" ? "No saved jobs." : view === "mine" ? "You have not posted anything." : sp.q ? "No jobs match your search." : "No jobs yet."}</Empty>}
      </Section>
      {total > 30 && (
        <div className="flex gap-2">
          {page > 1 && <Link className={btnGhost} href={`/jobs?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(view !== "all" ? { view } : {}), page: String(page - 1) })}`}>Newer</Link>}
          {page * 30 < total && <Link className={btnGhost} href={`/jobs?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(view !== "all" ? { view } : {}), page: String(page + 1) })}`}>Older</Link>}
        </div>
      )}
    </div>
  );
}
