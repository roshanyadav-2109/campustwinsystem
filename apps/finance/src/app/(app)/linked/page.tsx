/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST, KIND_LABEL } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, Status, inputBase, btnGhost, btnPrimary, linkCls, kpiStrip, Kpi } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveMap, routeHere, retryEvent, backfill, acceptAsset, attachAsset } from "./actions";

export const metadata = { title: "From other Eternity products" };
export const dynamic = "force-dynamic";

type Sp = { v?: string; link?: string; from?: string; to?: string; page?: string };
type LinkRow = { key: string; name: string; description: string; on: boolean };
type Overview = {
  can_manage: boolean; books: { id: string; name: string }[]; links: LinkRow[];
  sources: { ref: string; name: string | null; product: string; books: string | null; books_name: string | null; routed: boolean }[];
  counts: Record<string, number>;
  waiting: { voucher: number; kind: string; date: string; link: string; source: string; amount: number; narration: string | null; note: string | null; state: string }[];
  failures: { id: number; kind: string; status: string; attempts: number; error: string | null; created_at: string; next_try: string; source: string | null }[];
};

const VIEWS = [
  { v: "overview", label: "Overview" }, { v: "map", label: "Which ledger" }, { v: "recon", label: "Fees matched day by day" },
  { v: "assets", label: "Assets from Operations" }, { v: "postings", label: "All postings" },
];
const SHORT: Record<string, string> = {
  campustwin_finance_fees: "Fees", hr_finance_payroll: "Payroll", ops_finance_purchases: "Purchases and fines", ops_finance_assets: "Assets and repairs",
};
// 12% and 28% were withdrawn from 22 Sep 2025 (Finance refuses them on new documents)
const GST = [0, 0.25, 3, 5, 18, 40];
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

