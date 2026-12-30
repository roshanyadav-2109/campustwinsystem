import { Who } from "@/components/who";
import Link from "next/link";
import { feeCtx, feeEdition } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addLetter, issueLetter, declineLetter } from "../extras-actions";

export const metadata = { title: "Fee letters" };

const PURPOSE: Record<string, string> = {
  education_loan: "Education loan", visa: "Visa or passport", scholarship: "Scholarship", employer: "Employer reimbursement", other: "Something else",
};
type Req = { id: number; payer_id: number; purpose: string; addressed_to: string | null; note: string | null; by_family: boolean; requested_name: string | null;
  status: string; office_note: string | null; letter_no: string | null; created_at: string; decided_at: string | null; payer: { name: string; admission_no: string; class_key: string | null } | null };

// 0863 (G6): fee letters on request, for colleges and universities. Students and parents ask in CampusTwin; the office checks the request
// here and issues the letter (its content is worked out and frozen with a number) or declines it with a note.
export default async function Letters({ searchParams }: { searchParams: Promise<{ payer?: string }> }) {
  const { db, org, caps, readOnly } = await feeCtx("all");
  const sp = await searchParams;
  const ed = await feeEdition(org.id);
  if (!ed.higher_ed) {
    return <div><PageHeader title="Fee letters" /><Section><Empty>Fee letters on request are for colleges and universities.</Empty></Section></div>;
  }
  const l = loose(db);
  const sel = "id, payer_id, purpose, addressed_to, note, by_family, requested_name, status, office_note, letter_no, created_at, decided_at, payer:payer!fee_letter_request_org_id_payer_id_fkey(name, admission_no, class_key)";
  const [pend, done] = await Promise.all([
    l.from("fee_letter_request").select(sel).eq("org_id", org.id).eq("status", "pending").order("created_at").limit(300),
    l.from("fee_letter_request").select(sel).eq("org_id", org.id).neq("status", "pending").order("decided_at", { ascending: false }).limit(100),
  ]);
  const waiting = (pend.data ?? []) as Req[], dealt = (done.data ?? []) as Req[];
  const payerId = /^\d+$/.test(sp.payer ?? "") ? sp.payer : "";
  const who = (r: Req) => <Who id={r.payer_id} name={r.payer?.name ?? "Student"} href={`/fees/payers/${r.payer_id}`} />;
  return (
    <div>
      <PageHeader title="Fee letters" sub="For education loans, visas, scholarships and employers" />
      <Section title="Waiting" flush>
        {waiting.length ? (
          <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "For" }, { label: "Asked" }, { label: "" }]}>
            {waiting.map((r) => (
              <tr key={r.id}>
                <td className={td}>{who(r)}</td><td className={tdHide}>{r.payer?.admission_no}</td>
                <td className={td}>{PURPOSE[r.purpose] ?? r.purpose}{r.addressed_to ? `, to ${r.addressed_to}` : ""}{r.note ? <span className="block text-[12.5px] text-cx-muted">{r.note}</span> : null}</td>
                <td className={td}>{fmtDate(r.created_at.slice(0, 10))}{r.by_family ? `, by ${r.requested_name ?? "the family"}` : ", by the office"}</td>
                <td className={`${td} text-right`}>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Link href={`/print/fee-letter/${r.id}`} className={btnGhost}>Preview</Link>
                    {caps.setup && !readOnly && (
                      <>
                        <ActionForm action={issueLetter}><input type="hidden" name="id" value={r.id} /><Submit className={btnPrimary} pending="Issuing">Issue</Submit></ActionForm>
                        <details><summary className={`${btnQuiet} cursor-pointer`}>Decline</summary>
                          <ActionForm action={declineLetter} className="mt-2 flex gap-2"><input type="hidden" name="id" value={r.id} /><input name="office_note" placeholder="Why" className={`${inputCls} w-48`} required /><Submit className={btnGhost} pending="Declining">Reject</Submit></ActionForm>
                        </details>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No letter is waiting.</Empty>}
      </Section>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Section title="Issued and declined" flush>
          {dealt.length ? (
            <Table head={[{ label: "Letter" }, { label: "Student" }, { label: "Admission no", hide: true }, { label: "For" }, { label: "On" }]}>
              {dealt.map((r) => (
                <tr key={r.id}>
                  <td className={td}>{r.status === "issued" ? <Link href={`/print/fee-letter/${r.id}`} className={linkCls}>{r.letter_no}</Link> : <span className="text-cx-muted">Declined{r.office_note ? `: ${r.office_note}` : ""}</span>}</td>
                  <td className={td}>{who(r)}</td><td className={tdHide}>{r.payer?.admission_no}</td>
                  <td className={td}>{PURPOSE[r.purpose] ?? r.purpose}{r.addressed_to ? `, to ${r.addressed_to}` : ""}</td>
                  <td className={td}>{r.decided_at ? fmtDate(r.decided_at.slice(0, 10)) : ""}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>None yet.</Empty>}
        </Section>
        {caps.setup && !readOnly && (
          <Section title="A letter for someone at the counter" desc="Students and parents usually ask in CampusTwin.">
            <ActionForm action={addLetter} reset className="grid gap-2">
              {payerId ? <input type="hidden" name="payer_id" value={payerId} /> : (
                <div><label className={labelCls} htmlFor="l-adm">Admission number</label><input id="l-adm" name="admission_no" className={inputCls} required /></div>
              )}
              <div><label className={labelCls} htmlFor="l-for">For</label><select required id="l-for" name="purpose" className={inputCls}>{Object.entries(PURPOSE).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="l-to">Addressed to (bank or organisation)</label><input id="l-to" name="addressed_to" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="l-note">Note</label><input id="l-note" name="note" className={inputCls} /></div>
              <div><Submit className={btnPrimary} pending="Adding">Add request</Submit></div>
            </ActionForm>
          </Section>
        )}
      </div>
    </div>
  );
}
