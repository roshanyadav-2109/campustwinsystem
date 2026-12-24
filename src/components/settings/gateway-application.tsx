"use client";
// The institution's details for its public policy pages (about, contact, privacy, terms, refund), and the lines a payment gateway asks
// for in its form. Bank details and PAN are NOT asked or kept: the gateway collects them in its own sign-up.
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useAct } from "@/components/student/records";
import { savePaymentProfile } from "@/app/dashboard/settings/payments/actions";
import { FormGroup, SaveBar, useDraft, Whole } from "./kit";

export type PaymentProfile = {
  legal_name: string | null; entity_type: string | null; registration_no: string | null; gstin: string | null; pan_last4: string | null;
  contact_name: string | null; contact_phone: string | null; contact_email: string | null; address: string | null; expected_monthly: number | null;
  bank_holder: string | null; bank_ifsc: string | null; bank_last4: string | null; admission_refundable: boolean; refund_days: number;
  hostel_rule: string | null; transport_rule: string | null; extra_terms: string | null; grievance_name: string | null;
};
const ENTITY: [string, string][] = [["trust", "Trust"], ["society", "Society"], ["section8", "Section 8 company"], ["company", "Private / public company"], ["government", "Government / aided"], ["partnership", "Partnership"], ["proprietor", "Proprietorship"], ["other", "Other"]];

export function PolicyDetails({ profile: p, school, act }: { profile: PaymentProfile | null; school: string; act: ReturnType<typeof useAct> }) {
  const draft = useDraft({
    legal_name: p?.legal_name ?? "", entity_type: p?.entity_type ?? "", registration_no: p?.registration_no ?? "", gstin: p?.gstin ?? "",
    contact_name: p?.contact_name ?? "", contact_phone: p?.contact_phone ?? "", contact_email: p?.contact_email ?? "", address: p?.address ?? "",
    admission_refundable: p?.admission_refundable ?? false, refund_days: String(p?.refund_days ?? 15),
    hostel_rule: p?.hostel_rule ?? "", transport_rule: p?.transport_rule ?? "", extra_terms: p?.extra_terms ?? "", grievance_name: p?.grievance_name ?? "",
  });
  const f = draft.value;
  type Text = Exclude<keyof typeof f, "admission_refundable">;
  const text = (k: Text, label: string, more: { hint?: string; placeholder?: string; type?: string; numeric?: boolean; long?: boolean } = {}) => {
    const common = { id: `pp-${k}`, value: f[k], placeholder: more.placeholder, onChange: (e: { target: { value: string } }) => draft.set({ ...f, [k]: e.target.value }) };
    return <Field label={label} htmlFor={`pp-${k}`} hint={more.hint}>{more.long ? <Textarea rows={3} {...common} /> : <Input type={more.type} inputMode={more.numeric ? "numeric" : undefined} {...common} />}</Field>;
  };
  return (
    <>
      <p className="mb-7 max-w-[720px] text-[14px]">These go on your public pages: about, contact, privacy, terms and refund. A gateway asks to see them. Give your bank account and PAN only to the gateway itself.</p>
      <FormGroup title="The institution">
        {text("legal_name", "Registered name", { hint: `Such as the trust or society that runs ${school || "the institution"}.` })}
        <Field label="Kind of organisation" htmlFor="pp-et"><Select id="pp-et" value={f.entity_type} onChange={(e) => draft.set({ ...f, entity_type: e.target.value })}><option value="">Choose</option>{ENTITY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        {text("registration_no", "Registration number")}
        {text("gstin", "GSTIN", { hint: "Only if you are registered for GST." })}
      </FormGroup>
      <FormGroup title="Contact">
        {text("contact_name", "Contact person")}
        {text("contact_phone", "Phone", { type: "tel" })}
        {text("contact_email", "Email", { type: "email" })}
        {text("grievance_name", "Person for complaints", { hint: "Complaints about payments go to them." })}
        <Whole>{text("address", "Registered address", { long: true })}</Whole>
      </FormGroup>
      <FormGroup title="Refunds">
        <Field label="Admission or registration fee" htmlFor="pp-ar"><Select id="pp-ar" value={f.admission_refundable ? "yes" : "no"} onChange={(e) => draft.set({ ...f, admission_refundable: e.target.value === "yes" })}><option value="no">Not given back</option><option value="yes">Given back</option></Select></Field>
        {text("refund_days", "Days until a refund arrives", { numeric: true })}
        {text("hostel_rule", "Hostel fees", { placeholder: "Refunded for the months not stayed" })}
        {text("transport_rule", "Transport fees", { placeholder: "Refunded for the months not used" })}
        <Whole>{text("extra_terms", "Anything else for the terms", { long: true })}</Whole>
      </FormGroup>
      <SaveBar changed={draft.changed} act={act} onUndo={draft.undo} onSave={() => act.run(() => savePaymentProfile(f), draft.keep, "Saved")} />
    </>
  );
}

/** What a gateway's own form asks for, each line with Copy. */
export function ForTheGateway({ legalName, site, school }: { legalName: string; site: string; school: { name: string; higherEd: boolean } }) {
  const [copied, setCopied] = useState<string | null>(null);
  const page = (p: string) => `${site}/policies/${p}`;
  const lines: [string, string][] = [
    ["Business name", legalName], ["Brand name", school.name], ["Business category", school.higherEd ? "Education: colleges and universities" : "Education: schools"], ["Website", site],
    ["About us", page("about")], ["Contact us", page("contact")], ["Privacy policy", page("privacy")], ["Terms and conditions", page("terms")], ["Refund and cancellation policy", page("refund")], ["Shipping or delivery policy", page("delivery")],
    ["Webhook address, for Razorpay", `${site}/api/payments/webhook/razorpay`],
  ];
  return (
    <div className="lg:max-w-[900px]">
      <table className="kc-table w-full text-left" aria-label="What the gateway's form asks for">
        <thead><tr><th scope="col" style={{ width: "32%" }}>The form asks for</th><th scope="col">Write this</th><th className="w-28"><span className="sr-only">Copy</span></th></tr></thead>
        <tbody>{lines.map(([label, value]) => (
          <tr key={label}><th scope="row">{label}</th><td className="[overflow-wrap:anywhere]">{value || "Fill in the registered name under Policy pages"}</td>
            <td>{value && <Btn kind="quiet" size={28} onClick={() => { navigator.clipboard?.writeText(value).then(() => setCopied(label)).catch(() => {}); }}>{copied === label ? "Copied" : "Copy"}</Btn>}</td></tr>
        ))}</tbody>
      </table>
      <p className="mt-5 max-w-[720px]">The gateway also asks for papers: PAN card, registration certificate, cancelled cheque or bank statement, and the ID of the person who signs. Upload them on the gateway&apos;s own site. CampusTwin keeps none.</p>
    </div>
  );
}
