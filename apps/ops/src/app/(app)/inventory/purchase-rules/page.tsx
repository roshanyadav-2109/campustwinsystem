import { purCtx, PUR_TABS, ALL_LEVELS } from "@/lib/purchase/data";
import { SectionTabs, money } from "@/lib/library/ui";
import { PageHeader, Section, inputCls, labelCls } from "@/components/ui";
import { SlabsForm, CallForm } from "@/lib/purchase/forms";

export const metadata = { title: "Approval rules" };

const EDITION = { school: "a school", college: "a college", university: "a university" };

// Approval slabs (who approves a purchase of each size, in order) and the quotation rule. Until the institution saves its own,
// the standard for its kind is shown and used; titles are the institution's own position titles.
export default async function PurchaseRules() {
  const { levels, title, access, canWrite } = await purCtx();
  const can = access.settings && canWrite;
  const usable = ALL_LEVELS.filter((l) => (levels.edition === "school" ? !["dean", "registrar"].includes(l) : true));
  const titles = Object.fromEntries(ALL_LEVELS.map((l) => [l, title(l)]));
  return (
    <>
      <PageHeader title="Approval rules" sub={`Who approves a purchase of each size. ${levels.ownSlabs ? "These are your own rules." : `Nothing saved yet: the standard for ${EDITION[levels.edition]} is in use and shown here.`}`} />
      <SectionTabs items={PUR_TABS} at="/inventory/purchase-rules" qs="" />
      <div className="grid gap-4">
        <Section title="Approval" desc={levels.approvalsOn ? "On: a request goes through the approvers below before the store can order." : "Off: a sent request goes straight to the store. Switch it on to choose how many approvers, by amount."}>
          {can ? (
            <CallForm fn="pur_approvals_set" ok={levels.approvalsOn ? "Approval switched off." : "Approval switched on."} submit={levels.approvalsOn ? "Switch approval off" : "Switch approval on"} kind={levels.approvalsOn ? undefined : "primary"} className="flex">
              <input type="hidden" name="a_p_on" value={levels.approvalsOn ? "false" : "true"} />
            </CallForm>
          ) : (
            <p className="text-[13.5px] text-cx-text-2">{levels.approvalsOn ? "Approval is on." : "Approval is off."}</p>
          )}
        </Section>
        {levels.approvalsOn && <Section title="Approval by amount" desc="A level nobody holds here is skipped when a request is sent, and so is a level the person raising it holds. Rejection always needs a reason.">
          {can ? (
            <SlabsForm init={levels.slabs.map((s) => ({ upTo: s.up_to == null ? "" : String(s.up_to), chain: s.chain }))} levels={[...usable]} titles={titles} />
          ) : (
            <ol className="grid gap-2 text-[13.5px]">
              {levels.slabs.map((s, i) => <li key={i} className="text-cx-text-2"><span className="font-medium text-cx-text">{s.up_to == null ? "Above that" : `Up to ${money(s.up_to)}`}</span>: {s.chain.map((c) => title(c)).join(", then ")}</li>)}
            </ol>
          )}
        </Section>}
        <Section title="Quotations and orders" desc="Above the amount, the quotations asked for must be taken, or the reason written when one is chosen anyway.">
          {can ? (
            <CallForm fn="pur_setting_save" ok="Rules saved." submit="Save" kind="primary" className="grid gap-3 sm:grid-cols-4">
              <div><label className={labelCls} htmlFor="ru-a">Quotations needed above (₹)</label><input id="ru-a" name="a_p_quote_above" required inputMode="decimal" defaultValue={levels.rules.quote_above} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="ru-m">How many</label><input id="ru-m" name="a_p_quote_min" required inputMode="numeric" defaultValue={levels.rules.quote_min} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="ru-o">An order may exceed the estimate by (%)</label><input id="ru-o" name="a_p_overrun" required inputMode="decimal" defaultValue={levels.rules.overrun_pct} className={inputCls} /></div>
            </CallForm>
          ) : (
            <p className="text-[13.5px] text-cx-text-2">Above {money(levels.rules.quote_above)}: {levels.rules.quote_min} quotations. An order may exceed the approved estimate by {levels.rules.overrun_pct} percent.</p>
          )}
        </Section>
      </div>
    </>
  );
}
