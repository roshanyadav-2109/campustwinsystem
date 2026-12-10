import { redirect } from "next/navigation";
import { requireFeature } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly, ROOT_LABEL } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ExportTabs } from "../export-tabs";
import { NamesField } from "../names-upload";
import { saveExportSettings, saveLedgerMap, acceptSuggestions, saveTheirNames } from "../actions";
import { ACX_TARGETS, acxTargetName, type AcxOverview } from "@/lib/acx";

export const metadata = { title: "Ledger mapping" };

// Settings > Accounting export (0947): where the vouchers go (TallyPrime or Zoho Books), our accounts and campuses to their
// ledger / account / cost centre names, and for Finance Basic the ledgers fee receipts go to. Accountant or finance head;
// changes need someone who sees every campus (the database checks).
export default async function LedgerMapping() {
  const ctx = await requireFeature("fees");
  if (ctx.role !== "admin" && ctx.role !== "accountant") redirect("/export");
  const { data, error } = await loose(ctx.db).rpc("acx_overview", { p_org: ctx.org.id });
  const ov = data as AcxOverview | null;
  if (error || !ov) return <div><PageHeader title="Export" /><ExportTabs /><p role="alert" className="text-[13.5px] text-cx-bad">{friendly(error?.message)}</p></div>;
  const s = ov.setting;
  const t = s.target;
  const tName = acxTargetName(t);
  const edit = ov.can_edit && !ctx.readOnly;
  const word = t === "tally" ? "Tally ledger" : "Zoho account";
  const used = ov.accounts.filter((a) => a.used);
  const unused = ov.accounts.filter((a) => !a.used);
  const nSuggest = ov.accounts.filter((a) => !a[t] && a.suggest).length;
  const mapped = ov.accounts.filter((a) => a[t]).length;

  const row = (a: AcxOverview["accounts"][number]) => (
    <tr key={a.id}>
      <td className={td}><span className="tabular-nums text-cx-faint">{a.code}</span> <span className="text-cx-text">{a.name}</span></td>
      <td className={td}>{ROOT_LABEL[a.root] ?? a.root}</td>
      <td className={td}>
        {edit
          ? <input name={`a:${a.id}`} aria-label={`${word} for ${a.name}`} defaultValue={a[t] ?? ""} placeholder={a.suggest ? `Suggested: ${a.suggest}` : a.name} maxLength={100} className={`${inputBase} w-full min-w-[220px]`} />
          : (a[t] ?? <span className="text-cx-faint">{a.name} (our name)</span>)}
      </td>
    </tr>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="Export" sub={`Settings > Accounting export: where your vouchers go and what they are called there. ${ov.limited ? "You see your campuses only; someone who sees every campus changes these." : ""}`} />
      <ExportTabs />

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Where the vouchers go">
          <ActionForm action={saveExportSettings} className="space-y-3">
            <fieldset disabled={!edit} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="target" className={labelCls}>Accounting software</label>
                  <select id="target" name="target" defaultValue={t} required className={inputCls}>{ACX_TARGETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                </div>
                <div>
                  <label htmlFor="company" className={labelCls}>Tally company name (optional)</label>
                  <input id="company" name="company" defaultValue={s.company ?? ""} maxLength={200} placeholder="Exactly as in TallyPrime" className={inputCls} />
                </div>
              </div>
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="campus_cc" defaultChecked={s.campus_cc} />Send the campus as a cost centre (Tally) or reporting tag (Zoho) on income and expense</label>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label htmlFor="cc_category" className={labelCls}>Tally cost category</label><input id="cc_category" name="cc_category" defaultValue={s.cc_category} maxLength={100} className={inputCls} /></div>
                <div><label htmlFor="zoho_tag" className={labelCls}>Zoho reporting tag</label><input id="zoho_tag" name="zoho_tag" defaultValue={s.zoho_tag} maxLength={60} className={inputCls} /></div>
              </div>
              <div>
                <label htmlFor="zoho_status" className={labelCls}>Zoho journals arrive as</label>
                <select id="zoho_status" name="zoho_status" defaultValue={s.zoho_status} className={inputCls}><option value="draft">Draft (you publish them in Zoho)</option><option value="published">Published</option></select>
              </div>
              {ov.books && (
                <>
                  <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="debtors_by_party" defaultChecked={s.debtors_by_party} />Students and customers as their own Tally ledgers (under Sundry Debtors)</label>
                  <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="creditors_by_party" defaultChecked={s.creditors_by_party} />Vendors as their own Tally ledgers (under Sundry Creditors)</label>
                  <p className="text-[12.5px] text-cx-muted">When off, their entries go to the receivable or payable ledger mapped below, with the name in the narration. Zoho always gets the contact name on these lines.</p>
                </>
              )}
              {(!ov.books || ov.basic_receipts) && (
                <div className="space-y-3 rounded-md border border-cx-line p-3">
                  <p className="text-[13px] text-cx-text-2">Fee receipts with no voucher {ov.books ? "(taken before the books started)" : "(your books are off)"} go out as Receipt vouchers to these {tName} names; refunds as Payments.</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div><label htmlFor="fee_bank_ledger" className={labelCls}>Bank ledger</label><input id="fee_bank_ledger" name="fee_bank_ledger" required={!ov.books} defaultValue={s.fee_bank_ledger ?? ""} maxLength={100} placeholder="HDFC Bank" className={inputCls} /></div>
                    <div><label htmlFor="fee_cash_ledger" className={labelCls}>Cash ledger</label><input id="fee_cash_ledger" name="fee_cash_ledger" required={!ov.books} defaultValue={s.fee_cash_ledger ?? ""} maxLength={100} placeholder="Cash" className={inputCls} /></div>
                    <div><label htmlFor="fee_income_ledger" className={labelCls}>Fee income ledger</label><input id="fee_income_ledger" name="fee_income_ledger" required={!ov.books} defaultValue={s.fee_income_ledger ?? ""} maxLength={100} placeholder="Fees Received" className={inputCls} /></div>
                    <div><label htmlFor="fee_refund_ledger" className={labelCls}>Refund ledger (optional)</label><input id="fee_refund_ledger" name="fee_refund_ledger" defaultValue={s.fee_refund_ledger ?? ""} maxLength={100} placeholder="Same as fee income" className={inputCls} /></div>
                  </div>
                </div>
              )}
            </fieldset>
            {edit && <Submit className={btnPrimary} pending="Saving">Save</Submit>}
          </ActionForm>
        </Section>

        {ov.books && (
          <Section title={`Your ${tName} names`} desc={`Give the names of the ledgers already in ${tName} (${ov.names[t]} kept). They are used only to suggest a match for each account below; nothing is sent anywhere.`}>
            {edit ? (
              <ActionForm action={saveTheirNames} reset className="space-y-3">
                <input type="hidden" name="target" value={t} />
                <NamesField targetName={tName} />
                <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="add" />Add to the names already kept (otherwise they are replaced)</label>
                <Submit className={btnGhost} pending="Saving">Save names</Submit>
              </ActionForm>
            ) : <p className="text-[13.5px] text-cx-muted">{ov.names[t]} names kept.</p>}
          </Section>
        )}
      </div>

      {ov.books && (
        <Section flush title={`Accounts to ${word}s`} desc={`${mapped} of ${ov.accounts.length} mapped. An account left empty goes out under our name (the masters file on the Export tab creates it). Mapping is kept separately for TallyPrime and Zoho Books.`}
>
          {edit && nSuggest > 0 && (
            <ActionForm action={acceptSuggestions} className="flex flex-wrap items-center gap-3 border-b border-cx-line px-5 py-3">
              <input type="hidden" name="target" value={t} />
              <span className="text-[13.5px] text-cx-text-2">{nSuggest} account{nSuggest === 1 ? " has" : "s have"} a suggested name (shown in the empty boxes).</span>
              <Submit className={btnGhost} pending="Mapping">Use the suggestions</Submit>
            </ActionForm>
          )}
          {ov.accounts.length ? (
            <ActionForm action={saveLedgerMap}>
              <input type="hidden" name="target" value={t} />
              <Table head={[{ label: "Our account" }, { label: "Type" }, { label: `${word} name` }]}>
                {used.map(row)}
                {unused.length > 0 && <tr><td colSpan={3} className={`${td} text-[12.5px] text-cx-muted`}>Not used in any voucher yet</td></tr>}
                {unused.map(row)}
              </Table>
              {edit && <div className="border-t border-cx-line px-5 py-3"><Submit className={btnPrimary} pending="Saving">Save mapping</Submit></div>}
            </ActionForm>
          ) : <Empty>No accounts yet.</Empty>}
        </Section>
      )}

      {ov.campuses.length > 0 && (
        <Section flush title={t === "tally" ? "Campuses to Tally cost centres" : "Campuses to Zoho reporting tag options"} desc={s.campus_cc ? "Empty = the campus name." : "Switch on \"Send the campus\" above to use these."}>
          <ActionForm action={saveLedgerMap}>
            <input type="hidden" name="target" value={t} />
            <Table head={[{ label: "Campus" }, { label: t === "tally" ? "Cost centre" : "Tag option" }]}>
              {ov.campuses.map((c) => (
                <tr key={c.id}>
                  <td className={td}>{c.name}</td>
                  <td className={td}>{edit ? <input name={`c:${c.id}`} aria-label={`Name for ${c.name}`} defaultValue={c[t] ?? ""} placeholder={c.name} maxLength={100} className={`${inputBase} w-full min-w-[220px]`} /> : (c[t] ?? c.name)}</td>
                </tr>
              ))}
            </Table>
            {edit && <div className="border-t border-cx-line px-5 py-3"><Submit className={btnPrimary} pending="Saving">Save campuses</Submit></div>}
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
