import { Logo, logoOf } from "@/components/dash/marks";
import { headers } from "next/headers";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { sourcesOf } from "@/lib/data";
import { FEED_KIND_NAME, FEED_HOWTO, feedAddress } from "@/lib/channels";
import { when } from "@/lib/leads";
import { PageHeader, Section, Table, td, Empty, inputCls, btnPrimary, btnGhost, btnQuiet, labelCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveFeed, newFeedKey, saveFeedKeys } from "./actions";
import Link from "next/link";
import { FeedFields, type Feed } from "./feed-fields";

export const metadata = { title: "Leads from other sites" };
export const dynamic = "force-dynamic";

type Log = { feed_id: number | null; at: string; outcome: string; detail: Record<string, unknown> | null };
const OUTCOME: Record<string, string> = { imported: "Added", queued: "Waiting for review", updated: "Updated", ignored: "Ignored", rejected: "Refused", error: "Error" };

// Feeds from Meritto, aggregators, ad lead forms, landing pages and a calling system. Each has its own address and key.
export default async function Feeds({ searchParams }: { searchParams: Promise<{ feed?: string }> }) {
  const ctx = await requireHead();
  const db = loose(ctx.db);
  const only = (await searchParams).feed;
  const onlyId = only && /^\d{1,18}$/.test(only) ? Number(only) : null;
  let logQ = db.from("feed_log").select("feed_id, at, outcome, detail").eq("org_id", ctx.org.id);
  if (onlyId) logQ = logQ.eq("feed_id", onlyId);
  const [{ data }, { data: keys }, { data: log }, sources, h, { data: hints }] = await Promise.all([
    db.from("feed").select("id, name, kind, source_id, header_name, mapping, confirm_field, confirm_values, auto_accept, is_active").eq("org_id", ctx.org.id).order("name"),
    db.rpc("feed_keys", { p_org: ctx.org.id }),
    logQ.order("at", { ascending: false }).limit(onlyId ? 200 : 50),
    sourcesOf(ctx), headers(), db.rpc("feed_hints", { p_org: ctx.org.id }),
  ]);
  const hint = new Map(((hints ?? []) as { id: number; config: Record<string, string>; hints: Record<string, string> }[]).map((x) => [x.id, x]));
  const feeds = (data ?? []) as Feed[];
  const key = new Map(((keys ?? []) as { id: number; intake_key: string }[]).map((x) => [x.id, x.intake_key]));
  const name = new Map(feeds.map((f) => [f.id, f.name]));
  const entries = (log ?? []) as Log[];
  const origin = `https://${h.get("host") ?? ""}`;
  const src = sources.map((s) => ({ id: s.id, name: s.name }));
  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title="Leads from other sites" sub="Connect your accounts on Google, Meta, LinkedIn, Zapier, aggregators and calling systems: their enquiries come in here. Entries with a problem wait in Enquiries, Leads from other sites." />
      <Section flush>
        {feeds.length ? (
          <Table head={[{ label: "Feed" }, { label: "Kind" }, { label: "Address" }, { label: "" }]}>
            {feeds.map((f) => {
              const k = key.get(f.id);
              const url = k ? feedAddress(origin, f.kind, k) : "";
              const hk = hint.get(f.id);
              return (
                <tr key={f.id} className="align-top">
                  <td className={td}><span className={`flex items-center gap-2.5 ${f.is_active ? "text-cx-text" : "text-cx-faint"}`}>{logoOf(`${f.kind.replace(/_/g, " ")} ${f.name}`) && <Logo file={logoOf(`${f.kind.replace(/_/g, " ")} ${f.name}`)!} />}{f.name}</span></td>
                  <td className={td}>{FEED_KIND_NAME[f.kind] ?? f.kind}</td>
                  <td className={`${td} max-w-[420px]`}>
                    {url && (
                      <details>
                        <summary className="cursor-pointer text-[13px] text-cx-link">Show address</summary>
                        <p className="mt-2 text-[12px] text-cx-muted">{FEED_HOWTO[f.kind] ?? `Send JSON with POST to this address${f.header_name ? ` and the header ${f.header_name}` : ""}`}</p>
                        <input readOnly aria-label="Feed address" value={url} className={`${inputCls} text-[12px]`} />
                        <p className="mt-2 text-[12px] text-cx-muted">Key (part of the address)</p>
                        <input readOnly aria-label="Feed key" value={k} className={`${inputCls} font-mono text-[12px]`} />
                        <ActionForm action={newFeedKey} className="mt-2"><input type="hidden" name="id" value={f.id} /><Submit className={btnQuiet} pending="Making">New key (the old address stops working)</Submit></ActionForm>
                        {(f.kind === "meta_ads" || f.kind === "linkedin_ads") && (
                          <ActionForm action={saveFeedKeys} className="mt-3 space-y-2 rounded-md border border-cx-line p-3">
                            <input type="hidden" name="id" value={f.id} /><input type="hidden" name="kind" value={f.kind} />
                            <p className="text-[12.5px] font-medium text-cx-text">{f.kind === "meta_ads" ? "Meta keys" : "LinkedIn keys"} (kept encrypted, never shown again)</p>
                            {f.kind === "meta_ads" ? (
                              <>
                                <div><label className={labelCls}>Facebook page id</label><input name="page_id" defaultValue={hk?.config.page_id ?? ""} className={inputCls} /></div>
                                <div><label className={labelCls}>Only these form ids (optional, commas)</label><input name="form_ids" defaultValue={hk?.config.form_ids ?? ""} className={inputCls} /></div>
                                <div><label className={labelCls}>Page access token</label><input name="page_token" type="password" autoComplete="new-password" placeholder={hk?.hints.page_token ? `Saved (${hk.hints.page_token})` : ""} className={inputCls} /></div>
                                <div><label className={labelCls}>App secret (checks Meta&apos;s signature)</label><input name="app_secret" type="password" autoComplete="new-password" placeholder={hk?.hints.app_secret ? `Saved (${hk.hints.app_secret})` : ""} className={inputCls} /></div>
                              </>
                            ) : (
                              <>
                                <div><label className={labelCls}>Organization id (optional)</label><input name="organization_id" defaultValue={hk?.config.organization_id ?? ""} className={inputCls} /></div>
                                <div><label className={labelCls}>Client secret</label><input name="client_secret" type="password" autoComplete="new-password" placeholder={hk?.hints.client_secret ? `Saved (${hk.hints.client_secret})` : ""} className={inputCls} /></div>
                                <div><label className={labelCls}>Access token</label><input name="access_token" type="password" autoComplete="new-password" placeholder={hk?.hints.access_token ? `Saved (${hk.hints.access_token})` : ""} className={inputCls} /></div>
                              </>
                            )}
                            <Submit className={btnGhost} pending="Saving">Save keys</Submit>
                          </ActionForm>
                        )}
                        <Link href={`/setup/feeds?feed=${f.id}`} className="mt-2 inline-block text-[13px] text-cx-link hover:underline">This feed&apos;s log</Link>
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
      <Section title="Connect another site">
        <ul className="mb-5 flex flex-wrap gap-2.5">{["Google Ads", "Facebook", "Instagram", "LinkedIn", "Shiksha", "CollegeDekho", "Careers360"].map((n) => <li key={n} className="edge flex h-10 items-center gap-2.5 rounded-lg px-3 text-[13px]"><Logo file={logoOf(n)!} size={20} />{n}</li>)}</ul>
        <ActionForm action={saveFeed} reset className="space-y-3"><FeedFields sources={src} /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
      </Section>
      <Section title={onlyId ? `Log: ${name.get(onlyId) ?? "feed"}` : "Last 50 pushes"} right={onlyId ? <Link href="/setup/feeds" className={btnGhost}>Every feed</Link> : undefined} flush>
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
