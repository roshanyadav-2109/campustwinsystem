import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnQuiet, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { deletePost } from "../actions";
import { postNews, submitAchievement, moderatePost } from "../engage-actions";

export const metadata = { title: "News" };

type Post = { id: number; title: string; body: string; kind: string; audience: string; pinned: boolean; featured: boolean; status: string; member_id: number | null; proof_url: string | null; created_at: string; scheduled_at: string | null; reject_reason: string | null };
const KIND: Record<string, string> = { news: "News", announcement: "Announcement", achievement: "Achievement", obituary_notice: "In memoriam" };
const AUD: Record<string, string> = { all: "Everyone", chapter: "A chapter", batch: "A batch", programme: "A programme" };

const clock = () => Date.now();

export default async function News() {
  const { db, org, isStaff, isOffice, memberId, isOfficeAdmin, hasAny } = await requireSetUp();
  const l = loose(db);
  const [{ data }, { data: chapters }, { data: board }, { data: mine_ }] = await Promise.all([
    l.from("post").select("id, title, body, kind, audience, pinned, featured, status, member_id, proof_url, created_at, scheduled_at, reject_reason").eq("org_id", org.id)
      .order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(80),
    isStaff ? l.from("chapter").select("id, name").eq("org_id", org.id).eq("status", "active").order("name") : Promise.resolve({ data: [] }),
    l.rpc("engagement_leaderboard", { p_org: org.id }),
    memberId ? l.rpc("engagement_my", { p_org: org.id }) : Promise.resolve({ data: null }),
  ]);
  const leaders = (board ?? []) as { name: string; batch_year: number | null; score: number }[];
  const my = mine_ as { score: number; events: number; mentoring: number; donations: number; jobs: number; profile_pct: number } | null;
  const now = clock();
  const posts = (data ?? []) as Post[];
  const live = posts.filter((p) => p.status === "published" && (!p.scheduled_at || new Date(p.scheduled_at).getTime() <= now));
  const spotlight = live.filter((p) => p.kind === "achievement" && p.featured);
  const feed = live.filter((p) => !(p.kind === "achievement" && p.featured));
  const mine = posts.filter((p) => p.member_id === memberId && p.status !== "published");
  const waiting = isOffice ? posts.filter((p) => p.status === "pending") : [];
  const later = isStaff ? posts.filter((p) => p.status === "draft" || (p.status === "published" && p.scheduled_at && new Date(p.scheduled_at).getTime() > now)) : [];
  const canMod = isOfficeAdmin || hasAny(["moderator"]);

  const item = (p: Post, controls = true) => (
    <li key={p.id} className="px-5 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[15.5px] font-semibold text-cx-text">{p.pinned && <span className="mr-1.5 text-[12px] font-medium text-cx-muted">Pinned</span>}{p.title}</p>
        {controls && isStaff && <ActionForm action={deletePost}><input type="hidden" name="id" value={p.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}
      </div>
      <p className="text-[12px] text-cx-faint"><span className="hidden sm:inline">{KIND[p.kind] ?? p.kind} · </span>{fmtWhen(p.created_at)}{p.audience !== "all" ? ` · ${AUD[p.audience]}` : ""}{p.status !== "published" ? ` · ${p.status}` : ""}</p>
      <input id={`nb${p.id}`} type="checkbox" className="peer sr-only" aria-label="Read more" />
      <p className="mt-1.5 line-clamp-1 whitespace-pre-line text-[14px] leading-6 text-cx-text-2 peer-checked:line-clamp-none sm:line-clamp-none">{p.body}</p>
      <label htmlFor={`nb${p.id}`} className="mt-0.5 inline-block cursor-pointer text-[13px] font-medium text-cx-link peer-checked:hidden sm:hidden">Read more</label>
      {p.proof_url && <a href={p.proof_url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-[13px] text-cx-link hover:underline">Proof link</a>}
      {p.reject_reason && <p className="mt-1 text-[13px] text-cx-bad">Not published: {p.reject_reason}</p>}
    </li>
  );

  return (
    <div>
      <PageHeader title="News" sub="From the alumni office and your fellow alumni" />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          {spotlight.length > 0 && <Section title="Alumni spotlight" flush><ul className="divide-y divide-cx-line">{spotlight.map((p) => item(p))}</ul></Section>}
          {waiting.length > 0 && (
            <Section title="Waiting for approval" flush>
              <ul className="divide-y divide-cx-line">{waiting.map((p) => (
                <li key={p.id}>
                  <ul>{item(p, false)}</ul>
                  {canMod && (
                    <div className="flex flex-wrap items-end gap-2 px-5 pb-4">
                      <ActionForm action={moderatePost}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="action" value="approve" /><Submit className={btnPrimary}>Approve</Submit></ActionForm>
                      <ActionForm action={moderatePost} className="flex items-end gap-2"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="action" value="reject" />
                        <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" placeholder="Reason" required maxLength={300} className={inputCls} /></label><Submit className={btnGhost}>Decline</Submit></ActionForm>
                    </div>
                  )}
                </li>))}</ul>
            </Section>
          )}
          <Section flush>{feed.length ? <ul className="divide-y divide-cx-line">{feed.map((p) => item(p))}</ul> : <Empty>No news yet.</Empty>}</Section>
          {mine.length > 0 && <Section title="Your submissions" flush><ul className="divide-y divide-cx-line">{mine.map((p) => item(p, false))}</ul></Section>}
          {later.length > 0 && <Section title="Drafts and scheduled" flush><ul className="divide-y divide-cx-line">{later.map((p) => item(p))}</ul></Section>}
        </div>
        <div className="space-y-4">
          {isStaff && (
            <Section title="Post">
              <ActionForm action={postNews} reset className="space-y-3">
                <div><label htmlFor="title" className={labelCls}>Headline</label><input id="title" name="title" required maxLength={160} className={inputCls} /></div>
                <div><label htmlFor="body" className={labelCls}>Text</label><textarea id="body" name="body" rows={5} required maxLength={8000} className={inputCls} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label htmlFor="kind" className={labelCls}>Type</label><select id="kind" name="kind" className={inputCls}><option value="news">News</option><option value="announcement">Announcement (notifies)</option><option value="achievement">Achievement</option></select></div>
                  <div><label htmlFor="audience" className={labelCls}>For</label><select id="audience" name="audience" className={inputCls}>{Object.entries(AUD).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div><label htmlFor="chapter_id" className={labelCls}>Chapter</label><select id="chapter_id" name="chapter_id" className={inputCls}><option value="">-</option>{((chapters ?? []) as { id: number; name: string }[]).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                  <div><label htmlFor="batch_year" className={labelCls}>Batch</label><input id="batch_year" name="batch_year" inputMode="numeric" pattern="[0-9]{4}" className={inputCls} /></div>
                  <div><label htmlFor="programme" className={labelCls}>Programme</label><input id="programme" name="programme" className={inputCls} /></div>
                </div>
                <div><label htmlFor="scheduled_at" className={labelCls}>Show from (optional)</label><input id="scheduled_at" name="scheduled_at" type="datetime-local" className={inputCls} /></div>
                <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="pinned" /> Pin to the top</label>
                <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="draft" /> Save as a draft</label>
                <p className="text-[12px] text-cx-muted">Fill the one that matches &quot;For&quot;. Email is off: announcements go to Notifications.</p>
                <Submit className={btnPrimary} pending="Posting">Post</Submit>
              </ActionForm>
            </Section>
          )}
          {my && (
            <Section title="Your engagement" desc="Events attended, mentoring, giving, jobs posted and a complete profile all add to your score.">
              <p className="text-[24px] font-semibold tabular-nums text-cx-text">{my.score}</p>
              <p className="hidden text-[12.5px] text-cx-muted sm:block">{my.events} events · {my.mentoring} mentoring · {my.donations} gifts · {my.jobs} jobs · profile {my.profile_pct}% complete</p>
            </Section>
          )}
          {leaders.length > 0 && (
            <Section title="Most engaged alumni" keep desc="Only alumni who chose to appear." flush>
              <ol className="divide-y divide-cx-line">{leaders.map((x, i) => <li key={i} className="flex justify-between px-5 py-2 text-[14px] text-cx-text-2"><span>{i + 1}. {x.name}{x.batch_year ? ` (${x.batch_year})` : ""}</span><span className="tabular-nums">{x.score}</span></li>)}</ol>
            </Section>
          )}
          {memberId && (
            <Section title="Share an achievement" keep desc="A promotion, award or publication. The office approves it first.">
              <ActionForm action={submitAchievement} reset className="space-y-3">
                <div><label htmlFor="a_title" className={labelCls}>What happened</label><input id="a_title" name="title" required maxLength={160} className={inputCls} /></div>
                <div><label htmlFor="a_body" className={labelCls}>Details</label><textarea id="a_body" name="body" rows={3} maxLength={2000} className={inputCls} /></div>
                <div><label htmlFor="a_proof" className={labelCls}>Proof link (https)</label><input id="a_proof" name="proof" type="url" className={inputCls} /></div>
                <Submit className={btnPrimary} pending="Sending">Send for approval</Submit>
              </ActionForm>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
