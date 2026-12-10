import Link from "next/link";
import { requireFeature } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fyOf, fmtDate, amt, friendly } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { ExportTabs } from "./export-tabs";
import { TALLY_PARTS } from "@/lib/tally/decode";
import { ACX_BOOK_TYPES, ACX_FEE_TYPE, ACX_ALL_TYPES, FEE_SLOT_LABEL, acxTargetName, type AcxOverview, type AcxCheck } from "@/lib/acx";

export const metadata = { title: "Export" };

type Sp = { from?: string; to?: string; types?: string | string[]; campus?: string; only_new?: string | string[]; go?: string; error?: string };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export default async function ExportPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const ctx = await requireFeature("fees");
  const { db, org, isOwner, isHead, books } = ctx;
  const sp = await searchParams;
  const canExport = ctx.role === "admin" || ctx.role === "accountant";
  const today = todayIST();
  const fy = fyOf(today).label;

  // the accounting export (accountant or finance head)
  let ov: AcxOverview | null = null;
  let check: AcxCheck | null = null;
  let checkError = "";
  const from = sp.from && DAY.test(sp.from) ? sp.from : today.slice(0, 8) + "01";
  const to = sp.to && DAY.test(sp.to) ? sp.to : today;
  const picked = new Set((Array.isArray(sp.types) ? sp.types : sp.types ? [sp.types] : []).filter((t) => ACX_ALL_TYPES.has(t)));
  // the form sends a hidden "0" and, when ticked, a "1"; the first visit sends neither (on by default)
  const onlyNew = sp.only_new === undefined || [sp.only_new].flat().includes("1");
  const campus = typeof sp.campus === "string" ? sp.campus : "";
  if (canExport) {
    const { data, error } = await loose(db).rpc("acx_overview", { p_org: org.id });
    if (error) checkError = friendly(error.message);
    ov = (data ?? null) as AcxOverview | null;
  }
  const offerFees = !!ov && (!ov.books || ov.basic_receipts);
  const typeList = ov ? [...(ov.books ? ACX_BOOK_TYPES : []), ...(offerFees ? [ACX_FEE_TYPE] : [])] : [];
  if (!picked.size) for (const [k] of typeList) picked.add(k);
  if (ov && sp.go === "1") {
    const c = campus === "none" ? 0 : /^\d+$/.test(campus) ? Number(campus) : null;
    const { data, error } = await loose(db).rpc("acx_check", {
      p_org: org.id, p_target: ov.setting.target, p_from: from, p_to: to, p_types: [...picked], p_campus: c, p_only_new: onlyNew,
    });
    if (error) checkError = friendly(error.message);
    else check = data as AcxCheck;
  }
  const target = ov?.setting.target ?? "tally";
  const tName = acxTargetName(target);
  const blocked = !!check && (check.docs === 0 || check.missing.length > 0 || check.docs > check.limit);
  const hidden = (
    <>
      <input type="hidden" name="target" value={target} />
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      {[...picked].map((t) => <input key={t} type="hidden" name="types" value={t} />)}
      <input type="hidden" name="campus" value={campus} />
      <input type="hidden" name="only_new" value={onlyNew ? "1" : "0"} />
    </>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="Export" sub="Send your vouchers to TallyPrime or Zoho Books, or take all your data with you." />
      {canExport && <ExportTabs />}
      {sp.error && <p role="alert" className="rounded-md border border-cx-line bg-cx-card px-3 py-2 text-[13.5px] text-cx-bad">{sp.error}</p>}

      {ov && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Section title={`Export to ${tName}`} desc={`Choose the period and voucher types, check, then download. ${target === "tally" ? "In TallyPrime: Import > Transactions, choose the XML file." : "In Zoho Books: Accountant > Manual Journals > Import Journals, choose the CSV file."} The target and ledger names are set in Ledger mapping.`}>
            <form method="get" action="/export" className="space-y-3">
              <input type="hidden" name="go" value="1" />
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label htmlFor="from" className={labelCls}>From</label><input id="from" name="from" type="date" required defaultValue={from} className={inputCls} /></div>
                <div><label htmlFor="to" className={labelCls}>To</label><input id="to" name="to" type="date" required defaultValue={to} className={inputCls} /></div>
              </div>
              <fieldset>
                <legend className={labelCls}>Voucher types</legend>
                <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
                  {typeList.map(([k, label]) => (
                    <label key={k} className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="types" value={k} defaultChecked={picked.has(k)} />{label}</label>
                  ))}
                </div>
              </fieldset>
              {(ov.campuses.length > 0 || ov.limited) && (
                <div>
                  <label htmlFor="campus" className={labelCls}>Campus</label>
                  <select id="campus" name="campus" defaultValue={campus} className={inputCls}>
                    {!ov.limited && <option value="">All campuses</option>}
                    {ov.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    {!ov.limited && <option value="none">No campus</option>}
                  </select>
                </div>
              )}
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2">
                <input type="hidden" name="only_new" value="0" />
                <input type="checkbox" name="only_new" value="1" defaultChecked={onlyNew} />Only vouchers not yet exported to {tName}
              </label>
              <button className={btnPrimary}>Check</button>
            </form>
          </Section>

          <Section title="Before you download">
            {checkError ? <p role="alert" className="text-[13.5px] text-cx-bad">{checkError}</p>
              : !check ? <p className="text-[13.5px] text-cx-muted">Press Check to see what will go out and whether every account has a {target === "tally" ? "Tally ledger" : "Zoho account"} name.</p>
              : (
                <div className="space-y-3 text-[13.5px] text-cx-text-2">
                  <p><span className="text-[20px] font-semibold text-cx-text tabular-nums">{check.docs.toLocaleString("en-IN")}</span> vouchers, {fmtDate(from)} to {fmtDate(to)}, total debits {amt(check.debit)}.</p>
                  {Object.keys(check.by_type).length > 0 && (
                    <ul className="space-y-0.5">{Object.entries(check.by_type).map(([k, n]) => <li key={k}>{k}: {n.toLocaleString("en-IN")}</li>)}</ul>
                  )}
                  {check.cancels > 0 && <Status tone="warn">{check.cancels} cancelled since the last export: they go out as reversals (number ending -X)</Status>}
                  {check.already > 0 && <p className="text-cx-muted">{check.already} already exported to {tName} {onlyNew ? "are left out" : "go out again (re-export)"}.</p>}
                  {ov.setting.campus_cc && check.no_campus > 0 && <p className="text-cx-muted">{check.no_campus} have no campus, so no cost centre.</p>}
                  {check.docs > check.limit && <p role="alert" className="text-cx-bad">More than {check.limit.toLocaleString("en-IN")} vouchers: choose a shorter period.</p>}
                  {check.missing.length > 0 && (
                    <p role="alert" className="text-cx-bad">Choose the {check.missing.map((m) => FEE_SLOT_LABEL[m] ?? m).join(", ")} in <Link href="/export/mapping" className={linkCls}>Ledger mapping</Link> first.</p>
                  )}
                  {check.unmapped.length > 0 && (
                    <div>
                      <p className="text-cx-bad">{check.unmapped.length} account{check.unmapped.length === 1 ? " has" : "s have"} no {target === "tally" ? "Tally ledger" : "Zoho account"} name:</p>
                      <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto">
                        {check.unmapped.map((u) => <li key={u.id}><span className="tabular-nums text-cx-faint">{u.code}</span> {u.name} <span className="text-cx-muted">({u.entries} entries)</span></li>)}
                      </ul>
                      <p className="mt-1"><Link href="/export/mapping" className={linkCls}>Map them</Link>, or download with our names and import the masters file first.</p>
                    </div>
                  )}
                  {!blocked && (
                    <form method="post" action="/api/export/accounting" className="space-y-2">
                      {hidden}
                      <input type="hidden" name="part" value="vouchers" />
                      {check.unmapped.length > 0 && (
                        <label className="flex items-center gap-2"><input type="checkbox" name="own_names" value="1" required />Use our account names for the ones not mapped</label>
                      )}
                      <button className={btnPrimary}>Download {target === "tally" ? "Tally XML" : "Zoho CSV"}</button>
                      <p className="text-[12.5px] text-cx-muted">Each download is recorded and its vouchers marked as exported. Refresh to see it in the history.</p>
                    </form>
                  )}
                </div>
              )}
          </Section>
        </div>
      )}

      {ov && !ov.limited && (
        <Section title="First-time setup" desc={target === "tally"
          ? "Ledgers for every account with no mapping (under its Tally group), customers and vendors kept as their own ledgers, the fee ledgers, and one cost centre per campus. Import it in TallyPrime (Import > Masters) before the first vouchers file."
          : "A chart of accounts file with every account that has no mapping (and the fee ledgers). Import it in Zoho Books (Chart of Accounts > Import) before the first journals file. Opening balances are entered in Zoho Books itself."}>
          <form method="post" action="/api/export/accounting" className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="target" value={target} />
            <input type="hidden" name="part" value="masters" />
            {target === "tally" && (
              <div><label htmlFor="opening_on" className={labelCls}>With opening balances as on (optional)</label><input id="opening_on" name="opening_on" type="date" className={inputCls} /></div>
            )}
            <button className={btnGhost}>Download {target === "tally" ? "masters XML" : "chart of accounts CSV"}</button>
          </form>
        </Section>
      )}

      {ov && (
        <Section flush title="Earlier exports">
          {ov.history.length ? (
            <Table head={[{ label: "When" }, { label: "To" }, { label: "What" }, { label: "Vouchers", right: true }, { label: "By" }, { label: "File (SHA-256)" }]}>
              {ov.history.map((h) => (
                <tr key={h.id}>
                  <td className={td}>{fmtDate(h.at.slice(0, 10))} <span className="text-[12px] text-cx-faint">{new Date(h.at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}</span></td>
                  <td className={td}>{acxTargetName(h.target)}</td>
                  <td className={td}>
                    {h.kind === "masters" ? "Masters" : `${fmtDate(h.from)} to ${fmtDate(h.to)}`}
                    {h.campus && <span className="text-cx-muted">, {h.campus}</span>}
                    {h.kind === "vouchers" && !h.only_new && <span className="text-cx-muted">, re-export</span>}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{h.docs.toLocaleString("en-IN")}</td>
                  <td className={td}>{h.by ?? ""}</td>
                  <td className={td}><span className="block">{h.file}</span><span className="font-mono text-[11.5px] text-cx-faint" title={h.hash}>{h.hash.slice(0, 16)}</span></td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No exports to Tally or Zoho Books yet.</Empty>}
        </Section>
      )}

      {books && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Section title="Move all books to Tally" desc="A whole financial year: ledgers with opening balances, then vouchers, in TallyPrime's import format, with our account names. Not recorded as exported; for moving books once, not for regular exports. Cancelled vouchers are left out. In Tally import the masters first, then the vouchers.">
            <form action="/api/export/tally" method="get" className="space-y-3">
              <div><label htmlFor="fy" className={labelCls}>Financial year</label><input id="fy" name="fy" defaultValue={fy} pattern="\d{4}-\d{2}" required className={inputCls} /></div>
              <div><label htmlFor="part" className={labelCls}>Contents</label>
                <select id="part" name="part" className={inputCls}>{TALLY_PARTS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
              <button className={btnGhost}>Download</button>
            </form>
          </Section>
          <Section title="All data" desc="Every table of this organisation as one JSON file (or a table at a time as CSV): books, parties, fees, assets, budgets and the audit trail. Passwords, tokens and keys are never included. Only the owner and the finance head can do this, and it is recorded in the audit trail.">
            {isOwner || isHead ? <a href="/api/data-export" className={btnPrimary}>Download everything (JSON)</a> : <p className="text-[13.5px] text-cx-muted">Ask the owner or the finance head.</p>}
          </Section>
        </div>
      )}
      {!books && !ov && <Empty>Exports are for the finance head and accountants.</Empty>}
    </div>
  );
}