export default async function LinkedPostings({ searchParams }: { searchParams: Promise<Sp> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const view = VIEWS.some((x) => x.v === sp.v) ? sp.v! : "overview";
  const { data: ovData } = await db.rpc("link_overview", { p_org: ctx.org.id });
  const ov = ovData as Overview | null;
  if (!ov) return <><PageHeader title="From other Eternity products" /><Section><Empty>You do not have access to these books.</Empty></Section></>;
  const anyOn = ov.links.some((l) => l.on);

  return (
    <div className="space-y-4">
      <PageHeader title="From other Eternity products" sub="What CampusTwin fees, HR salaries and Operations post into these books. Every posting follows these books' own rules: locked periods are refused, approval limits hold an entry for an approver, and the audit trail records it.">
        {(ctx.isOwner || ctx.isHead) && <Link href="/settings/linked" className={btnGhost}>Switch links on or off</Link>}
      </PageHeader>
      <nav className="flex gap-1 overflow-x-auto border-b border-cx-line" aria-label="Views">
        {VIEWS.map((x) => (
          <Link key={x.v} href={`/linked?v=${x.v}`} aria-current={view === x.v ? "page" : undefined}
            className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-[13.5px] ${view === x.v ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>{x.label}</Link>
        ))}
      </nav>
      {!anyOn && (
        <Section><p className="text-[13.5px] text-cx-text-2">No money link is switched on for your institution. Switch them on in <Link href="/settings/linked" className={linkCls}>Settings, Linked products</Link> (the institution admin or Finance head).</p></Section>
      )}
      {view === "overview" && <OverviewView ov={ov} />}
      {view === "map" && <MapView ov={ov} link={sp.link} />}
      {view === "recon" && <ReconView from={sp.from} to={sp.to} />}
      {view === "assets" && <AssetsView canManage={ov.can_manage} />}
      {view === "postings" && <PostingsView link={sp.link} page={Number(sp.page ?? 0) || 0} />}
    </div>
  );
}

function OverviewView({ ov }: { ov: Overview }) {
  const posted = (k: string) => (ov.counts[`${k}:posted`] ?? 0);
  const waiting = (k: string) => (ov.counts[`${k}:waiting`] ?? 0);
  return (
    <>
      <div className={kpiStrip}>
        {ov.links.map((l) => (
          <Kpi key={l.key} label={SHORT[l.key] ?? l.name} value={posted(l.key)} sub={`${l.on ? "On" : "Off"}, ${waiting(l.key)} waiting`} />
        ))}
      </div>

      <Section title="Not recorded" desc="Nothing was written for these. Fix the reason (map a ledger, reopen a period, choose the books), then retry. They also show in the Eternity console." flush>
        {ov.failures.length === 0 ? <Empty>No failed postings.</Empty> : (
          <Table head={[{ label: "What" }, { label: "From" }, { label: "Reason" }, { label: "State" }, { label: "" }]}>
            {ov.failures.map((e) => (
              <tr key={e.id}>
                <td className={`${td} whitespace-nowrap`}>{e.kind}<span className="block text-[12px] text-cx-faint">{fmtDate(e.created_at.slice(0, 10))}</span></td>
                <td className={td}>{e.source ?? ""}</td>
                <td className={`${td} max-w-[520px] text-[13px]`}>{(e.error ?? "").replace(/^fin\.[a-z_]+: /, "")}</td>
                <td className={td}><Status tone={e.status === "dead" ? "bad" : "warn"}>{e.status === "dead" ? "Stopped" : `Retrying (${e.attempts})`}</Status></td>
                <td className={`${td} text-right`}>
                  {ov.can_manage && <ActionForm action={retryEvent}><input type="hidden" name="id" value={e.id} /><Submit className={btnGhost} pending="Sending">Retry</Submit></ActionForm>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>

      <Section title="Waiting for a person" desc="Drafts over an approval limit, or left for a check (purchase bills when chosen). Open one and post it: the approval rule then asks an approver." flush>
        {ov.waiting.length === 0 ? <Empty>Nothing waiting.</Empty> : (
          <Table head={[{ label: "Date" }, { label: "Entry" }, { label: "From" }, { label: "Why", }, { label: "Amount", right: true }]}>
            {ov.waiting.map((w) => (
              <tr key={w.voucher}>
                <td className={`${td} whitespace-nowrap`}>{fmtDate(w.date)}</td>
                <td className={td}><Link href={`/v/${w.voucher}`} className={linkCls}>{KIND_LABEL[w.kind] ?? w.kind} draft</Link><span className="block text-[12px] text-cx-faint">{w.narration}</span></td>
                <td className={td}>{SHORT[w.link] ?? w.link}</td>
                <td className={`${td} text-[13px]`}>{w.note}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(w.amount)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>

      {ov.books.length > 1 && (
        <Section title="Which books receive each campus" desc={`Your institution keeps ${ov.books.length} sets of Finance books. Each campus and HR organisation posts into one of them.`} flush>
          <Table head={[{ label: "Campus or organisation" }, { label: "Posts into" }, { label: "" }]}>
            {ov.sources.map((s) => (
              <tr key={s.ref}>
                <td className={td}>{s.name ?? s.ref}<span className="block text-[12px] text-cx-faint">{s.product === "hr" ? "HR" : "CampusTwin and Operations"}</span></td>
                <td className={td}>{s.books_name ?? <Status tone="warn">Not chosen: postings stop with a reason</Status>}</td>
                <td className={`${td} text-right`}>
                  {ov.can_manage && (
                    <ActionForm action={routeHere}><input type="hidden" name="ref" value={s.ref} /><Submit className={btnGhost} pending="Saving">Record in these books</Submit></ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </Section>
      )}

      {ov.can_manage && (
        <Section title="Bring in existing records" desc="When a link is switched on, only new activity posts. To post what happened earlier, choose a start date (not inside a locked period). Records already recorded are never recorded again.">
          <div className="space-y-3">
            {ov.links.filter((l) => l.on).map((l) => (
              <ActionForm key={l.key} action={backfill} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="link" value={l.key} />
                <span className="min-w-[180px] text-[13.5px] text-cx-text">{SHORT[l.key] ?? l.name}</span>
                <label htmlFor={`bf-${l.key}`} className="sr-only">From</label>
                <input required id={`bf-${l.key}`} type="date" name="from" defaultValue={addDays(todayIST(), -30)} className={`${inputBase} w-auto`} />
                <Submit className={btnGhost} pending="Sending">Bring in</Submit>
              </ActionForm>
            ))}
            {!ov.links.some((l) => l.on) && <p className="text-[13.5px] text-cx-muted">Switch a link on first.</p>}
          </div>
        </Section>
      )}
    </>
  );
}

async function MapView({ ov, link }: { ov: Overview; link?: string }) {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const key = ov.links.some((l) => l.key === link) ? link! : ov.links[0]?.key;
  const [{ data: keys }, { data: accts }, { data: ccs }] = await Promise.all([
    db.rpc("link_map_keys", { p_org: ctx.org.id, p_link: key }),
    db.from("account").select("id, code, name").eq("org_id", ctx.org.id).eq("is_group", false).eq("active", true).order("code"),
    db.from("cost_centre").select("id, code, name").eq("org_id", ctx.org.id).eq("active", true).order("name"),
  ]);
  const rows = (keys ?? []) as any[];
  const groups = [...new Set(rows.map((r) => r.group as string))];
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {ov.links.map((l) => (
          <Link key={l.key} href={`/linked?v=map&link=${l.key}`} className={l.key === key ? btnPrimary : btnGhost}>{SHORT[l.key] ?? l.name}</Link>
        ))}
      </div>
      {groups.length === 0 && <Section><Empty>Nothing to map yet: no campus or organisation posts into these books for this link.</Empty></Section>}
      {groups.map((g) => (
        <Section key={g} title={g} flush>
          <ul className="divide-y divide-cx-line">
            {rows.filter((r) => r.group === g).map((r) => (
              <li key={r.key} className="px-5 py-2.5">
                <ActionForm action={saveMap} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <input type="hidden" name="link" value={key} />
                  <input type="hidden" name="key" value={r.key} />
                  <div className="min-w-[220px] flex-1">
                    <p className="text-[13.5px] text-cx-text">{r.label}</p>
                    <p className="text-[12px] text-cx-faint">{r.cc_only ? "Cost centre for this department (default: a cost centre of the same name)" : `Default: ${r.default_name ?? "none, map it"}`}</p>
                  </div>
                  {!r.cc_only && (
                    <>
                      <label htmlFor={`a-${r.key}`} className="sr-only">Ledger</label>
                      <select id={`a-${r.key}`} name="account" defaultValue={r.account_id ?? ""} disabled={!ov.can_manage} className={`${inputBase} w-64`}>
                        <option value="">{r.default_name ? `Default (${r.default_name})` : "Choose a ledger"}</option>
                        {(accts ?? []).map((a: any) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                      </select>
                    </>
                  )}
                  {r.tax && (
                    <>
                      <label htmlFor={`t-${r.key}`} className="sr-only">GST rate</label>
                      <select id={`t-${r.key}`} name="tax" defaultValue={r.tax_rate ?? ""} disabled={!ov.can_manage} className={`${inputBase} w-auto`}>
                        <option value="">No GST (exempt)</option>
                        {GST.filter((x) => x > 0).map((x) => <option key={x} value={x}>GST {x}% included</option>)}
                      </select>
                    </>
                  )}
                  {(r.cc_only || r.key.startsWith("head:") || r.key.startsWith("expense:") || r.key.startsWith("purchase:") || r.key.startsWith("repair:")) && (
                    <>
                      <label htmlFor={`c-${r.key}`} className="sr-only">Department</label>
                      <select id={`c-${r.key}`} name="cc" defaultValue={r.cost_centre_id ?? ""} disabled={!ov.can_manage} className={`${inputBase} w-48`}>
                        <option value="">No department</option>
                        {(ccs ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </>
                  )}
                  {ov.can_manage && <Submit className={btnGhost} pending="Saving">Save</Submit>}
                </ActionForm>
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </>
  );
}

async function ReconView({ from, to }: { from?: string; to?: string }) {
  const ctx = await getCtx();
  const t = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : todayIST();
  const f = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : addDays(t, -30);
  const { data } = await loose(ctx.db).rpc("link_fee_recon", { p_org: ctx.org.id, p_from: f, p_to: t });
  const r = data as any;
  if (!r) return <Section><Empty>Nothing to show.</Empty></Section>;
  const days = (r.days ?? []) as any[];
  const diffs = days.filter((d) => Number(d.diff) !== 0);
  return (
    <>
      <Section>
        <form className="flex flex-wrap items-end gap-2" action="/linked">
          <input type="hidden" name="v" value="recon" />
          <label className="text-[12.5px] text-cx-text-2">From<input type="date" name="from" defaultValue={f} className={`${inputBase} ml-2 w-auto`} /></label>
          <label className="text-[12.5px] text-cx-text-2">To<input type="date" name="to" defaultValue={t} className={`${inputBase} ml-2 w-auto`} /></label>
          <button type="submit" className={btnGhost}>Show</button>
          <p className="basis-full text-[12.5px] text-cx-muted">
            Campuses: {(r.campuses ?? []).map((c: any) => c.name).join(", ") || "none post into these books"}. {r.waiting} posting{r.waiting === 1 ? "" : "s"} waiting for a person, {r.unsent} not yet posted (pending or failed).
          </p>
        </form>
      </Section>
      <Section title="Money received and refunded, day by day" desc={diffs.length ? `${diffs.length} day${diffs.length === 1 ? "" : "s"} differ.` : "CampusTwin and these books agree."} flush>
        {days.length === 0 ? <Empty>No fee money in this period.</Empty> : (
          <Table head={[{ label: "Day" }, { label: "CampusTwin received", right: true }, { label: "Finance received", right: true }, { label: "CampusTwin refunded", right: true }, { label: "Finance refunded", right: true }, { label: "Difference", right: true }]}>
            {days.map((d) => (
              <tr key={d.day}>
                <td className={`${td} whitespace-nowrap`}>{fmtDate(d.day)}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(d.ct_collected, true)}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(d.fin_collected, true)}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(d.ct_refunded, true)}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(d.fin_refunded, true)}</td>
                <td className={`${td} text-right tabular-nums ${Number(d.diff) !== 0 ? "font-medium text-cx-bad" : ""}`}>{Number(d.diff) === 0 ? "" : amt(d.diff)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      <Section title="Invoices that differ" desc="Invoices made in this period whose CampusTwin amount (charges less discounts and fees removed) is not what these books hold." flush>
        {(r.invoices ?? []).length === 0 ? <Empty>Every invoice agrees.</Empty> : (
          <Table head={[{ label: "Invoice" }, { label: "Made" }, { label: "CampusTwin", right: true }, { label: "Finance", right: true }, { label: "Difference", right: true }]}>
            {(r.invoices as any[]).map((i) => (
              <tr key={i.invoice_id}>
                <td className={td}>{i.title} <span className="text-[12px] text-cx-faint">#{i.invoice_id}</span></td>
                <td className={`${td} whitespace-nowrap`}>{fmtDate(i.created_on)}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(i.ct_net)}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(i.fin_net)}</td>
                <td className={`${td} text-right tabular-nums font-medium text-cx-bad`}>{amt(i.diff)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </>
  );
}

async function AssetsView({ canManage }: { canManage: boolean }) {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const [{ data }, { data: classes }, { data: assets }, { data: ccs }] = await Promise.all([
    db.rpc("link_assets", { p_org: ctx.org.id }),
    db.from("asset_class").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name"),
    db.from("asset").select("id, tag, name").eq("org_id", ctx.org.id).eq("status", "active").order("tag").limit(500),
    db.from("cost_centre").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name"),
  ]);
  const rows = (data ?? []) as any[];
  const canAdd = canManage || ctx.hasAny(["accountant"]);
  return (
    <Section title="Assets from Operations" desc="Operations keeps where an asset is, its AMC and repairs; these books keep its cost and value lost with use. New Operations assets arrive here as drafts: add each to the register (or link it to an asset you already hold)." flush>
      {rows.length === 0 ? <Empty>No assets from Operations yet.</Empty> : (
        <ul className="divide-y divide-cx-line">
          {rows.map((r) => (
            <li key={r.id} className="px-5 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-[14px] font-medium text-cx-text">{r.ops?.code} {r.ops?.name}</p>
                {r.status === "linked"
                  ? <Status tone="ok">In the register as {r.fin_tag}, cost {amt(r.fin_cost)}</Status>
                  : <Status tone="warn">Draft{r.proposed_cost ? `, Operations value ${amt(r.proposed_cost)}` : ""}</Status>}
              </div>
              <p className="text-[12.5px] text-cx-muted">
                {[r.ops?.campus, r.ops?.location, r.ops?.status?.replace("_", " "), r.ops?.amc_to ? `AMC to ${fmtDate(r.ops.amc_to)}` : null, Number(r.ops?.repairs) > 0 ? `repairs so far ${amt(r.ops.repairs)}` : null].filter(Boolean).join(" · ")}
              </p>
              {r.status === "proposed" && canAdd && (
                <div className="mt-2 space-y-2">
                  <ActionForm action={acceptAsset} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <select name="class" aria-label="Asset class" className={`${inputBase} w-48`} defaultValue="">
                      <option value="">Asset class</option>
                      {(classes ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <input name="tag" aria-label="Tag" defaultValue={r.ops?.code ?? ""} className={`${inputBase} w-28`} />
                    <input name="cost" aria-label="Cost" inputMode="decimal" defaultValue={r.proposed_cost ?? ""} placeholder="Cost" className={`${inputBase} w-28 tabular-nums`} />
                    <input name="from" aria-label="In use from" type="date" defaultValue={todayIST()} className={`${inputBase} w-auto`} />
                    <select name="cc" aria-label="Department" className={`${inputBase} w-40`} defaultValue="">
                      <option value="">No department</option>
                      {(ccs ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <Submit className={btnPrimary} pending="Adding">Add to register</Submit>
                  </ActionForm>
                  <ActionForm action={attachAsset} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <select name="asset" aria-label="Finance asset" className={`${inputBase} w-64`} defaultValue="">
                      <option value="">Already in the register as…</option>
                      {(assets ?? []).map((a: any) => <option key={a.id} value={a.id}>{a.tag} {a.name}</option>)}
                    </select>
                    <Submit className={btnGhost} pending="Linking">Link</Submit>
                    <button type="submit" name="dismiss" value="1" className="text-[13px] text-cx-muted hover:underline">Not an asset for the books</button>
                  </ActionForm>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

async function PostingsView({ link, page }: { link?: string; page: number }) {
  const ctx = await getCtx();
  const { data } = await loose(ctx.db).rpc("link_postings", { p_org: ctx.org.id, p_link: link && SHORT[link] ? link : null, p_limit: 50, p_offset: page * 50 });
  const rows = (data ?? []) as any[];
  const STATE: Record<string, [string, "ok" | "warn" | "bad" | "off"]> = {
    posted: ["Posted", "ok"], waiting_approval: ["Waiting for approval", "warn"], held: ["Draft to check", "warn"], cancelled: ["Cancelled", "off"], gone: ["Draft deleted", "off"],
  };
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Link href="/linked?v=postings" className={!link ? btnPrimary : btnGhost}>All</Link>
        {Object.entries(SHORT).map(([k, l]) => <Link key={k} href={`/linked?v=postings&link=${k}`} className={link === k ? btnPrimary : btnGhost}>{l}</Link>)}
      </div>
      <Section flush>
        {rows.length === 0 ? <Empty>No postings yet.</Empty> : (
          <Table head={[{ label: "Date" }, { label: "Entry" }, { label: "From" }, { label: "State" }, { label: "Amount", right: true }]}>
            {rows.map((r) => {
              const st = STATE[r.state] ?? [r.state, "off"];
              return (
                <tr key={r.id}>
                  <td className={`${td} whitespace-nowrap`}>{fmtDate(r.date)}</td>
                  <td className={td}>
                    {r.state === "gone" ? (KIND_LABEL[r.kind] ?? r.kind) : <Link href={`/v/${r.voucher}`} className={linkCls}>{r.number ?? `${KIND_LABEL[r.kind] ?? r.kind} draft`}</Link>}
                    <span className="block max-w-[460px] truncate text-[12px] text-cx-faint">{r.narration}</span>
                  </td>
                  <td className={td}>{SHORT[r.link] ?? r.link}{r.school && <span className="block text-[12px] text-cx-faint">{r.school}</span>}</td>
                  <td className={td}><Status tone={st[1]}>{st[0]}</Status></td>
                  <td className={`${td} text-right tabular-nums`}>{amt(r.amount)}</td>
                </tr>
              );
            })}
          </Table>
        )}
      </Section>
      <div className="flex justify-between">
        {page > 0 ? <Link className={btnGhost} href={`/linked?v=postings${link ? `&link=${link}` : ""}&page=${page - 1}`}>Newer</Link> : <span />}
        {rows.length === 50 && <Link className={btnGhost} href={`/linked?v=postings${link ? `&link=${link}` : ""}&page=${page + 1}`}>Older</Link>}
      </div>
    </>
  );
}
