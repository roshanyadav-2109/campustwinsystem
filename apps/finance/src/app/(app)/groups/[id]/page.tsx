/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fyOf, amt } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addMember, removeMember, grantGroup, revokeGroup, tagAccount, pushChart } from "../actions";
import { GroupSettings, type GroupSettingsData } from "@/components/group-settings";

export const metadata = { title: "Group" };
type M = { member_org_id: string; name: string; label: string | null; mine: boolean };
type Tb = { code: string; name: string; root_type: string; opening: string; debit: string; credit: string; closing: string; eliminated: string; consolidated: string; entities: number };
type Pl = { code: string; name: string; root_type: string; amount: string; eliminated: string };
type Bs = { section: string; code: string; name: string; amount: string };
type Ic = { name_a: string; name_b: string; balance_a: string; balance_b: string; difference: string };
type Sm = { name: string; label: string | null; income: string; expense: string; cash_bank: string; receivable: string; payable: string };
type Role = { user_id: string; role: string };
type Acc = { id: number; code: string; name: string };
type Tag = { account_id: number; counterparty_org: string };

const VIEWS = [["tb", "Trial balance"], ["pnl", "Income and expenditure"], ["bs", "Balance sheet"], ["ic", "Intercompany check"], ["summary", "Entities"], ["people", "Members and access"]] as const;

