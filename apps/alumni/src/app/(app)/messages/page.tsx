import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { startChat, openChapterChat, setMessagesOn, blockMember } from "../engage-actions";

export const metadata = { title: "Messages" };

type Thread = { id: number; kind: string; title: string | null; last_body: string | null; last_at: string | null; unread: number };

export default async function Messages({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { db, org, memberId } = await requireSetUp();
  const { q } = await searchParams;
  const l = loose(db);
  if (!memberId) return <div><PageHeader title="Messages" /><Section><Empty>Messages are between verified alumni. The alumni office does not read private conversations.</Empty></Section></div>;
  const term = (q ?? "").trim().slice(0, 60);
  const [{ data: threads }, { data: on }, { data: blocked }, { data: chapters }, found] = await Promise.all([
    l.rpc("chat_threads", { p_org: org.id }), l.rpc("chat_pref_get", { p_org: org.id }), l.rpc("chat_blocked", { p_org: org.id }),
    l.from("chapter_member").select("chapter_id, chapter:chapter_id(id, name)").eq("org_id", org.id).eq("member_id", memberId),
    term.length >= 2 ? l.rpc("directory_v2", { p_org: org.id, p_q: term, p_batch: null, p_programme: null, p_campus: null, p_city: null, p_country: null, p_company: null, p_industry: null, p_skill: null, p_limit: 8, p_offset: 0 }) : Promise.resolve({ data: [] }),
  ]);
  const list = (threads ?? []) as Thread[];
  const chs = ((chapters ?? []) as { chapter: { id: number; name: string } | null }[]).map((c) => c.chapter).filter((c): c is { id: number; name: string } => !!c);
  const people = ((found.data ?? []) as { id: number; full_name: string; batch_year: number | null; programme: string | null; is_me: boolean }[]).filter((p) => !p.is_me);

  return (
    <div>
      <PageHeader title="Messages" sub="Between verified alumni only. The alumni office cannot read your conversations unless someone reports a message." />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Section title="Conversations" flush>
          {list.length ? (
            <ul className="divide-y divide-cx-line">
              {list.map((t) => (
                <li key={t.id} className="px-5 py-3">
                  <Link href={`/messages/${t.id}`} className="flex items-baseline justify-between gap-3">
                    <span className={`truncate text-[14.5px] ${t.unread ? "font-semibold text-cx-text" : "text-cx-text-2"}`}>{t.title ?? "Conversation"}{t.kind === "chapter" ? " (chapter)" : ""}</span>
                    <span className="shrink-0 text-[12px] text-cx-faint">{t.last_at ? fmtWhen(t.last_at) : ""}{t.unread ? ` · ${t.unread} new` : ""}</span>
                  </Link>
                  {t.last_body && <p className="truncate text-[13px] text-cx-muted">{t.last_body}</p>}
                </li>
              ))}
            </ul>
          ) : <Empty>No conversations yet. Find someone on the right.</Empty>}
        </Section>
        <div className="space-y-4">
          <Section title="Find an alumnus">
            <form className="flex gap-2"><input name="q" defaultValue={term} placeholder="Name" minLength={2} className={inputCls} /><button className={btnGhost}>Search</button></form>
            {people.length > 0 && (
              <ul className="mt-3 divide-y divide-cx-line">
                {people.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-[13.5px]">
                    <span>{p.full_name}<span className="text-cx-faint">{p.batch_year ? ` · ${p.batch_year}` : ""}</span></span>
                    <ActionForm action={startChat}><input type="hidden" name="member" value={p.id} /><Submit className={linkCls} pending="Opening">Message</Submit></ActionForm>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          {chs.length > 0 && (
            <Section title="Chapter chats">
              <ul className="space-y-2">{chs.map((c) => <li key={c.id} className="flex items-center justify-between text-[13.5px]"><span>{c.name}</span><ActionForm action={openChapterChat}><input type="hidden" name="chapter" value={c.id} /><Submit className={linkCls} pending="Opening">Open chat</Submit></ActionForm></li>)}</ul>
            </Section>
          )}
          <Section title="Your choices">
            <ActionForm action={setMessagesOn} className="space-y-2">
              <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="on" defaultChecked={on !== false} /> Let other alumni start a conversation with me</label>
              <Submit className={btnPrimary}>Save</Submit>
            </ActionForm>
            {((blocked ?? []) as { id: number; name: string }[]).length > 0 && (
              <div className="mt-4 border-t border-cx-line pt-3">
                <p className={labelCls}>Blocked</p>
                {((blocked ?? []) as { id: number; name: string }[]).map((b) => (
                  <ActionForm key={b.id} action={blockMember} className="flex items-center justify-between text-[13.5px]"><span>{b.name}</span><input type="hidden" name="member" value={b.id} /><input type="hidden" name="do" value="unblock" /><Submit className={linkCls}>Unblock</Submit></ActionForm>
                ))}
              </div>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
