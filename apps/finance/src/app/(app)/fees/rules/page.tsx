import { feeCtx, campusCatalog, siblingAllowed, ruleValue } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addConcessionRule, addFineRule, runFines, saveFeeSettings, applyAutoConcessions } from "../actions";
import { setNightlyFines } from "../extras-actions";

export const metadata = { title: "Concessions, fines and receipts" };

export default async function Rules() {
  const { db, org, fs, caps, books, basic } = await feeCtx("setup");
  const l = loose(db);
  const [conc, fines, heads, cash, campuses] = await Promise.all([
    l.from("concession_rule").select("id, name, kind, pct, flat, per_year, head_ids, auto_rule, active, approval_needed, head:fee_head!concession_rule_org_id_head_id_fkey(name)").eq("org_id", org.id).order("name"),
    l.from("fine_rule").select("id, name, mode, amount, grace_days, cap, head:fee_head!fine_rule_org_id_head_id_fkey(name)").eq("org_id", org.id).order("name"),
    l.from("fee_head").select("id, name, kind").eq("org_id", org.id).eq("active", true).order("name"),
    db.from("account").select("id, code, name, account_type").eq("org_id", org.id).eq("is_group", false).eq("active", true).in("account_type", ["bank", "cash"]).order("code"),
    campusCatalog(org.id),
  ]);
  const sibling = siblingAllowed(campuses);
  const hs = (heads.data ?? []) as { id: number; name: string; kind: string }[];
  const cr = (conc.data ?? []) as { id: number; name: string; kind: string; pct: number | null; flat: number | null; per_year: number | null; head_ids: number[] | null;
    auto_rule: string | null; active: boolean; approval_needed: boolean; head: { name: string } | null }[];
  const headName = new Map(hs.map((h) => [h.id, h.name]));
  const headsOf = (r: (typeof cr)[number]) => r.head?.name ?? (r.head_ids ?? []).map((x) => headName.get(x) ?? "").filter(Boolean).join(", ");
  const AUTO: Record<string, string> = { sibling: "Second child or later", staff_ward: "Ward of a staff member" };
  const fr = (fines.data ?? []) as { id: number; name: string; mode: string; amount: number; grace_days: number; cap: number | null; head: { name: string } | null }[];
  return (
    <div>
      <PageHeader title="Concessions, fines and receipts" sub="Rules applied when fees are billed and when fines are charged" />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Concession rules" desc="Give a rule to a student from their page, or let it be given automatically. With no head ticked it covers every fee head except deposits. A yearly amount is spread over the instalments.">
          {cr.length ? (
            <Table head={[{ label: "Rule" }, { label: "Value" }, { label: "Given" }, { label: "Approval" }]}>
              {cr.map((r) => <tr key={r.id}><td className={td}>{r.name}{r.active ? "" : " (off)"}</td><td className={td}>{ruleValue(r, headsOf(r))}</td>
                <td className={td}>{r.auto_rule ? `Automatically: ${AUTO[r.auto_rule] ?? r.auto_rule}` : "By the office"}</td><td className={td}>{r.auto_rule ? "" : r.approval_needed ? "Needed" : "Not needed"}</td></tr>)}
            </Table>
          ) : <Empty>No concession rules yet.</Empty>}
          {cr.some((r) => r.auto_rule && r.active) && (
            <ActionForm action={applyAutoConcessions} className="mt-3"><Submit className={btnGhost} pending="Giving">Give automatic concessions now</Submit></ActionForm>
          )}
          <ActionForm action={addConcessionRule} reset className="mt-4 grid gap-3 sm:grid-cols-2">
            <div><label className={labelCls} htmlFor="c-name">Name</label><input id="c-name" name="name" className={inputCls} placeholder={sibling ? "Sibling discount" : "Merit concession"} required /></div>
            <div><label className={labelCls} htmlFor="c-kind">Kind</label>
              <select required id="c-kind" name="kind" className={inputCls}>{sibling && <option value="sibling">Sibling</option>}<option value="staff_ward">Staff ward</option><option value="scholarship">Scholarship</option><option value="merit">Merit</option><option value="other">Other</option></select></div>
            <div><label className={labelCls} htmlFor="c-how">Counted as</label>
              <select required id="c-how" name="how" className={inputCls}><option value="pct">Percent of the fee</option><option value="per_year">Amount a year</option><option value="flat">Amount off each instalment</option></select></div>
            <div><label className={labelCls} htmlFor="c-val">Value</label><input id="c-val" name="value" inputMode="decimal" className={inputCls} placeholder="10" required /></div>
            <fieldset className="sm:col-span-2"><legend className={labelCls}>Heads (none ticked: every fee head; a flat amount needs at least one)</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">{hs.filter((h) => h.kind === "fee" || h.kind === "deposit").map((h) => (
                <label key={h.id} className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="head" value={h.id} />{h.name}</label>))}</div>
            </fieldset>
            <div><label className={labelCls} htmlFor="c-auto">Given</label>
              <select id="c-auto" name="auto_rule" className={inputCls}><option value="">By the office, student by student</option>{sibling && <option value="sibling">Automatically to the second child or later</option>}<option value="staff_ward">Automatically to wards of staff</option></select></div>
            <label className="flex items-end gap-2 pb-2 text-[13px] text-cx-text-2"><input type="checkbox" name="approval_needed" defaultChecked /> Needs a second person&apos;s approval (when given by the office)</label>
            <div><Submit className={btnPrimary} pending="Adding">Add rule</Submit></div>
          </ActionForm>
        </Section>
        <Section title="Fine rules" desc="A flat fine is charged once per overdue bill; a per-day fine grows with the days late (after the grace days), up to the cap. Nobody is charged twice for the same days.">
          {fr.length ? (
            <Table head={[{ label: "Rule" }, { label: "How" }, { label: "Charge" }]}>
              {fr.map((r) => (
                <tr key={r.id}><td className={td}>{r.name}</td>
                  <td className={td}>{r.mode === "flat" ? `${amt(r.amount)} once` : `${amt(r.amount)} a day${r.cap ? `, up to ${amt(r.cap)}` : ""}`}, {r.grace_days} grace days, head {r.head?.name}</td>
                  <td className={td}>
                    <ActionForm action={runFines} className="flex items-center gap-2">
                      <input type="hidden" name="rule_id" value={r.id} />
                      <input type="date" name="as_of" defaultValue={todayIST()} aria-label="Charge up to" className={`${inputCls} w-36`} />
                      <Submit className={btnPrimary} pending="Charging">Charge fines</Submit>
                    </ActionForm>
                  </td></tr>
              ))}
            </Table>
          ) : <Empty>No fine rules yet. First add a fee head of kind Fine under Fee heads and structures.</Empty>}
          {fs && (
            <ActionForm action={setNightlyFines} className="mt-3 flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-[13px] text-cx-text-2">
                <input type="checkbox" name="on" defaultChecked={fs.fines_nightly ?? basic} /> Charge fines by themselves every night at 2 am
              </label>
              <Submit className={btnGhost} pending="Saving">Save</Submit>
            </ActionForm>
          )}
          <ActionForm action={addFineRule} reset className="mt-4 grid gap-3 sm:grid-cols-2">
            <div><label className={labelCls} htmlFor="f-name">Name</label><input id="f-name" name="name" className={inputCls} placeholder="Late fee" required /></div>
            <div><label className={labelCls} htmlFor="f-head">Fine head</label><select id="f-head" name="head_id" className={inputCls} required><option value="">Choose</option>{hs.filter((h) => h.kind === "fine").map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="f-mode">Charged</label><select required id="f-mode" name="mode" className={inputCls}><option value="flat">Flat, once</option><option value="per_day">Per day late</option></select></div>
            <div><label className={labelCls} htmlFor="f-amt">Amount</label><input id="f-amt" name="amount" inputMode="decimal" className={inputCls} required /></div>
            <div><label className={labelCls} htmlFor="f-grace">Grace days</label><input id="f-grace" name="grace_days" inputMode="numeric" className={inputCls} defaultValue="0" /></div>
            <div><label className={labelCls} htmlFor="f-cap">Cap (per-day only)</label><input id="f-cap" name="cap" inputMode="decimal" className={inputCls} /></div>
            <div><Submit className={btnPrimary} pending="Adding">Add rule</Submit></div>
          </ActionForm>
        </Section>
      </div>
      {fs && caps.setup && (
        <div className="mt-4">
          <Section title="Receipt settings" desc="Printed on every fee receipt. Add your registration lines (for example 12A and 80G) if they apply.">
            <ActionForm action={saveFeeSettings} className="grid gap-3 sm:grid-cols-2">
              <div><label className={labelCls} htmlFor="rs-title">Receipt title</label><input id="rs-title" name="receipt_title" defaultValue={fs.receipt_title ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="rs-reg">Registration lines</label><input id="rs-reg" name="reg_text" defaultValue={fs.reg_text ?? ""} className={inputCls} placeholder="12A reg. no ..., 80G reg. no ..." /></div>
              <div className="sm:col-span-2"><label className={labelCls} htmlFor="rs-foot">Footer</label><input id="rs-foot" name="receipt_footer" defaultValue={fs.receipt_footer ?? ""} className={inputCls} placeholder="Fees once paid are not refundable except as per rules." /></div>
              {books && <div><label className={labelCls} htmlFor="rs-cash">Default cash account</label><select id="rs-cash" name="default_cash_account" defaultValue={fs.default_cash_account ?? ""} className={inputCls}><option value="">None</option>{(cash.data ?? []).filter((a) => a.account_type === "cash").map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>}
              {books && <div><label className={labelCls} htmlFor="rs-bank">Default bank account</label><select id="rs-bank" name="default_bank_account" defaultValue={fs.default_bank_account ?? ""} className={inputCls}><option value="">None</option>{(cash.data ?? []).filter((a) => a.account_type === "bank").map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>}
              <div><Submit className={btnPrimary} pending="Saving">Save</Submit></div>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
