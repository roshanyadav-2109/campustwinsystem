import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveNewsletter, publishNewsletter } from "../../engage-actions";

export const metadata = { title: "Newsletter" };

type Item = { kind: string; id: number; title: string; line: string };
type NL = { id: number; subject: string; intro: string | null; items: Item[]; status: string; published_at: string | null; created_at: string };

export default async function Newsletter({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const { db, org } = await requireAdmin();
  const { edit } = await searchParams;
  const l = loose(db);
  const [{ data: list }, { data: build }, { data: queued }] = await Promise.all([
    l.from("newsletter").select("id, subject, intro, items, status, published_at, created_at").eq("org_id", org.id).order("created_at", { ascending: false }).limit(40),
    l.rpc("newsletter_build", { p_org: org.id, p_days: 30 }),
    l.from("outbox").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("status", "queued"),
  ]);
  const rows = (list ?? []) as NL[];
  const draft = rows.find((r) => String(r.id) === edit && r.status === "draft") ?? null;
  const picked = new Set((draft?.items ?? []).map((i) => `${i.kind}:${i.id}`));
  const all = [...(build?.posts ?? []), ...(build?.events ?? []), ...(build?.jobs ?? [])] as Item[];
  const label: Record<string, string> = { post: "News", event: "Event", job: "Job" };
  const queuedCount = (queued as unknown as { count?: number } | null)?.count ?? 0;

  return (
    <div>
      <PageHeader title="Newsletter" sub="Pick from what happened lately, write an introduction, publish. It appears in everyone's notifications and the archive below." />
      <p className="mb-4 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13px] text-cx-text-2">Email sending is switched off for now. Publishing queues mail only for alumni who agreed to communications; nothing is sent until sending is turned on.{queuedCount ? ` ${queuedCount} message(s) are queued.` : ""}</p>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <Section title={draft ? "Edit draft" : "New newsletter"}>
          <ActionForm action={saveNewsletter} className="space-y-3">
            {draft && <input type="hidden" name="id" value={draft.id} />}
            <div><label htmlFor="subject" className={labelCls}>Subject</label><input id="subject" name="subject" required maxLength={160} defaultValue={draft?.subject} className={inputCls} /></div>
            <div><label htmlFor="intro" className={labelCls}>Introduction</label><textarea id="intro" name="intro" rows={3} maxLength={2000} defaultValue={draft?.intro ?? ""} className={inputCls} /></div>
            <fieldset className="space-y-1.5">
              <legend className={labelCls}>Include</legend>
              {all.length ? all.map((i) => (
                <label key={`${i.kind}:${i.id}`} className="flex items-start gap-2 text-[13.5px]">
                  <input type="checkbox" name="item" value={JSON.stringify(i)} defaultChecked={draft ? picked.has(`${i.kind}:${i.id}`) : true} className="mt-1" />
                  <span><span className="text-cx-faint">{label[i.kind]} · </span>{i.title}<span className="block text-[12.5px] text-cx-muted">{i.line}</span></span>
                </label>
              )) : <p className="text-[13px] text-cx-muted">Nothing new in the last 30 days.</p>}
            </fieldset>
            <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="publish" /> Publish now</label>
            <Submit className={btnPrimary}>{draft ? "Save" : "Save draft"}</Submit>
          </ActionForm>
        </Section>
        <Section title="Archive" flush>
          {rows.length ? (
            <ul className="divide-y divide-cx-line">
              {rows.map((r) => (
                <li key={r.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[14.5px] font-semibold text-cx-text">{r.subject}</p>
                    <Status tone={r.status === "published" ? "ok" : "warn"}>{r.status}</Status>
                  </div>
                  <p className="text-[12px] text-cx-faint">{r.published_at ? `Published ${fmtWhen(r.published_at)}` : `Draft from ${fmtWhen(r.created_at)}`} · {r.items.length} item(s)</p>
                  {r.intro && <p className="mt-1 text-[13px] text-cx-text-2">{r.intro}</p>}
                  {r.items.length > 0 && r.status === "published" && <ul className="mt-1 list-disc pl-5 text-[13px] text-cx-text-2">{r.items.map((i, k) => <li key={k}>{i.title}</li>)}</ul>}
                  {r.status === "draft" && (
                    <div className="mt-2 flex gap-2">
                      <a href={`/office/newsletter?edit=${r.id}`} className={btnGhost}>Edit</a>
                      <ActionForm action={publishNewsletter}><input type="hidden" name="id" value={r.id} /><Submit className={btnPrimary}>Publish</Submit></ActionForm>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : <Empty>No newsletters yet.</Empty>}
        </Section>
      </div>
    </div>
  );
}
