import { ActionForm, Submit } from "@/components/action-form";
import { RequireWhen } from "@/components/remember";
import { Section, inputCls, labelCls, btnGhost } from "@/components/ui";
import { saveVoucherOptions } from "@/app/(app)/depth-actions";
import { amt } from "@/lib/format";

// Memo or optional, reversal date (journals) and currency (invoices, bills, receipts, payments) for a draft.
export type FxDoc = { voucher_id: number; number: string; currency: string; fc_open: string };
export function VoucherOptions({ v, docs, matched }: {
  v: { id: number; kind: string; book_mode: string; reverse_on: string | null; currency: string; fx_rate: string | number; fc_amount: string | number | null };
  docs: FxDoc[]; matched: Record<number, string>;
}) {
  const money = v.kind === "receipt" || v.kind === "payment";
  const canFx = ["sales_invoice", "purchase_bill", "receipt", "payment"].includes(v.kind);
  const foreign = v.currency !== "INR";
  return (
    <Section title="Voucher options" desc="Keep it as a memo or optional entry, set a reversal date, or use another currency.">
      <ActionForm action={saveVoucherOptions} className="space-y-3">
        <input type="hidden" name="id" value={v.id} />
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="mode" className={labelCls}>Kept as</label>
            <select required id="mode" name="mode" defaultValue={v.book_mode} className={inputCls}>
              <option value="regular">Regular (can be posted)</option><option value="memo">Memo (not in the books)</option><option value="optional">Optional (not in the books yet)</option>
            </select>
          </div>
          {v.kind === "journal" && (
            <div><label htmlFor="reverse_on" className={labelCls}>Reverse on (optional)</label><input id="reverse_on" name="reverse_on" type="date" defaultValue={v.reverse_on ?? ""} className={inputCls} /></div>
          )}
          {canFx && (
            <>
              <div><label htmlFor="currency" className={labelCls}>Currency</label><input id="currency" name="currency" maxLength={3} defaultValue={v.currency} className={`${inputCls} uppercase`} /></div>
              <RequireWhen field="currency" unless={["INR"]}><label htmlFor="rate" className={labelCls}>Rupees for one unit</label><input id="rate" name="rate" data-req type="number" step="0.000001" min="0" defaultValue={foreign ? Number(v.fx_rate) : ""} placeholder="when not INR" className={inputCls} /></RequireWhen>
              {money && <div><label htmlFor="fc_amount" className={labelCls}>Amount in that currency</label><input id="fc_amount" name="fc_amount" inputMode="decimal" defaultValue={v.fc_amount ?? ""} className={inputCls} /></div>}
            </>
          )}
        </div>
        {money && foreign && (
          <div>
            <input type="hidden" name="has_docs" value="1" />
            <p className={labelCls}>Matched to ({v.currency} amounts)</p>
            {docs.length ? (
              <ul className="space-y-1.5">
                {docs.map((d) => (
                  <li key={d.voucher_id} className="flex items-center justify-between gap-3 text-[13.5px] text-cx-text-2">
                    <span>{d.number} <span className="text-cx-muted">({d.currency} {amt(d.fc_open)} open)</span></span>
                    <input name={`fc_${d.voucher_id}`} inputMode="decimal" defaultValue={matched[d.voucher_id] ?? ""} aria-label={`Amount against ${d.number}`} className={`${inputCls} !w-32`} />
                  </li>
                ))}
              </ul>
            ) : <p className="text-[13px] text-cx-muted">No open {v.currency} {v.kind === "receipt" ? "invoice" : "bill"} for this party.</p>}
          </div>
        )}
        {canFx && !foreign && money && <p className="text-[12px] text-cx-faint">Choose the currency and rate, save, and the open documents in that currency appear here to match.</p>}
        <Submit className={btnGhost}>Save options</Submit>
      </ActionForm>
    </Section>
  );
}
