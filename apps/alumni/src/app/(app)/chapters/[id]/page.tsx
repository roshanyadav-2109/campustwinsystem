import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Status, Table, td, btnPrimary, btnGhost, btnQuiet, inputCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { joinChapter, leaveChapter, postToWall, wallAction, memberAction } from "../actions";

export const metadata = { title: "Group" };

type Post = { id: number; member_id: number | null; author: string; batch_year: number | null; kind: string; body: string; pinned: boolean; status: string; hidden_reason: string | null; created_at: string; replies: number; mine: boolean };
type Person = { member_id: number; full_name: string; batch_year: number | null; programme: string | null; role: string };

export default async function ChapterPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ post?: string }> }) {
  const { db, org, memberId } = await requireSetUp();
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw); const L = loose(db);
  const openPost = (await searchParams).post;
  const parent = openPost && /^\d+$/.test(openPost) ? Number(openPost) : null;
  const { data: c } = await L.from("chapter").select("id, name, kind, description, join_policy, status").eq("org_id", org.id).eq("id", id).maybeSingle();
  if (!c) notFound();
  const [adm, feed, roster, asks, mine] = await Promise.all([
    L.rpc("_chapter_admin", { p_org: org.id, p_chapter: id }),
    L.rpc("group_feed", { p_chapter: id, p_parent: null, p_limit: parent ? 100 : 40 }),
    L.rpc("chapter_roster", { p_chapter: id, p_status: "active", p_limit: 60 }),
    L.rpc("chapter_roster", { p_chapter: id, p_status: "pending", p_limit: 50 }),
    memberId ? L.from("chapter_member").select("role").eq("chapter_id", id).eq("member_id", memberId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const isAdmin = adm.data === true; const member = !!mine.data;
  const posts = ((feed.data ?? []) as Post[]).filter((p) => !parent || p.id === parent); const people = (roster.data ?? []) as (Person & { total: number })[]; const waiting = (asks.data ?? []) as Person[];
  const canSee = member || isAdmin;
  const PostRow = ({ p, thread }: { p: Post; thread?: boolean }) => (
    <li className={`px-5 py-3.5 ${p.status !== "visible" ? "bg-cx-raised" : ""}`}>
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-cx-muted">
        <span className="font-medium text-cx-text">{p.author}</span>{p.batch_year ? <span>({p.batch_year})</span> : null}<span>{fmtWhen(p.created_at)}</span>
        {p.kind === "announcement" && <Status tone="ok">Announcement</Status>}{p.pinned && <Status tone="off">Pinned</Status>}
        {p.status === "held" && <Status tone="warn">Held for review</Status>}{p.status === "hidden" && <Status tone="bad">Hidden{p.hidden_reason ? `: ${p.hidden_reason}` : ""}</Status>}
      </div>
      <p className="mt-1 whitespace-pre-line text-[14.5px] leading-6 text-cx-text-2">{p.body}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[13px]">
        {!thread && <Link href={`/chapters/${id}?post=${p.id}`} className="text-cx-link hover:underline">{p.replies ? `${p.replies} comment${p.replies > 1 ? "s" : ""}` : "Comment"}</Link>}
        {p.mine && <ActionForm action={wallAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="action" value="delete" /><Submit className={btnQuiet} pending="…">Remove</Submit></ActionForm>}
        {!p.mine && p.status === "visible" && (
          <ActionForm action={wallAction} className="flex items-center gap-1.5"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="action" value="report" /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Report: what is wrong? <input name="reason" required maxLength={300} placeholder="Report: what is wrong?" className={`${inputCls} w-44`} /></label><Submit className={btnQuiet} pending="…">Report</Submit></ActionForm>
        )}
        {isAdmin && !thread && p.kind !== "announcement" && <ActionForm action={wallAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="action" value={p.pinned ? "unpin" : "pin"} /><Submit className={btnQuiet} pending="…">{p.pinned ? "Unpin" : "Pin"}</Submit></ActionForm>}
        {isAdmin && p.status === "visible" && <ActionForm action={wallAction} className="flex items-center gap-1.5"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="action" value="hide" /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason to hide <input name="reason" required maxLength={300} placeholder="Reason to hide" className={`${inputCls} w-40`} /></label><Submit className={btnQuiet} pending="…">Hide</Submit></ActionForm>}
        {isAdmin && p.status !== "visible" && p.status !== "removed" && <ActionForm action={wallAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="action" value="restore" /><Submit className={btnQuiet} pending="…">Restore</Submit></ActionForm>}
      </div>
    </li>
  );
  return (
    <div className="space-y-4">
      <PageHeader title={c.name} sub={c.description ?? undefined}>
        <Link href="/chapters" className={btnGhost}>All groups</Link>
        {member && <ActionForm action={leaveChapter}><input type="hidden" name="id" value={id} /><Submit className={btnGhost} pending="Leaving">Leave</Submit></ActionForm>}
        {!member && memberId && c.status === "active" && <ActionForm action={joinChapter}><input type="hidden" name="id" value={id} /><Submit className={btnPrimary} pending="Joining">{c.join_policy === "approval" ? "Ask to join" : "Join"}</Submit></ActionForm>}
      </PageHeader>
      {!canSee ? <Section><p className="text-[14px] text-cx-text-2">Join this group to read and write on its wall.</p></Section> : (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-4">
            <Section title={parent ? "Post and comments" : "Wall"} right={parent ? <Link href={`/chapters/${id}`} className={btnGhost}>Back to the wall</Link> : undefined} flush>
              {parent && posts.length === 0 ? <Empty>This post is not available.</Empty> : null}
              <ul className="divide-y divide-cx-line">{posts.map((p) => <PostRow key={p.id} p={p} />)}</ul>
              {!parent && posts.length === 0 && <Empty>Nothing here yet. Say hello.</Empty>}
              {parent && <ParentThread id={id} parent={parent} L={L} />}
              <div className="border-t border-cx-line px-5 py-4">
                <ActionForm action={postToWall} reset>
                  <input type="hidden" name="chapter_id" value={id} />{parent && <input type="hidden" name="parent_id" value={parent} />}
                  <label className="block text-[12.5px] text-cx-muted">{parent ? "Comment" : "Post"} <textarea name="body" required rows={3} maxLength={2000} placeholder={parent ? "Write a comment" : "Share something with the group"} className={inputCls} /></label>
                  <div className="mt-2 flex items-center gap-3">
                    <Submit className={btnPrimary} pending="Posting">{parent ? "Comment" : "Post"}</Submit>
                    {isAdmin && !parent && <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" name="kind" value="announcement" /> Post as an announcement (pinned)</label>}
                  </div>
                </ActionForm>
              </div>
            </Section>
          </div>
          <div className="space-y-4">
            {isAdmin && waiting.length > 0 && (
              <Section title="Waiting to join" flush>
                <ul className="divide-y divide-cx-line">{waiting.map((w) => (
                  <li key={w.member_id} className="flex items-center justify-between gap-2 px-5 py-3 text-[14px]"><span>{w.full_name} <span className="text-cx-muted">{w.batch_year ?? ""}</span></span>
                    <span className="flex gap-2">
                      <ActionForm action={memberAction}><input type="hidden" name="chapter_id" value={id} /><input type="hidden" name="member_id" value={w.member_id} /><input type="hidden" name="action" value="approve" /><Submit className={btnPrimary} pending="…">Approve</Submit></ActionForm>
                      <ActionForm action={memberAction}><input type="hidden" name="chapter_id" value={id} /><input type="hidden" name="member_id" value={w.member_id} /><input type="hidden" name="action" value="reject" /><Submit className={btnGhost} pending="…">Decline</Submit></ActionForm>
                    </span></li>))}</ul>
              </Section>
            )}
            <Section title="Members" keep desc={people[0] ? `${people[0].total} in the group${isAdmin ? "" : "; names shown are of alumni who allow it"}` : undefined} flush>
              {people.length ? (
                <Table head={isAdmin ? [{ label: "Name" }, { label: "" }] : [{ label: "Name" }]}>
                  {people.map((p) => (
                    <tr key={p.member_id}>
                      <td className={td}>{p.full_name} <span className="text-cx-muted">{p.batch_year ?? ""}</span>{p.role === "admin" && <span className="ml-2 text-[12px] text-cx-muted">admin</span>}</td>
                      {isAdmin && <td className={`${td} text-right`}><span className="inline-flex gap-3">
                        <ActionForm action={memberAction}><input type="hidden" name="chapter_id" value={id} /><input type="hidden" name="member_id" value={p.member_id} /><input type="hidden" name="action" value={p.role === "admin" ? "make_member" : "make_admin"} /><Submit className={btnQuiet} pending="…">{p.role === "admin" ? "Remove admin" : "Make admin"}</Submit></ActionForm>
                        <ActionForm action={memberAction}><input type="hidden" name="chapter_id" value={id} /><input type="hidden" name="member_id" value={p.member_id} /><input type="hidden" name="action" value="remove" /><Submit className={btnQuiet} pending="…">Remove</Submit></ActionForm>
                      </span></td>}
                    </tr>
                  ))}
                </Table>
              ) : <Empty>No members to show.</Empty>}
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}

// the comments under one post
async function ParentThread({ id, parent, L }: { id: number; parent: number; L: ReturnType<typeof loose> }) {
  const { data } = await L.rpc("group_feed", { p_chapter: id, p_parent: parent, p_limit: 100 });
  const rows = (data ?? []) as Post[];
  if (!rows.length) return <p className="border-t border-cx-line px-5 py-3 text-[13.5px] text-cx-muted">No comments yet.</p>;
  return (
    <ul className="divide-y divide-cx-line border-t border-cx-line bg-cx-raised/50">
      {rows.map((r) => (
        <li key={r.id} className="px-5 py-3 pl-9">
          <div className="text-[13px] text-cx-muted"><span className="font-medium text-cx-text">{r.author}</span> {r.batch_year ? `(${r.batch_year}) ` : ""}{fmtWhen(r.created_at)}{r.status !== "visible" ? " · hidden" : ""}</div>
          <p className="mt-0.5 whitespace-pre-line text-[14px] text-cx-text-2">{r.body}</p>
          {r.mine && <ActionForm action={wallAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="delete" /><Submit className={btnQuiet} pending="…">Remove</Submit></ActionForm>}
        </li>
      ))}
    </ul>
  );
}
