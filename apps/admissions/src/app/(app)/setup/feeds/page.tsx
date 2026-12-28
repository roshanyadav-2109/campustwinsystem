import { PhoneFeeds } from "@/phone/setup/feeds";
import { onPhone } from "@/phone/on-phone";
import { Logo, logoOf, SourceMark } from "@/components/dash/marks";
import { headers } from "next/headers";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { sourcesOf } from "@/lib/data";
import { FEED_KIND_NAME, FEED_HOWTO, feedAddress } from "@/lib/channels";
import { when } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, inputCls, btnPrimary, btnGhost, btnQuiet, labelCls, linkCls, type Tone } from "@/components/ui";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { saveFeed, newFeedKey, saveFeedKeys } from "./actions";
import Link from "next/link";
import { FeedFields, type Feed } from "./feed-fields";

export const metadata = { title: "Leads from other sites" };
export const dynamic = "force-dynamic";

type Log = { feed_id: number | null; at: string; outcome: string; detail: Record<string, unknown> | null };
const OUTCOME: Record<string, string> = { imported: "Added", queued: "Waiting for review", updated: "Updated", ignored: "Ignored", rejected: "Refused", error: "Error" };

const TONE: Record<string, Tone> = { imported: "ok", queued: "warn", updated: "info", ignored: "off", rejected: "bad", error: "bad" };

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
  const src = sources.map((s) => ({ id: s.id, name: s.name, kind: s.kind }));
  const mark = (f: Feed) => logoOf(`${f.kind.replace(/_/g, " ")} ${f.name}`);
  const phone = await onPhone();
  const sheet = (f: Feed) => {
    const k = key.get(f.id);
    const url = k ? feedAddress(origin, f.kind, k) : "";
    const hk = hint.get(f.id);
    return (
    <>
                      {url && (
                        <details className="mb-5 rounded-md bg-[#f2f5ff] px-4 py-3">
                          <summary className="cursor-pointer text-[13.5px] font-medium text-cx-link">Show address</summary>
                          <p className="mb-2 mt-3 text-[12.5px] text-cx-text-2">{FEED_HOWTO[f.kind] ?? `Send JSON with POST to this address${f.header_name ? ` and the header ${f.header_name}` : ""}`}</p>
                          <input readOnly aria-label="Feed address" value={url} className={`${inputCls} text-[12px]`} />
                          <p className={`${labelCls} mt-3`}>Key (part of the address)</p>
                          <input readOnly aria-label="Feed key" value={k} className={`${inputCls} font-mono text-[12px]`} />
                          <ActionForm action={newFeedKey} className="mt-2"><input type="hidden" name="id" value={f.id} /><Submit className={btnQuiet} pending="Making">New key (the old address stops working)</Submit></ActionForm>
                          {(f.kind === "meta_ads" || f.kind === "linkedin_ads") && (
                            <ActionForm action={saveFeedKeys} className="mt-4 space-y-3 border-t border-cx-line pt-3">
                              <input type="hidden" name="id" value={f.id} /><input type="hidden" name="kind" value={f.kind} />
                              <p className="text-[13.5px] font-medium">{f.kind === "meta_ads" ? "Meta keys" : "LinkedIn keys"}<span className="font-normal text-cx-muted">, never shown again</span></p>
                              {f.kind === "meta_ads" ? (
                                <>
                                  <div><label className={labelCls}>Facebook page id</label><input name="page_id" defaultValue={hk?.config.page_id ?? ""} className={inputCls} /></div>
                                  <div><label className={labelCls}>Only these form ids (optional, commas)</label><input name="form_ids" defaultValue={hk?.config.form_ids ?? ""} className={inputCls} /></div>
                                  <div><label className={labelCls}>Page access token</label><input name="page_token" type="password" autoComplete="new-password" placeholder={hk?.hints.page_token ? `Saved (${hk.hints.page_token})` : ""} className={inputCls} /></div>
                                  <div><label className={labelCls}>App secret</label><input name="app_secret" type="password" autoComplete="new-password" placeholder={hk?.hints.app_secret ? `Saved (${hk.hints.app_secret})` : ""} className={inputCls} /></div>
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
                        </details>
                      )}
                      <p className="mb-4"><a href={`/setup/feeds?feed=${f.id}`} className={linkCls}>See what it sent</a></p>
                      <ActionForm action={saveFeed} className="space-y-4"><FeedFields f={f} sources={src} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
    </>
    );
  };
  const logTitle = onlyId ? `Received from ${name.get(onlyId) ?? "a site"}` : "Last 50 received";
  const all = onlyId ? <Link href="/setup/feeds" className={linkCls}>View all</Link> : undefined;
  return (
    <div>
      <PageHeader title="Leads from other sites">
        <Panel button="Connect a site" title="Connect a site" wide className={btnPrimary}>
          <ul className="mb-5 flex flex-wrap gap-2">{["Google Ads", "Facebook", "Instagram", "LinkedIn", "Shiksha", "CollegeDekho", "Careers360"].map((n) => <li key={n} className="edge flex h-9 items-center gap-2 rounded-lg px-2.5 text-[12.5px]"><Logo file={logoOf(n)!} size={18} />{n}</li>)}</ul>
          <ActionForm action={saveFeed} reset className="space-y-4"><FeedFields sources={src} /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
        </Panel>
      </PageHeader>
      {phone && (feeds.length || entries.length) ? (
        <PhoneFeeds title={logTitle} all={all}
          sites={feeds.map((f) => ({ id: f.id, name: f.name, kind: FEED_KIND_NAME[f.kind] ?? f.kind, logo: mark(f), on: f.is_active, sheet: sheet(f) }))}
          got={entries.map((e) => ({ site: e.feed_id ? name.get(e.feed_id) ?? "Removed site" : "Unknown", when: when(e.at), result: OUTCOME[e.outcome] ?? e.outcome, tone: TONE[e.outcome] ?? "off" }))} />
      ) : (<>
      <Section className="mb-4 pt-4" flush>
        {feeds.length ? (
          <Table head={[{ label: "Site" }, { label: "Kind", hide: true }, { label: "State" }, { label: "" }]}>
            {feeds.map((f) => {
              const logo = mark(f);
              return (
                <tr key={f.id}>
                  <td className={td}><span className="flex items-center gap-3">{logo ? <Logo file={logo} size={26} /> : <SourceMark kind="web_form" size={26} />}<span className={`font-medium ${f.is_active ? "" : "text-cx-faint"}`}>{f.name}</span></span></td>
                  <td className={tdHide}>{FEED_KIND_NAME[f.kind] ?? f.kind}</td>
                  <td className={td}><Chip tone={f.is_active ? "ok" : "off"}>{f.is_active ? "On" : "Off"}</Chip></td>
                  <td className={`${td} text-right`}>
                    <Panel button="Open" title={f.name} label={`Open ${f.name}`} wide>{sheet(f)}                    </Panel>
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No sites connected yet</Empty>}
      </Section>
      <Section title={logTitle} right={all} flush>
        {entries.length ? (
          <Table head={[{ label: "When" }, { label: "Site" }, { label: "Result" }, { label: "Detail", hide: true }]}>
            {entries.map((e, i) => (
              <tr key={i}>
                <td className={`${td} whitespace-nowrap`}>{when(e.at)}</td>
                <td className={td}>{e.feed_id ? name.get(e.feed_id) ?? "Removed site" : ""}</td>
                <td className={td}><Chip tone={TONE[e.outcome] ?? "off"}>{OUTCOME[e.outcome] ?? e.outcome}</Chip></td>
                <td className={`${tdHide} text-[12.5px] text-cx-muted`}><span className="block max-w-[420px] truncate">{e.detail ? JSON.stringify(e.detail).slice(0, 140) : ""}</span></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing received yet</Empty>}
      </Section>
      </>)}
    </div>
  );
}
