import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, btnPrimary, btnGhost, btnQuiet, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ArticleFields, AUDIENCE_LABEL } from "@/components/article-fields";
import { saveArticle, setEditor } from "./actions";

export const metadata = { title: "Articles" };

type Row = { id: number; title: string; slug: string; audience: string; published: boolean; version: number; updated_at: string };
type Stat = { article_id: number; views: number; yes: number; no: number; deflected: number };

export default async function Articles() {
  const ctx = await requireSetUp();
  const { db, org } = ctx;
  const l = loose(db);
  const [{ data: rows }, { data: stats }, { data: cats }, { data: can }] = await Promise.all([
    l.from("article").select("id, title, slug, audience, published, version, updated_at").eq("org_id", org.id).order("updated_at", { ascending: false }).limit(300),
    l.from("article_stat").select("article_id, views, yes, no, deflected").eq("org_id", org.id),
    db.from("category").select("id, name").eq("org_id", org.id).eq("active", true).order("name"),
    l.rpc("kb_can_edit", { p_org: org.id }),
  ]);
  const canEdit = can === true;
  const st = new Map(((stats ?? []) as Stat[]).map((s) => [s.article_id, s]));
  const admin = ctx.isOwner || ctx.isDeskAdmin || ctx.isAdmin;
  let editors: { user_id: string; email: string; on: boolean }[] = [];
  if (admin) {
    const [{ data: agents }, { data: eds }] = await Promise.all([
      l.rpc("agents", { p_org: org.id }),
      l.from("kb_editor").select("user_id").eq("org_id", org.id),
    ]);
    const on = new Set(((eds ?? []) as { user_id: string }[]).map((e) => e.user_id));
    editors = ((agents ?? []) as { user_id: string; email: string; role: string }[]).filter((a) => a.role !== "admin").map((a) => ({ user_id: a.user_id, email: a.email, on: on.has(a.user_id) }));
  }
  const code = ctx.publicCode;
  return (
    <div>
      <PageHeader title="Articles" sub="Answers people find before they ask, and answers your team reuses in replies">
        {code && <a href={`/help/${code}/kb`} target="_blank" rel="noreferrer" className={linkCls}>Open the public help articles</a>}
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <Section flush>
          {(rows as Row[] | null)?.length ? (
            <Table head={[{ label: "Article" }, { label: "Who reads it" }, { label: "Helpful" }, { label: "Views" }, { label: "Updated" }]}>
              {(rows as Row[]).map((a) => {
                const s = st.get(a.id);
                return (
                  <tr key={a.id}>
                    <td className={td}><Link href={`/articles/${a.id}`} className={linkCls}>{a.title}</Link><div className="text-[12px] text-cx-muted">{a.published ? "Published" : "Not published"} · version {a.version}</div></td>
                    <td className={td}><span className="text-[12.5px]">{AUDIENCE_LABEL[a.audience]?.split(" (")[0] ?? a.audience}</span></td>
                    <td className={td}><span className="text-[12.5px]">{s ? `${s.yes} yes, ${s.no} no` : "None yet"}</span>{s && s.deflected > 0 && <div className="text-[12px] text-cx-muted">{s.deflected} solved without asking</div>}</td>
                    <td className={td}>{s ? s.views : 0}</td>
                    <td className={td}>{fmtDate(a.updated_at)}</td>
                  </tr>
                );
              })}
            </Table>
          ) : <Empty>No articles yet. Answer the questions you get most often.</Empty>}
        </Section>
        <div className="space-y-4">
          {canEdit ? (
            <Section title="New article">
              <ActionForm action={saveArticle} className="space-y-3">
                <ArticleFields cats={cats ?? []} />
                <Submit className={btnPrimary} pending="Saving">Add article</Submit>
              </ActionForm>
            </Section>
          ) : <p className="rounded-[10px] border border-cx-line bg-cx-card p-4 text-[13px] text-cx-muted">You can read and use articles. Ask a desk admin if you should be able to edit them.</p>}
          {admin && (
            <Section title="Who can edit articles" desc="Owners and desk admins always can. Switch it on for agents and team leads who write answers.">
              {editors.length === 0 ? <p className="text-[13px] text-cx-muted">No agents yet.</p> : (
                <ul className="divide-y divide-cx-line">
                  {editors.map((e) => (
                    <li key={e.user_id} className="flex items-center justify-between gap-3 py-2 text-[13.5px]">
                      <span className="min-w-0 truncate">{e.email}</span>
                      <ActionForm action={setEditor}>
                        <input type="hidden" name="user" value={e.user_id} /><input type="hidden" name="on" value={e.on ? "0" : "1"} />
                        {e.on ? <span className="flex items-center gap-3"><Status tone="ok">Can edit</Status><Submit className={btnQuiet} pending="Saving">Remove</Submit></span> : <Submit className={btnGhost} pending="Saving">Allow editing</Submit>}
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
