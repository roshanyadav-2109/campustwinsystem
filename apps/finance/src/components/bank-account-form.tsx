"use client";
import { useEffect, useRef, useState } from "react";
import { ActionForm, Submit } from "@/components/action-form";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { INDIAN_BANKS, SHORT } from "@/lib/bank/names";
import { saveBankLedger } from "@/app/(app)/bank/actions";

const TOP = 12;

// The fields alone, for a form that posts them with something else (books set-up, where they are optional).
export function BankFields({ id, optional, hint }: { id: string; optional?: boolean; hint?: string }) {
  const sel = useRef<HTMLSelectElement>(null);
  const [bank, setBank] = useState("");
  const [ifsc, setIfsc] = useState("");
  const pick = (name: string) => {
    const s = sel.current;
    if (!s) return;
    s.value = name;
    s.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const req = !optional;   // the red asterisk comes from the stylesheet
  // React clears the form after saving: the chip and the warning go with it
  useEffect(() => {
    const form = sel.current?.form;
    const clear = () => { setBank(""); setIfsc(""); };
    form?.addEventListener("reset", clear);
    return () => form?.removeEventListener("reset", clear);
  }, []);
  const code = ifsc.toUpperCase().replace(/\s/g, "");
  return (
    <div className="grid gap-3">
      <div>
        <label className={labelCls} htmlFor={`${id}-bank`}>Bank</label>
        <select ref={sel} id={`${id}-bank`} name="bank" required={req} defaultValue="" onChange={(e) => setBank(e.target.value)} className={inputCls}>
          <option value="">Choose the bank</option>
          {INDIAN_BANKS.map(([n]) => <option key={n} value={n}>{n}</option>)}
        </select>
        {hint && <p className="mt-1 text-[12.5px] leading-5 text-cx-muted">{hint}</p>}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {INDIAN_BANKS.slice(0, TOP).map(([n]) => (
            <button key={n} type="button" aria-pressed={bank === n} onClick={() => pick(n)}
              className={`rounded-full border px-2.5 py-1 text-[12.5px] ${bank === n ? "border-cx-text bg-cx-raised font-medium text-cx-text" : "border-cx-line text-cx-text-2 hover:bg-cx-raised"}`}>{SHORT[n] ?? n}</button>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={labelCls} htmlFor={`${id}-kind`}>Account type</label>
          <select id={`${id}-kind`} name="kind" required={req} defaultValue="current" className={inputCls}><option value="current">Current</option><option value="savings">Savings</option></select></div>
        <div><label className={labelCls} htmlFor={`${id}-last4`}>Last 4 digits of the account number</label>
          <input id={`${id}-last4`} name="last4" required={req} inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" title="4 digits" className={inputCls} /></div>
      </div>
      <div><label className={labelCls} htmlFor={`${id}-ifsc`}>IFSC (optional)</label>
        <input id={`${id}-ifsc`} name="ifsc" maxLength={11} autoComplete="off" pattern="[A-Za-z]{4}0[A-Za-z0-9]{6}" title="4 letters, 0, then 6 letters or digits"
          className={`${inputCls} uppercase`}
          onChange={(e) => {
            setIfsc(e.target.value);
            const hit = INDIAN_BANKS.find(([, p]) => p === e.target.value.slice(0, 4).toUpperCase());
            if (hit && hit[0] !== bank) pick(hit[0]);
          }} />
        {code.length === 11 && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code) && <p className="mt-1 text-[12.5px] text-cx-bad">IFSC looks like HDFC0000123: 4 letters, 0, then 6 letters or digits.</p>}
      </div>
    </div>
  );
}

export function BankAccountForm({ id, account, gateway, hint, submit = "Add bank account" }: { id: string; account?: number; gateway?: number; hint?: string; submit?: string }) {
  return (
    <ActionForm action={saveBankLedger} className="grid gap-3">
      {account != null && <input type="hidden" name="account_id" value={account} />}
      {gateway != null && <input type="hidden" name="gateway_id" value={gateway} />}
      <BankFields id={id} hint={hint} />
      <div><Submit className={btnPrimary} pending="Saving">{submit}</Submit></div>
    </ActionForm>
  );
}

// Shown while the chart still says "Main bank account".
export function NameBankPrompt({ account }: { account: number }) {
  return (
    <details className="mb-4">
      <summary className="inline-flex h-9 cursor-pointer list-none items-center rounded-[10px] border border-cx-line-strong bg-cx-card px-3.5 text-[13px] font-medium text-cx-text hover:bg-cx-raised">Name your bank account</summary>
      <div className="mt-3 max-w-[560px]"><BankAccountForm id="name-bank" account={account} submit="Save" /></div>
    </details>
  );
}