export default async function GroupPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string; from?: string; to?: string; raw?: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const sp = await searchParams;
  const { db, org, orgs, isHead, isOwner } = await requireBooks();
  const l = loose(db);
  const gid = Number(id);
  const { data: g } = await l.from("entity_group").select("id, org_id, name").eq("id", gid).maybeSingle();
  if (!g) notFound();
  const group = g as { id: number; org_id: string; name: string };
  const view = VIEWS.some(([k]) => k === sp.view) ? sp.view! : "tb";
  const fy = fyOf(todayIST());
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? sp.from! : fy.start;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? sp.to! : todayIST();
  const elim = sp.raw !== "1";
  const { data: mem } = await l.rpc("group_members", { p_group: gid });
  const members = (mem ?? []) as M[];
  const can = isHead || isOwner;

  const errs: string[] = [];
  async function load<T>(fn: string, args: Record<string, unknown>): Promise<T[]> {
    const { data, error } = await l.rpc(fn, args);
    if (error) { errs.push(error.message); return []; }
    return (data ?? []) as T[];
  }
  const tb = view === "tb" ? await load<Tb>("rpt_group_tb", { p_group: gid, p_from: from, p_to: to, p_eliminate: elim }) : [];
  const pl = view === "pnl" ? await load<Pl>("rpt_group_pnl", { p_group: gid, p_from: from, p_to: to, p_eliminate: elim }) : [];
  const bs = view === "bs" ? await load<Bs>("rpt_group_bs", { p_group: gid, p_as_on: to, p_eliminate: elim }) : [];
  const ic = view === "ic" ? await load<Ic>("rpt_group_ic", { p_group: gid, p_as_on: to }) : [];
  const sm = view === "summary" ? await load<Sm>("rpt_group_summary", { p_group: gid, p_from: from, p_to: to }) : [];
  let roles: Role[] = [], accts: Acc[] = [], tags: Tag[] = [];
  let links: GroupSettingsData | null = null;
  if (view === "people" || view === "ic") {
    // links of each entity to HR / Desk / Operations (0880): only the owner's finance head gets them
    const wantLinks = view === "people" && (isHead || isOwner) && group.org_id === org.id;
    const [r, a, t, k] = await Promise.all([
      l.from("group_role").select("user_id, role").eq("group_id", gid),
      l.from("account").select("id, code, name").eq("org_id", org.id).eq("active", true).eq("is_group", false).order("code").limit(1000),
      l.from("ic_account").select("account_id, counterparty_org").eq("org_id", org.id),
      wantLinks ? (db as any).schema("public").rpc("group_settings", { p_product: "finance", p_org: org.id, p_group: gid }) : Promise.resolve({ data: null }),
    ]);
    roles = (r.data ?? []) as Role[]; accts = (a.data ?? []) as Acc[]; tags = (t.data ?? []) as Tag[];
    links = (k.data ?? null) as GroupSettingsData | null;
  }
  const err = errs.length ? errs[errs.length - 1] : null;
  const mname = new Map(members.map((m) => [m.member_org_id, m.name]));
  const aname = new Map(accts.map((a) => [a.id, `${a.code} ${a.name}`]));
  const q = (o: Record<string, string>) => `/groups/${gid}?${new URLSearchParams({ view, from, to, ...(elim ? {} : { raw: "1" }), ...o })}`;
  const tot = <T,>(rows: T[], k: keyof T) => rows.reduce((a, r) => a + Number(r[k]), 0);
  const inMember = members.some((m) => m.member_org_id === org.id);

  return (
    <div className="space-y-4">
      <PageHeader title={group.name} sub={`${members.length} entities: ${members.map((m) => m.label || m.name).join(", ")}`}>
        <Link href="/groups" className={btnGhost}>All groups</Link>
      </PageHeader>
      <nav className="flex flex-wrap gap-1 border-b border-cx-line" aria-label="Group views">
        {VIEWS.map(([k, t]) => <Link key={k} href={q({ view: k })} aria-current={view === k ? "page" : undefined} className={`-mb-px border-b-2 px-3 py-2 text-[13.5px] ${view === k ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>{t}</Link>)}
      </nav>
      {view !== "people" && (
        <form className="flex flex-wrap items-end gap-3" action={`/groups/${gid}`}>
          <input type="hidden" name="view" value={view} />
          {view !== "bs" && <div><label htmlFor="from" className={labelCls}>From</label><input id="from" name="from" type="date" defaultValue={from} className={inputCls} /></div>}
          <div><label htmlFor="to" className={labelCls}>{view === "bs" || view === "ic" ? "As on" : "To"}</label><input id="to" name="to" type="date" defaultValue={to} className={inputCls} /></div>
          {(view === "tb" || view === "pnl" || view === "bs") && <label className="flex items-center gap-2 pb-2 text-[13px]"><input type="checkbox" name="raw" value="1" defaultChecked={!elim} /> Show without eliminations</label>}
          <button className={btnGhost}>Show</button>
        </form>
      )}
      {err && <p role="alert" className="text-[13.5px] text-cx-bad">{err}</p>}

      {view === "tb" && !err && (
        <Section flush title="All balances together" desc="Intercompany accounts are eliminated; an unmatched difference stays visible as its own line.">
          {tb.length ? (
            <Table head={[{ label: "Account" }, { label: "Institutions", right: true }, { label: "Debit", right: true }, { label: "Credit", right: true }, { label: "Closing (Dr +)", right: true }, { label: "Taken out", right: true }, { label: "All together", right: true }]}>
              {tb.map((r) => (
                <tr key={r.code + r.root_type} className={r.code === "IC-DIFF" ? "font-medium text-cx-bad" : ""}>
                  <td className={td}>{r.code} {r.name}</td><td className={`${td} text-right tabular-nums`}>{r.entities || ""}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(r.debit, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.credit, true)}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(r.closing, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.eliminated, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.consolidated, true)}</td>
                </tr>
              ))}
              <tr className="font-medium"><td className={td}>Total</td><td className={td} /><td className={`${td} text-right tabular-nums`}>{amt(tot(tb, "debit"))}</td><td className={`${td} text-right tabular-nums`}>{amt(tot(tb, "credit"))}</td><td className={td} /><td className={td} /><td className={`${td} text-right tabular-nums`}>{amt(tot(tb, "consolidated"))}</td></tr>
            </Table>
          ) : <Empty>Nothing recorded in the institutions for this period.</Empty>}
        </Section>
      )}
      {view === "pnl" && !err && (
        <Section flush title="Income and spending, all together">
          {pl.length ? (
            <Table head={[{ label: "Account" }, { label: "Amount", right: true }, { label: "Taken out", right: true }]}>
              {(["income", "expense"] as const).map((t) => (
                <FragmentRows key={t} title={t === "income" ? "Income" : "Expenditure"} rows={pl.filter((r) => r.root_type === t)} />
              ))}
              <tr className="font-medium"><td className={td}>Surplus (income less expenditure)</td>
                <td className={`${td} text-right tabular-nums`}>{amt(pl.filter((r) => r.root_type === "income").reduce((a, r) => a + Number(r.amount), 0) - pl.filter((r) => r.root_type === "expense").reduce((a, r) => a + Number(r.amount), 0))}</td><td className={td} /></tr>
            </Table>
          ) : <Empty>No income or expenditure in this period.</Empty>}
        </Section>
      )}
      {view === "bs" && !err && (
        <Section flush title={`Consolidated balance sheet as on ${to}`}>
          {bs.length ? (
            <Table head={[{ label: "Account" }, { label: "Amount", right: true }]}>
              {["Assets", "Liabilities", "Equity and funds"].map((s) => (
                <FragmentBs key={s} title={s} rows={bs.filter((r) => r.section === s)} />
              ))}
            </Table>
          ) : <Empty>Nothing recorded yet.</Empty>}
        </Section>
      )}
      {view === "ic" && !err && (
        <Section flush title="Money between your institutions" desc="What each side shows against the other (debit positive). The difference should be zero.">
          {ic.length ? (
            <Table head={[{ label: "Institution A" }, { label: "Institution B" }, { label: "A shows", right: true }, { label: "B shows", right: true }, { label: "Difference", right: true }]}>
              {ic.map((r, i) => <tr key={i}><td className={td}>{r.name_a}</td><td className={td}>{r.name_b}</td><td className={`${td} text-right tabular-nums`}>{amt(r.balance_a)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.balance_b)}</td><td className={`${td} text-right tabular-nums ${Number(r.difference) !== 0 ? "font-medium text-cx-bad" : ""}`}>{amt(r.difference)}</td></tr>)}
            </Table>
          ) : <Empty>No accounts are tagged as intercompany yet. Tag them under Members and access, in each institution.</Empty>}
        </Section>
      )}
      {view === "summary" && !err && (
        <Section flush title="Institutions side by side">
          <Table head={[{ label: "Institution" }, { label: "Income", right: true }, { label: "Expense", right: true }, { label: "Cash and bank", right: true }, { label: "Receivable", right: true }, { label: "Payable", right: true }]}>
            {sm.map((r) => <tr key={r.name}><td className={td}>{r.label || r.name}</td>{(["income", "expense", "cash_bank", "receivable", "payable"] as const).map((k) => <td key={k} className={`${td} text-right tabular-nums`}>{amt(r[k])}</td>)}</tr>)}
            <tr className="font-medium"><td className={td}>Total</td>{(["income", "expense", "cash_bank", "receivable", "payable"] as const).map((k) => <td key={k} className={`${td} text-right tabular-nums`}>{amt(tot(sm, k))}</td>)}</tr>
          </Table>
        </Section>
      )}

      {view === "people" && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Section flush title="Institutions">
            <Table head={[{ label: "Institution" }, { label: "" }]}>
              {members.map((m) => (
                <tr key={m.member_org_id}><td className={td}>{m.name}{m.label && <span className="text-[12px] text-cx-muted">, {m.label}</span>}</td>
                  <td className={`${td} text-right`}>{can && <ActionForm action={removeMember}><input type="hidden" name="group_id" value={gid} /><input type="hidden" name="member" value={m.member_org_id} /><Submit className={btnQuiet} pending="...">Remove</Submit></ActionForm>}</td></tr>
              ))}
            </Table>
            {can && (
              <ActionForm action={addMember} reset className="space-y-3 border-t border-cx-line px-5 py-4">
                <input type="hidden" name="group_id" value={gid} />
                <div><label htmlFor="member" className={labelCls}>Add an organisation you are finance head of</label>
                  <select id="member" name="member" required className={inputCls}>{orgs.filter((o) => !members.some((m) => m.member_org_id === o.id)).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>
                <div><label htmlFor="label" className={labelCls}>Short name (optional)</label><input id="label" name="label" maxLength={80} className={inputCls} /></div>
                <Submit className={btnPrimary} pending="Adding">Add to group</Submit>
              </ActionForm>
            )}
          </Section>
          <div className="space-y-4">
            <Section title="Group access" desc="A viewer sees the group figures only. A group head is also an admin of every institution here, in Finance, HR, Desk and Operations, without a role in each.">
              <ul className="mb-3 space-y-1 text-[13.5px]">{roles.map((r) => (
                <li key={r.user_id} className="flex items-center justify-between"><span>{r.user_id.slice(0, 8)}… ({r.role === "head" ? "group head" : "viewer"})</span>
                  {can && <ActionForm action={revokeGroup}><input type="hidden" name="group_id" value={gid} /><input type="hidden" name="user_id" value={r.user_id} /><Submit className={btnQuiet} pending="...">Remove</Submit></ActionForm>}</li>
              ))}</ul>
              {can && (
                <ActionForm action={grantGroup} reset className="space-y-3">
                  <input type="hidden" name="group_id" value={gid} />
                  <div><label htmlFor="email" className={labelCls}>Email</label><input id="email" name="email" type="email" required className={inputCls} /></div>
                  <div><label htmlFor="role" className={labelCls}>Access</label><select required id="role" name="role" className={inputCls}><option value="viewer">View consolidated figures</option><option value="head">Group head (admin of every institution)</option></select></div>
                  <Submit className={btnPrimary} pending="Saving">Give access</Submit>
                </ActionForm>
              )}
            </Section>
            {can && inMember && (
              <Section title="Shared chart of accounts" desc="Copy the accounts this institution has to the others (only missing codes are added), so group reports line up.">
                <ActionForm action={pushChart} className="space-y-3">
                  <input type="hidden" name="group_id" value={gid} /><input type="hidden" name="source" value={org.id} />
                  <Submit className={btnGhost} pending="Copying">Copy {org.name} chart to the others</Submit>
                </ActionForm>
              </Section>
            )}
          </div>
        </div>
      )}
      {view === "people" && links?.group && <GroupSettings data={links} base={`/groups/${gid}`} campusHref="/settings/campuses" linksOnly />}
      {(view === "ic" || view === "people") && inMember && (
        <Section title={`Intercompany accounts of ${org.name}`} desc="Tag the accounts that hold balances with another institution of this group (for example Due from the school). Their balances are eliminated on consolidation. Open each institution to tag its own.">
          <ul className="mb-3 space-y-1 text-[13.5px]">{tags.map((t) => <li key={t.account_id}>{aname.get(t.account_id)} with {mname.get(t.counterparty_org)}</li>)}</ul>
          <ActionForm action={tagAccount} reset className="grid items-end gap-3 md:grid-cols-[1fr_1fr_auto]">
            <input type="hidden" name="group_id" value={gid} />
            <div><label htmlFor="account_id" className={labelCls}>Account</label><select id="account_id" name="account_id" required className={inputCls}>{accts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
            <div><label htmlFor="counterparty" className={labelCls}>With institution</label><select id="counterparty" name="counterparty" className={inputCls}><option value="">Remove the tag</option>{members.filter((m) => m.member_org_id !== org.id).map((m) => <option key={m.member_org_id} value={m.member_org_id}>{m.name}</option>)}</select></div>
            <Submit className={btnPrimary} pending="Saving">Save tag</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}

function FragmentRows({ title, rows }: { title: string; rows: Pl[] }) {
  return (
    <>
      <tr className="bg-cx-line/30"><td className={`${td} font-medium text-cx-text`} colSpan={3}>{title}</td></tr>
      {rows.map((r) => <tr key={r.code}><td className={td}>{r.code} {r.name}</td><td className={`${td} text-right tabular-nums`}>{amt(r.amount)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.eliminated, true)}</td></tr>)}
      <tr className="font-medium"><td className={td}>Total {title.toLowerCase()}</td><td className={`${td} text-right tabular-nums`}>{amt(rows.reduce((a, r) => a + Number(r.amount), 0))}</td><td className={td} /></tr>
    </>
  );
}
function FragmentBs({ title, rows }: { title: string; rows: Bs[] }) {
  if (!rows.length) return null;
  return (
    <>
      <tr className="bg-cx-line/30"><td className={`${td} font-medium text-cx-text`} colSpan={2}>{title}</td></tr>
      {rows.map((r) => <tr key={r.code + r.name} className={r.code === "IC-DIFF" ? "text-cx-bad" : ""}><td className={td}>{r.name}</td><td className={`${td} text-right tabular-nums`}>{amt(r.amount)}</td></tr>)}
      <tr className="font-medium"><td className={td}>Total {title.toLowerCase()}</td><td className={`${td} text-right tabular-nums`}>{amt(rows.reduce((a, r) => a + Number(r.amount), 0))}</td></tr>
    </>
  );
}
