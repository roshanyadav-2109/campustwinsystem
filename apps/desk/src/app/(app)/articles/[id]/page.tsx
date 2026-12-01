import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Table, td, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ArticleFields } from "@/components/article-fields";
import { ArticleBody } from "@/components/article-body";
import { saveArticle, restoreVersion, saveRelated } from "../actions";

export const metadata = { title: "Article" };

export default async function Article({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSetUp();
  const { db, org } = ctx;
  const { id: raw } = await params;
  if (!/^\d{1,15}$/.test(raw)) notFound();
  const id = Number(raw);
  const l = loose(db);
  const [{ data: a }, { data: cats }, { data: can }, { data: vers }, { data: rel }, { data: others }, { data: stat }] = await Promise.all([
    l.from("article").select("id, title, body, slug, audience, published, category_id, version, updated_at").eq("org_id", org.id).eq("id", id).maybeSingle(),
    db.from("category").select("id, name").eq("org_id", org.id).eq("active", true).order("name"),
    l.rpc("kb_can_edit", { p_org: org.id }),
    l.from("article_version").select("version, title, edited_by, created_at").eq("org_id", org.id).eq("article_id", id).order("version", { ascending: false }).limit(50),
    l.from("article_related").select("related_id").eq("org_id", org.id).eq("article_id", id),
    l.from("article").select("id, title").eq("org_id", org.id).neq("id", id).order("title").limit(300),
    l.from("article_stat").select("views, yes, no, deflected").eq("article_id", id).maybeSingle(),
  ]);
  if (!a) notFound();
  const canEdit = can === true;
  const relSet = new Set(((rel ?? []) as { related_id: number }[]).map((r) => r.related_id));
  const code = ctx.publicCode;
  return (
    <div>
      <PageHeader title={a.title} sub={`${a.published ? "Published" : "Not published"} · version ${a.version}${stat ? ` · ${stat.views} views · ${stat.yes} found it helpful, ${stat.no} did not · ${stat.deflected} solved without asking` : ""}`}>
        {code && a.audience === "public" && a.published && <a href={`/help/${code}/kb/${a.slug}`} target="_blank" rel="noreferrer" className={linkCls}>Open the public page</a>}
        <Link href="/articles" className={linkCls}>All articles</Link>
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          {canEdit ? (
            <Section>
              <ActionForm action={saveArticle} className="space-y-3">
                <input type="hidden" name="id" value={a.id} />
                <ArticleFields v={a} cats={cats ?? []} />
                <Submit className={btnPrimary} pending="Saving">Save</Submit>
              </ActionForm>
            </Section>
          ) : <Section><ArticleBody body={a.body} /></Section>}
          {canEdit && (
            <Section title="Related articles" desc="Up to 5. They show under the article on the public page.">
              <ActionForm action={saveRelated} className="space-y-3">
                <input type="hidden" name="id" value={a.id} />
                <div className="grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2">
                  {((others ?? []) as { id: number; title: string }[]).map((o) => (
                    <label key={o.id} className="flex items-start gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="related" value={o.id} defaultChecked={relSet.has(o.id)} className="mt-0.5" />{o.title}</label>
                  ))}
                </div>
                <Submit className={btnGhost} pending="Saving">Save related</Submit>
              </ActionForm>
            </Section>
          )}
        </div>
        {canEdit && (
          <Section title="Versions" desc="The last 50 saves. Restoring makes the old text the newest version.">
            <Table head={[{ label: "Version" }, { label: "Saved" }, { label: "" }]}>
              {((vers ?? []) as { version: number; title: string; created_at: string }[]).map((v) => (
                <tr key={v.version}>
                  <td className={td}>{v.version}{v.version === a.version && <span className="ml-1 text-[12px] text-cx-muted">current</span>}</td>
                  <td className={td}>{fmtWhen(v.created_at)}</td>
                  <td className={td + " text-right"}>
                    {v.version !== a.version && (
                      <ActionForm action={restoreVersion}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="version" value={v.version} /><Submit className={btnGhost} pending="Restoring">Restore</Submit></ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          </Section>
        )}
      </div>
    </div>
  );
}
