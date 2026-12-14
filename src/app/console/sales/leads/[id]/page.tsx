import Link from "@/components/ui/hover-link";
import { notFound, redirect } from "next/navigation";
import { can, getConsoleUser } from "@/lib/support";
import * as S from "@/lib/sales";
import { feeLookupAvailable } from "@/lib/fee-lookup";
import { ZoneHeader } from "@/components/console/table";
import { Section, btnGhost } from "@/components/console/ui";
import { EditLeadForm, LeadControls, FeeBox } from "@/components/console/sales-forms";
import { QuoteCalculator } from "@/components/console/quote-calculator";

export default async function LeadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; revise?: string; dup?: string }> }) {
  const u = await getConsoleUser();
  if (!u) redirect("/console");
  const { id } = await params; const sp = await searchParams;
  const lid = Number(id);
  if (!Number.isInteger(lid)) notFound();
  const owner = can(u, "sales.all");
  const [g, off] = await Promise.all([S.leadGet(u.email, lid), owner ? S.officers(u.email) : Promise.resolve({ officers: [] as { id: number; name: string }[] })]);
  if (!g.lead) notFound();
  const lead = g.lead;
  const lookups = g.lookups ?? [];
  const suggested = lookups.find((l) => l.status === "suggested" && l.value);
  const fee = lead.avg_fee ?? suggested?.value ?? null;
  let initial: S.CalcInput | null = null; let number: string | null = null;
  if (sp.revise) {
    const q = await S.quoteGet(u.email, Number(sp.revise));
    if (q.quote && q.quote.lead_id === lead.id) { initial = q.quote.inputs; number = q.quote.number; }
  }
  const dupsVisible = g.duplicates ?? [];
  return (
    <div className="space-y-4">
      <ZoneHeader title={lead.institution} sub={`${S.TYPE_NAME[lead.type]}${lead.city ? `, ${lead.city}` : ""}${lead.state ? `, ${lead.state}` : ""} · ${S.STATUS[lead.status]}${lead.owner_name ? ` · CSM ${lead.owner_name}` : " · not assigned"}`}>
        <Link href={sp.edit ? `/console/sales/leads/${lead.id}` : `/console/sales/leads/${lead.id}?edit=1`} className={btnGhost}>{sp.edit ? "Cancel" : "Edit details"}</Link>
      </ZoneHeader>
      {(dupsVisible.length > 0) && (
        <Section title="Possible duplicates" desc="Same company email domain or the same institution name.">
          <ul className="space-y-1 text-[13.5px]">{dupsVisible.map((d) => <li key={d.id}>{d.visible ? <Link href={`/console/sales/leads/${d.id}`} className="text-cx-link hover:underline">{d.institution}</Link> : <span>{d.institution}</span>} <span className="text-cx-muted">({S.STATUS[d.status]}{d.visible ? "" : ", with another person"})</span></li>)}</ul>
        </Section>
      )}
      {sp.edit ? (
        <Section title="Details"><EditLeadForm lead={lead} officers={off.officers ?? []} isOwner={owner} /></Section>
      ) : (
        <Section title="Details" flush>
          <dl className="grid gap-x-6 gap-y-3 p-5 text-[13.5px] sm:grid-cols-3">
            {[["Contact", [lead.contact_name, lead.contact_email, lead.contact_phone].filter(Boolean).join(" · ") || "-"], ["Students", lead.students?.toLocaleString("en-IN") ?? "-"], ["Campuses", lead.campuses],
              ["Products", lead.products.join(", ") || "-"], ["Current ERP", lead.current_erp ? `${lead.current_erp}${lead.current_erp_spend ? `, ${S.inr(lead.current_erp_spend)} a year` : ""}` : "-"],
              ["Next follow-up", S.dmy(lead.next_follow_up)], ["From", lead.source === "demo_form" ? "Website form" : "Added by hand"], ["Consent to be contacted", lead.consent_at ? S.dmy(lead.consent_at) : "-"], ["Added", S.dmy(lead.created_at)]]
              .map(([k, v]) => <div key={String(k)}><dt className="text-[12.5px] text-cx-muted">{k}</dt><dd className="text-cx-text">{v}</dd></div>)}
          </dl>
        </Section>
      )}
      <Section title="Status and notes"><LeadControls lead={lead} officers={off.officers ?? []} isOwner={owner} /></Section>
      <Section title="Average yearly fee per student" desc="Found online, then confirmed or edited by a CSM. Quotes only use a confirmed fee.">
        <FeeBox lead={lead} lookups={lookups} canLookup={feeLookupAvailable()} />
      </Section>
      <Section title={number ? `New revision of ${number}` : "Price calculator"}>
        <QuoteCalculator key={sp.revise ?? "new"} leadId={lead.id} type={lead.type} fee={fee} feeConfirmed={!!lead.avg_fee} initial={initial} number={number} cardId={null}
          role={can(u, "sales.approve") ? "owner" : "officer"} myLimit={u.discountLimit} defaultErp={lead.current_erp_spend}
          leadStudents={lead.students} leadCampuses={lead.campuses}
          />
      </Section>
      <Section title="Quotes" flush>
        {(g.quotes ?? []).length === 0 ? <p className="px-5 py-5 text-[13px] text-cx-muted">No quotes yet.</p> : (
          <ul className="divide-y divide-cx-line">{(g.quotes ?? []).map((q) => (
            <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13.5px]">
              <Link href={`/console/sales/quotes/${q.id}`} className="font-medium text-cx-link hover:underline">{q.number} v{q.revision}</Link>
              <span className="text-cx-text-2">{S.QSTATUS[q.status]} · {S.inr(q.total)} with GST · valid until {S.dmy(q.valid_until)}</span>
            </li>))}</ul>
        )}
      </Section>
      <Section title="History" flush>
        <ul className="divide-y divide-cx-line">{(g.events ?? []).map((e) => (
          <li key={e.id} className="px-5 py-2.5 text-[13.5px]"><p className="text-cx-text">{e.body}</p><p className="text-[12px] text-cx-muted">{S.dmy(e.at)}{e.by ? ` · ${e.by}` : ""}</p></li>))}</ul>
      </Section>
    </div>
  );
}
