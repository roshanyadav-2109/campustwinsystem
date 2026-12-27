import Link from "@/components/ui/hover-link";
import { notFound, redirect } from "next/navigation";
import { can, getConsoleUser } from "@/lib/support";
import * as S from "@/lib/sales";
import * as B from "@/lib/billing";
import { quoteUrl } from "@/lib/quote-link";
import { ZoneHeader } from "@/components/console/table";
import { Section, btnGhost } from "@/components/console/ui";
import { QuoteActions } from "@/components/console/sales-forms";
import { SendQuoteBox, RecordAcceptance, GoliveRuleForm } from "@/components/console/billing-forms";

const KIND: Record<string, string> = { sent: "Sent", viewed: "Opened", accepted: "Accepted", changes: "Changes asked", declined: "Declined", revoked: "Link stopped" };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const u = await getConsoleUser();
  if (!u) redirect("/console");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const g = await S.quoteGet(u.email, id);
  if (!g.quote || !g.lead) notFound();
  const q = g.quote; const r = q.result;
  const t = await B.quoteTrack(u.email, id);
  return (
    <div className="space-y-4">
      <ZoneHeader title={`${q.number} v${q.revision}`} sub={`${g.lead.institution} · ${S.QSTATUS[q.status]} · valid until ${S.dmy(q.valid_until)} · rate card version ${q.card_version}`}>
        <a href={`/console/sales/quotes/${q.id}/report`} target="_blank" rel="noreferrer" className={btnGhost}>Price report</a>
        {q.latest && <Link href={`/console/sales/leads/${g.lead.id}?revise=${q.id}`} className={btnGhost}>New revision</Link>}
      </ZoneHeader>
      <Section title="Price">
        <div className="grid gap-x-8 gap-y-1 text-[13.5px] sm:grid-cols-2">
          {[[`Per ${r.unit ?? "student"} per year (year 1)`, S.inr(r.per_student_year_one)], ["Years", `${r.years}, ${S.PLAN_NAME[r.payment_plan]}`], ...(r.unit === "user" ? [["Users (year 1)", r.yearly[0].students.toLocaleString("en-IN")], ["Of these", `${(r.yearly[0].student_users ?? 0).toLocaleString("en-IN")} students, ${(r.yearly[0].staff_users ?? 0).toLocaleString("en-IN")} staff`]] : [["Students (year 1)", r.yearly[0].students.toLocaleString("en-IN")]]),
            ["Average yearly fee used", S.inr(r.avg_fee)], ["Subscription total", S.inr(r.subtotal)], ["Set-up fee", S.inr(r.setup_fee)], [`GST ${r.gst_pct}%`, S.inr(r.gst)], ["Total with GST", S.inr(r.total)],
            ["Discount", `${q.discount_pct}%${q.discount_reason ? `, ${q.discount_reason}` : ""}`],
            ...(r.erp ? [["Their current ERP over the term", S.inr(r.erp.contract_total)], ["Saving", `${S.inr(r.erp.saving)}${r.erp.saving_pct != null ? ` (${r.erp.saving_pct}%)` : ""}`]] : []),
            ["Internal margin (staff only)", `${S.inr(r.margin.margin)}${r.margin.margin_pct != null ? ` (${r.margin.margin_pct}%)` : ""}`]]
            .map(([k, v]) => <div key={String(k)} className="flex justify-between gap-4 border-b border-cx-line py-1.5"><span className="text-cx-muted">{k}</span><span className="tabular-nums text-cx-text">{v}</span></div>)}
        </div>
      </Section>
      <Section title="Status">
        <p className="mb-3 text-[13.5px] text-cx-text-2">{S.QSTATUS[q.status]}{q.approval === "pending" ? ". Waiting for an owner to approve the discount." : ""}{q.lost_reason ? `. Lost: ${q.lost_reason}` : ""}
          {q.status === "changes_requested" ? ". The customer asked for changes: make a new revision and send it." : ""}</p>
        <div className="space-y-3">
          <SendQuoteBox id={q.id} status={q.status} approval={q.approval} latest={q.latest} contact={g.lead.contact_email}
            link={t.link ? { url: quoteUrl(t.link.token), emails: t.link.emails, expires_at: t.link.expires_at, views: t.link.views } : null} />
          {q.latest && ["sent", "viewed", "changes_requested"].includes(q.status) && <RecordAcceptance id={q.id} />}
          <QuoteActions id={q.id} status={q.status} approval={q.approval} latest={q.latest} />
        </div>
      </Section>
      {(t.history ?? []).length > 0 && (
        <Section title="History" flush><ul className="divide-y divide-cx-line">{(t.history ?? []).map((h, k) => (
          <li key={k} className="px-5 py-2.5 text-[13.5px] text-cx-text-2">
            <span className="text-cx-text">{KIND[h.kind] ?? h.kind}</span> · {when(h.at)}
            {h.kind === "sent" ? ` · to ${h.email} by ${h.by_staff}` : ""}{h.kind === "revoked" ? ` by ${h.by_staff}` : ""}
            {h.kind !== "sent" && h.kind !== "revoked" && h.email ? ` · ${h.email}` : ""}{h.name ? ` · ${h.name}${h.designation ? `, ${h.designation}` : ""}` : ""}
            {h.by_staff && h.kind === "accepted" ? ` · recorded by ${h.by_staff}` : ""}{h.ip ? ` · IP ${h.ip}` : ""}
            {h.note && <span className="block text-cx-muted">&ldquo;{h.note}&rdquo;</span>}
          </li>))}</ul></Section>
      )}
      {t.customer ? (
        <Section title="Billing" desc={t.customer.live_at ? `Live${t.customer.restricted ? ", restricted" : ""}` : "Accepted, not live yet"}
          right={can(u, "money.view", "golive") ? <Link href={`/console/billing/customers/${t.customer.id}`} className={btnGhost}>Open in Billing</Link> : undefined}>
          <ul className="space-y-1 text-[13.5px]">{t.customer.invoices.map((i) => (
            <li key={i.id} className="flex justify-between gap-4"><span className="text-cx-text">{i.number} ({i.kind === "tax" ? "tax invoice" : "proforma"})</span>
              <span className="tabular-nums text-cx-text-2">{S.inr(i.total)} · {i.status === "paid" ? "paid" : `${S.inr(Math.max(0, i.money.due))} due${i.money.pending > 0 ? `, ${S.inr(i.money.pending)} waiting to clear` : ""}`}</span></li>))}</ul>
        </Section>
      ) : can(u, "money.manage") && q.latest && !["lost", "expired", "declined"].includes(q.status) ? (
        <Section title="Go-live rule"><GoliveRuleForm quote={q.id} on={t.golive_on ?? []} /></Section>
      ) : null}
      {(g.approvals ?? []).length > 0 && <Section title="Discount approval" flush><ul className="divide-y divide-cx-line">{(g.approvals ?? []).map((a) => (
        <li key={a.id} className="px-5 py-3 text-[13.5px] text-cx-text-2">{a.discount_pct}% asked by {a.requested_by} (limit {a.limit_pct}%): {a.reason}. <strong className="text-cx-text">{a.status}</strong>{a.decided_by ? ` by ${a.decided_by}` : ""}{a.decision_note ? `: ${a.decision_note}` : ""}</li>))}</ul></Section>}
      <Section title="Revisions" flush><ul className="divide-y divide-cx-line">{(g.revisions ?? []).map((x) => (
        <li key={x.id} className="flex justify-between px-5 py-2.5 text-[13.5px]"><Link href={`/console/sales/quotes/${x.id}`} className="text-cx-link hover:underline">v{x.revision}</Link><span className="text-cx-text-2">{S.QSTATUS[x.status]} · {S.inr(x.total)} · {S.dmy(x.created_at)}</span></li>))}</ul></Section>
    </div>
  );
}
