import Link from "@/components/ui/hover-link";
import { notFound } from "next/navigation";
import { can, requirePerm } from "@/lib/support";
import * as B from "@/lib/billing";
import { inr, dmy } from "@/lib/sales-shared";
import { ZoneHeader } from "@/components/console/table";
import { Section, btnGhost } from "@/components/console/ui";
import { HOST_SUFFIX } from "@/lib/host-slug";
import { GoliveProgress } from "@/components/console/golive-progress";
import { ContractSchedule } from "@/components/console/contract-schedule";
import { createAdminClient } from "@/lib/supabase/admin";
import { GoliveRuleForm, AllowedDateForm, CustomerDetailsForm, GoLiveForm, RestrictForm, FinaliseButton, PaymentForm, PaymentSteps, PODecide } from "@/components/console/billing-forms";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const row = (k: string, v: React.ReactNode) => <div key={k} className="flex justify-between gap-4 border-b border-cx-line py-1.5 text-[13.5px]"><span className="text-cx-muted">{k}</span><span className="text-right text-cx-text">{v}</span></div>;

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePerm("money.view", "golive");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const g = await B.customerGet(u.email, id);
  if (!g.customer) notFound();
  const c = g.customer;
  const money = can(u, "money.view");
  const states = money ? ((await B.settings(u.email)).states ?? []) : [];
  const inst = c.institution;
  // set-up progress of the live institution (each campus of a university), for Onboarding / Owner / Admin
  const campuses = c.live_at && can(u, "golive", "inst.all", "inst.assigned")
    ? c.school_id ? [{ id: c.school_id, name: c.name }]
      : c.university_id ? (((await createAdminClient().from("school").select("id, name").eq("university_id", c.university_id).order("name")).data ?? []) as { id: number; name: string }[])
      : []
    : [];
  return (
    <div className="space-y-4">
      <ZoneHeader title={c.name} sub={`${c.quote.number} v${c.quote.revision} · ${c.inst_type} · ${c.lead.city ?? ""}${c.lead.owner_name ? ` · CSM ${c.lead.owner_name}` : ""}`}>
        {can(u, "sales.all", "sales.own") && <Link href={`/console/sales/quotes/${c.quote_id}`} className={btnGhost}>Quote</Link>}
      </ZoneHeader>

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Section title={c.live_at ? "Live" : "Go live"} desc={c.live_at ? undefined : c.ready.ready ? `Ready: ${c.ready.by}` : `Waiting. Rule: ${c.ready.rule.map((x) => B.RULE[x] ?? x).join("; ") || "fully paid only"}`}>
            {c.live_at ? (
              <div>
                {row("Institution", inst ? <Link href={`/console/${inst.kind}/${inst.id}`} className="text-cx-link hover:underline">{inst.name}</Link> : "-")}
                {row("Web address", c.web_address ? <a href={`https://${c.web_address}${HOST_SUFFIX}.${BASE}`} target="_blank" rel="noreferrer" className="font-mono text-cx-link hover:underline">{c.web_address}{HOST_SUFFIX}.{BASE}</a> : "-")}
                {row("Plan", c.plan_code ?? "-")}
                {row("Main admin invited", `${c.main_admin_email ?? "-"} (signs in with Google; their account is made at the first sign-in)`)}
                {row("Started", `${dmy(c.live_at)} by ${c.live_by}`)}
                {c.live_override && row("Started early because", c.live_override)}
              </div>
            ) : g.can_golive ? <GoLiveForm c={c} plans={g.plans ?? ["standard"]} canOverride={!!g.can_override} /> : <p className="text-[13.5px] text-cx-text-2">Onboarding starts the account.</p>}
          </Section>

          {money && <ContractSchedule email={u.email} customer={c.id} live={!!c.live_at} />}

          {campuses.length > 0 && <GoliveProgress campuses={campuses} />}

          {(g.invoices ?? []).map((i) => (
            <Section key={i.id} title={`${i.kind === "tax" ? "Tax invoice" : "Proforma"} ${i.number}`} desc={`${dmy(i.issue_date)} · due ${dmy(i.due_date)} · ${i.status === "paid" ? "Paid" : i.status === "cancelled" ? "Cancelled" : "Open"}`}
              right={<>
                {money && <a href={`/console/billing/invoices/${i.id}/print`} target="_blank" rel="noreferrer" className={btnGhost}>Print</a>}
                {g.can_money && i.kind === "proforma" && i.status !== "cancelled" && <FinaliseButton id={i.id} />}
              </>}>
              <div className="grid gap-x-8 sm:grid-cols-2">
                {row("Total", inr(i.total))}{row("Cleared (incl. TDS)", inr(i.money.cleared))}
                {row("Waiting to clear", inr(i.money.pending))}{row("Balance due", inr(Math.max(0, i.money.due)))}
                {i.charges > 0 && row("Bounce charges", inr(i.charges))}{i.po_number && row("PO", i.po_number)}
              </div>
              {money && i.payments.length > 0 && (
                <ul className="mt-4 divide-y divide-cx-line rounded-lg border border-cx-line">
                  {i.payments.map((p) => (
                    <li key={p.id} className="space-y-2 px-4 py-3">
                      <div className="flex flex-wrap justify-between gap-2 text-[13.5px]">
                        <span className="text-cx-text">{B.METHOD[p.method]} {p.instrument_no ?? (p.utr ? `UTR ${p.utr}` : "")}{p.bank ? `, ${p.bank}` : ""}{p.instrument_date ? `, dated ${dmy(p.instrument_date)}` : ""}</span>
                        <span className="tabular-nums text-cx-text">{inr(p.amount)}{p.tds > 0 ? ` + TDS ${inr(p.tds)}` : ""} · <strong>{B.PSTATUS[p.status]}</strong>{p.receipt_no ? ` · ${p.receipt_no}` : ""}</span>
                      </div>
                      {(p.bounce_reason || p.note || p.proof_key || p.received_by) && <p className="text-[12.5px] text-cx-muted">
                        {p.received_by ? `Received by ${p.received_by}${p.received_on ? ` on ${dmy(p.received_on)}` : ""}. ` : ""}{p.deposit_date ? `Deposited ${dmy(p.deposit_date)}. ` : ""}
                        {p.bounce_reason ? `${p.status === "bounced" ? "Bounced" : "Rejected"}: ${p.bounce_reason}${p.bounce_charge ? `, charge ${inr(p.bounce_charge)}` : ""}. ` : ""}{p.note ? `${p.note}. ` : ""}
                        {p.proof_key && <a href={`/console/billing/file?key=${encodeURIComponent(p.proof_key)}`} target="_blank" rel="noreferrer" className="text-cx-link hover:underline">Proof</a>}</p>}
                      {g.can_money && ["received", "deposited", "submitted"].includes(p.status) && <PaymentSteps p={p} />}
                    </li>
                  ))}
                </ul>
              )}
              {money && i.pos.length > 0 && (
                <ul className="mt-3 divide-y divide-cx-line rounded-lg border border-cx-line">
                  {i.pos.map((o) => (
                    <li key={o.id} className="space-y-2 px-4 py-3 text-[13.5px]">
                      <div className="flex flex-wrap justify-between gap-2"><span className="text-cx-text">PO {o.po_number}, {dmy(o.po_date)}, {o.terms_days} days{o.file_key && <> · <a href={`/console/billing/file?key=${encodeURIComponent(o.file_key)}`} target="_blank" rel="noreferrer" className="text-cx-link hover:underline">File</a></>}</span>
                        <span className="tabular-nums">{inr(o.amount)} · <strong>{o.status === "accepted" ? `Accepted, pay by ${dmy(o.due_date)}` : o.status === "rejected" ? "Rejected" : "Waiting"}</strong></span></div>
                      {g.can_money && o.status === "received" && <PODecide po={o} />}
                    </li>
                  ))}
                </ul>
              )}
              {g.can_money && i.status === "open" && (
                <details className="mt-4 rounded-lg border border-cx-line px-4 py-3" open={i.payments.length === 0 && i.pos.length === 0}>
                  <summary className="cursor-pointer text-[13.5px] font-medium text-cx-text">Record a payment or PO</summary>
                  <div className="mt-3"><PaymentForm invoice={i.id} outstanding={Number(i.money.outstanding)} latest={c.latest_instrument_date} /></div>
                </details>
              )}
            </Section>
          ))}
        </div>

        <div className="space-y-4">
          {!c.live_at && g.can_money && <Section title="Go-live rule"><GoliveRuleForm quote={c.quote_id} on={c.ready.rule} /></Section>}
          <Section title="Latest cheque / DD date">
            <AllowedDateForm id={c.id} date={c.latest_instrument_date} />
            {c.latest_set_by && <p className="mt-2 text-[12.5px] text-cx-muted">Set by {c.latest_set_by}</p>}
          </Section>
          {money && <Section title="Billing details">{g.can_money ? <CustomerDetailsForm c={c} states={states} /> : (
            <div>{row("Legal name", c.legal_name ?? c.name)}{row("GSTIN", c.gstin ?? "-")}{row("State", c.state ?? "-")}{row("Email", c.billing_email ?? "-")}</div>)}</Section>}
          <Section title="Accepted by">
            {row("Name", c.contact_name ?? "-")}{row("Designation", c.contact_designation ?? "-")}{row("Email", c.billing_email ?? c.lead.contact_email ?? "-")}{row("On", dmy(c.created_at))}
          </Section>
          {c.live_at && g.can_money && (
            <Section title={c.restricted ? "Read-only (restricted)" : "Restrict access"} desc={c.restricted ? `${c.restricted_reason} (${c.restricted_by}, ${dmy(c.restricted_at)})` : "For a bounce or overdue money past the limit. Data is never deleted."}>
              <RestrictForm id={c.id} restricted={c.restricted} />
              <p className="mt-2 text-[12.5px] text-cx-muted">{c.restricted
                ? "Everyone at the institution can sign in and read, in CampusTwin and every Eternity product; nothing can be saved. Paying this invoice still works. Lifting it opens everything again at once."
                : "Restricting makes the whole account read-only at once, in CampusTwin and every Eternity product: everyone can sign in and read, nobody can save. They see a banner. Paying the invoice still works."}</p>
            </Section>
          )}
          {(g.reminders ?? []).length > 0 && (
            <Section title="Reminders sent" flush><ul className="divide-y divide-cx-line">{(g.reminders ?? []).map((r, k) => (
              <li key={k} className="px-5 py-2 text-[13px] text-cx-text-2">{dmy(r.at)} · {r.ref} · {r.by}{r.note ? `: ${r.note}` : ""}</li>))}</ul></Section>
          )}
        </div>
      </div>
    </div>
  );
}
