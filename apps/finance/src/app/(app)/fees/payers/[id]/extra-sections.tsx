import Link from "next/link";
import { feeCtx, feeEdition, MODES } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { billExtras, addSponsorShare, sponsorStep } from "../../extras-actions";

type Extra = { id: number; kind: string; label: string; period: string; amount: number; from_date: string; to_date: string | null };
type Share = { id: number; amount: number; demand_id: number; sponsor_status: string; claim_ref: string | null; note: string | null; receipt_id: number | null; scheme_id: number };
const STEP: Record<string, string> = { expected: "Expected", claimed: "Claimed", received: "Received", rejected: "Rejected" };

// 0863 on the payer's page: transport and hostel amounts from Operations (and missed charges), sponsor shares of bills (scholarships,
// D7), and for colleges and universities the fee letter and the refund quote.
export async function PayerExtraSections({ payerId, higherEdCampus, fromCampus, openDemands }: {
  payerId: number; higherEdCampus: boolean | null; fromCampus: boolean; openDemands: [number, string][];
}) {
  const ctx = await feeCtx("read");
  const { db, org, caps, readOnly } = ctx;
  if (!caps.all) return null;
  const l = loose(db);
  const ed = await feeEdition(org.id);
  const higherEd = higherEdCampus ?? ed.higher_ed;
  const [exR, shR, spR, schR] = await Promise.all([
    l.from("payer_extra").select("id, kind, label, period, amount, from_date, to_date").eq("org_id", org.id).eq("payer_id", payerId).order("from_date", { ascending: false }).limit(50),
    l.from("scholarship_disbursement").select("id, amount, demand_id, sponsor_status, claim_ref, note, receipt_id, scheme_id, application:scholarship_application!inner(payer_id)")
      .eq("org_id", org.id).eq("mode", "sponsor").eq("application.payer_id", payerId).order("id", { ascending: false }).limit(50),
    caps.setup ? l.from("scholarship_sponsor").select("id, name").eq("org_id", org.id).eq("active", true).order("name").limit(300) : Promise.resolve({ data: [] }),
    l.from("scholarship_scheme").select("id, name").eq("org_id", org.id).eq("kind", "sponsor").limit(500),
  ]);
  const extras = (exR.data ?? []) as Extra[];
  const shares = (shR.data ?? []) as Share[];
  const sponsors = (spR.data ?? []) as { id: number; name: string }[];
  const schemeName = new Map(((schR.data ?? []) as { id: number; name: string }[]).map((x) => [x.id, x.name]));
  const demandLabel = new Map(openDemands);
  const can = caps.setup && !readOnly;
  const today = todayIST();

  return (
    <div className="mt-4 grid items-start gap-4 xl:grid-cols-3">
      {(fromCampus || extras.length > 0) && (
        <Section title="Transport and hostel" desc="Set in Operations. Demand runs split them over the instalments.">
          {extras.length ? (
            <ul className="space-y-1 text-[13.5px]">
              {extras.map((e) => (
                <li key={e.id}>{e.kind === "transport" ? "Transport" : "Hostel"}, {e.label}: {amt(e.amount)} {e.period === "monthly" ? "a month" : "a year"}, from {fmtDate(e.from_date)}{e.to_date ? ` to ${fmtDate(e.to_date)}` : ""}</li>
              ))}
            </ul>
          ) : <Empty>None.</Empty>}
          {can && extras.length > 0 && (
            <ActionForm action={billExtras} className="mt-3">
              <input type="hidden" name="payer_id" value={payerId} />
              <Submit className={btnGhost} pending="Billing">Bill missed charges</Submit>
              <p className="mt-1 text-[12.5px] text-cx-muted">For instalments raised before the amount came from Operations. Each is billed once.</p>
            </ActionForm>
          )}
        </Section>
      )}

      <Section title="Sponsor shares" desc="A sponsor paying part of a bill is a scholarship; the student owes only the rest.">
        {shares.length ? (
          <ul className="space-y-3 text-[13.5px]">
            {shares.map((s) => (
              <li key={s.id}>
                <div>{schemeName.get(s.scheme_id) ?? "Sponsor"}: {amt(s.amount)} on {demandLabel.get(s.demand_id) ?? `demand ${s.demand_id}`}, {STEP[s.sponsor_status] ?? s.sponsor_status}{s.claim_ref ? `, claim ${s.claim_ref}` : ""}
                  {s.receipt_id ? <> (<Link href={`/print/receipt/${s.receipt_id}`} className="text-cx-link hover:underline">receipt</Link>)</> : null}</div>
                {can && (s.sponsor_status === "expected" || s.sponsor_status === "claimed") && (
                  <div className="mt-1 flex flex-wrap gap-3">
                    {s.sponsor_status === "expected" && (
                      <ActionForm action={sponsorStep} className="flex gap-2"><input type="hidden" name="id" value={s.id} /><input type="hidden" name="status" value="claimed" />
                        <input name="claim_ref" placeholder="Claim reference" defaultValue={s.claim_ref ?? ""} className={`${inputCls} w-36`} /><Submit className={btnQuiet} pending="Saving">Claimed</Submit></ActionForm>
                    )}
                    <details><summary className={`${btnQuiet} cursor-pointer`}>Received</summary>
                      <ActionForm action={sponsorStep} className="mt-2 grid gap-2"><input type="hidden" name="id" value={s.id} /><input type="hidden" name="status" value="received" />
                        <select required name="mode" aria-label="How it came" className={inputCls}>{MODES.filter(([v]) => ["neft", "dd", "upi", "card"].includes(v)).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                        <input name="reference" placeholder="Transaction reference" className={inputCls} required />
                        <input name="date" type="date" defaultValue={today} max={today} aria-label="Received on" className={inputCls} />
                        <div><Submit className={btnPrimary} pending="Recording">Record the receipt</Submit></div></ActionForm>
                    </details>
                    <details><summary className={`${btnQuiet} cursor-pointer`}>Rejected</summary>
                      <ActionForm action={sponsorStep} className="mt-2 flex gap-2"><input type="hidden" name="id" value={s.id} /><input type="hidden" name="status" value="rejected" />
                        <input name="note" placeholder="Why" className={`${inputCls} w-40`} required /><Submit className={btnGhost} pending="Saving">Reject</Submit></ActionForm>
                    </details>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty>None.</Empty>}
        {can && openDemands.length > 0 && (
          sponsors.length ? (
            <ActionForm action={addSponsorShare} reset className="mt-4 grid gap-2">
              <input type="hidden" name="payer_id" value={payerId} />
              <select name="sponsor_id" aria-label="Sponsor" className={inputCls} required><option value="">Sponsor</option>{sponsors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              <select name="demand_id" aria-label="Bill" className={inputCls} required>{openDemands.map(([i, label]) => <option key={i} value={i}>{label}</option>)}</select>
              <input name="amount" inputMode="decimal" placeholder="Amount the sponsor pays" className={inputCls} required />
              <input name="claim_ref" placeholder="Claim reference (optional)" className={inputCls} />
              <div><Submit className={btnPrimary} pending="Saving">Record sponsor share</Submit></div>
            </ActionForm>
          ) : <p className="mt-3 text-[13px] text-cx-muted">Add the sponsor under <Link href="/scholarships" className="text-cx-link hover:underline">Scholarships</Link> first.</p>
        )}
      </Section>

      {higherEd && (
        <Section title="Letters and withdrawal">
          <div className="grid gap-2">
            <div><Link href={`/fees/letters?payer=${payerId}`} className={btnGhost}>Fee letter</Link></div>
            <p className={`${labelCls} font-normal`}>For an education loan, a visa, a scholarship or an employer.</p>
            <div><Link href={`/fees/refund-policy?payer=${payerId}`} className={btnGhost}>Refund quote</Link></div>
            <p className={`${labelCls} font-normal`}>What the refund policy gives back if the student withdraws.</p>
          </div>
        </Section>
      )}
    </div>
  );
}
