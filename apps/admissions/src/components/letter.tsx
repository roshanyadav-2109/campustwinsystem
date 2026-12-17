import { PrintButton } from "@/components/print-button";
import { QUOTA, SEAT_CAT } from "@/lib/selection";
import { fmtDate } from "@/lib/format";

export type LetterData = {
  institution: string; address: string | null; offerNo: string; date: string; applicant: string; appNo: string; dob: string | null; programme: string; campus: string | null;
  quota: string; seatCategory: string; expiresOn: string; admitBy: string | null; fee: number; scholarship: string | null; concession: number | null; note: string | null;
  terms: string | null; signatory: string | null; portalUrl: string | null;
};

const PRINT_CSS = "@media print { .no-print { display: none !important; } body { background: #fff !important; } .sheet { border: 0 !important; box-shadow: none !important; margin: 0 !important; max-width: none !important; } } @page { margin: 18mm; }";

// A printable offer letter. No app chrome: the page is opened on its own (and printed or saved as PDF from the browser).
export function OfferLetter({ d, back }: { d: LetterData; back?: { href: string; label: string } }) {
  const row = (label: string, value: string | null) => (value ? <tr><th scope="row" className="w-48 py-1.5 pr-4 text-left font-normal text-neutral-600">{label}</th><td className="py-1.5 text-neutral-900">{value}</td></tr> : null);
  return (
    <div className="min-h-dvh bg-neutral-100 px-4 py-6 print:bg-white print:p-0">
      <style>{PRINT_CSS}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[780px] items-center justify-between gap-3">
        {back ? <a href={back.href} className="text-[13px] font-medium text-cx-link hover:underline">{back.label}</a> : <span />}
        <PrintButton />
      </div>
      <article className="sheet mx-auto max-w-[780px] border border-neutral-300 bg-white px-12 py-12 text-[14px] leading-6 text-neutral-900">
        <header className="border-b border-neutral-300 pb-4 text-center">
          <h1 className="text-[22px] font-semibold">{d.institution}</h1>
          {d.address && <p className="mt-1 whitespace-pre-line text-[13px] text-neutral-600">{d.address}</p>}
        </header>
        <div className="mt-6 flex flex-wrap justify-between gap-2 text-[13.5px]"><p>Offer number: <strong>{d.offerNo}</strong></p><p>Date: {fmtDate(d.date)}</p></div>
        <h2 className="mt-6 text-[16px] font-semibold">Offer of admission</h2>
        <p className="mt-3">Dear {d.applicant},</p>
        <p className="mt-2">We are pleased to offer you a seat in <strong>{d.programme}</strong>{d.campus ? `, ${d.campus}` : ""}. The details are below.</p>
        <table className="mt-4 w-full border-t border-neutral-200 text-[13.5px]">
          <tbody className="divide-y divide-neutral-200">
            {row("Applicant", d.applicant)}
            {row("Application number", d.appNo)}
            {row("Date of birth", d.dob ? fmtDate(d.dob) : null)}
            {row("Programme", d.programme)}
            {row("Campus", d.campus)}
            {row("Quota", QUOTA[d.quota] ?? d.quota)}
            {row("Seat category", SEAT_CAT[d.seatCategory] ?? d.seatCategory)}
            {row("Accept this offer by", fmtDate(d.expiresOn))}
            {row("Seat-acceptance fee", d.fee ? `₹${d.fee.toLocaleString("en-IN")}` : "None")}
            {row("Scholarship", d.scholarship)}
            {row("Concession", d.concession ? `₹${d.concession.toLocaleString("en-IN")}` : null)}
          </tbody>
        </table>
        {d.note && <p className="mt-4 whitespace-pre-line">{d.note}</p>}
        {d.portalUrl && <p className="mt-4">To accept or decline, sign in to the admissions portal: <span className="break-all font-medium">{d.portalUrl}</span></p>}
        {d.terms && (<><h3 className="mt-6 text-[14px] font-semibold">Terms</h3><p className="mt-1 whitespace-pre-line text-[13px] text-neutral-700">{d.terms}</p></>)}
        <div className="mt-12"><p className="text-neutral-600">Yours sincerely,</p><p className="mt-10 font-medium">{d.signatory ?? "Admissions office"}</p><p className="text-[13px] text-neutral-600">{d.institution}</p></div>
      </article>
    </div>
  );
}
