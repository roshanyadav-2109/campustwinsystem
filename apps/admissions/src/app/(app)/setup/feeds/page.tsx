import { headers } from "next/headers";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { sourcesOf } from "@/lib/data";
import { FEED_KIND_NAME } from "@/lib/channels";
import { when } from "@/lib/leads";
import { PageHeader, Section, Table, td, Empty, inputCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveFeed, newFeedKey } from "./actions";
import { FeedFields, type Feed } from "./feed-fields";

export const metadata = { title: "Lead feeds" };
export const dynamic = "force-dynamic";

type Log = { feed_id: number | null; at: string; outcome: string; detail: Record<string, unknown> | null };
const OUTCOME: Record<string, string> = { imported: "Added", queued: "Waiting for review", updated: "Updated", ignored: "Ignored", rejected: "Refused", error: "Error" };

// Feeds from Meritto, aggregators, ad lead forms, landing pages and a calling system. Each has its own address and key.
export default async function Feeds() {
  const ctx = await requireHead();
  const db = loose(ctx.db);
  const [{ data }, { data: keys }, { data: log }, sources, h] = await Promise.all([
    db.from("feed").select("id, name, kind, source_id, header_name, mapping, confirm_field, confirm_values, auto_accept, is_active").eq("org_id", ctx.org.id).order("name"),
    db.rpc("feed_keys", { p_org: ctx.org.id }),
    db.from("feed_log").select("feed_id, at, outcome, detail").eq("org_id", ctx.org.id).order("at", { ascending: false }).limit(50),
    sourcesOf(ctx), headers(),
  ]);
  const feeds = (data ?? []) as Feed[];
  const key = new Map(((keys ?? []) as { id: number; intake_key: string }[]).map((x) => [x.id, x.intake_key]));
  const name = new Map(feeds.map((f) => [f.id, f.name]));
  const entries = (log ?? []) as Log[];
  const origin = `https://${h.get("host") ?? ""}`;
  const src = sources.map((s) => ({ id: s.id, name: s.name }));
  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title="Lead feeds" sub="Let other systems send enquiries and calls here. Entries with a problem wait in Enquiries, Lead feed review." />
      <Section flush>
        {feeds.length ? (
          <Table head={[{ label: "Feed" }, { label: "Kind" }, { label: "Address" }, { label: "" }]}>
            {feeds.map((f) => {
              const k = key.get(f.id);
              const url = k ? `${origin}/api/${f.kind === "telephony" ? "calls" : "feeds"}/${k}` : "";
              return (
                <tr key={f.id} className="align-top">
                  <td className={td}><span className={f.is_active ? "text-cx-text" : "text-cx-faint"}>{f.name}</span></td>
                  <td className={td}>{FEED_KIND_NAME[f.kind] ?? f.kind}</td>
                  <td className={`${td} max-w-[420px]`}>
                    {url && (
                      <details>
                        <summary className="cursor-pointer text-[13px] text-cx-link">Show address</summary>
                        <p className="mt-2 text-[12px] text-cx-muted">Send JSON with POST to this address{f.header_name ? ` and the header ${f.header_name}` : ""}</p>
                        <input readOnly aria-label="Feed address" value={url} className={`${inputCls} text-[12px]`} />
                        <p className="mt-2 text-[12px] text-cx-muted">Key (part of the address)</p>
                        <input readOnly aria-label="Feed key" value={k} className={`${inputCls} font-mono text-[12px]`} />
                        <ActionForm action={newFeedKey} className="mt-2"><input type="hidden" name="id" value={f.id} /><Submit className={btnQuiet} pending="Making">New key (the old address stops working)</Submit></ActionForm>
                      </details>
                    )}
                  </td>
                  <td className={`${td} text-right`}>
                    <details className="text-left">
                      <summary className={`${btnGhost} cursor-pointer list-none`}>Edit</summary>
                      <div className="mt-3 w-[min(720px,80vw)] rounded-md border border-cx-line bg-cx-card p-4">
                        <ActionForm action={saveFeed} className="space-y-3"><FeedFields f={f} sources={src} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                      </div>
                    </details>
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No feeds yet.</Empty>}
      </Section>
      <Section title="Add a feed">
        <ActionForm action={saveFeed} reset className="space-y-3"><FeedFields sources={src} /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
      </Section>
      <Section title="Last 50 pushes" flush>
        {entries.length ? (
          <Table head={[{ label: "When" }, { label: "Feed" }, { label: "Result" }, { label: "Detail" }]}>
            {entries.map((e, i) => (
              <tr key={i}>
                <td className={`${td} whitespace-nowrap`}>{when(e.at)}</td>
                <td className={td}>{e.feed_id ? name.get(e.feed_id) ?? "Removed feed" : ""}</td>
                <td className={td}>{OUTCOME[e.outcome] ?? e.outcome}</td>
                <td className={`${td} max-w-[360px] truncate text-[12.5px] text-cx-muted`}>{e.detail ? JSON.stringify(e.detail).slice(0, 140) : ""}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing received yet.</Empty>}
      </Section>
    </div>
  );
}
