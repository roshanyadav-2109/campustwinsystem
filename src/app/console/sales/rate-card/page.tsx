import { redirect } from "next/navigation";
import { can, getConsoleUser } from "@/lib/support";
import * as S from "@/lib/sales";
import { ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { RateCardForm } from "@/components/console/rate-card-form";

export default async function RateCardPage() {
  const u = await getConsoleUser();
  if (!u || !can(u, "sales.all", "sales.own")) redirect("/console/sales");
  const edit = can(u, "sales.card");
  const r = await S.cardList(u.email);
  const cards = r.cards ?? [];
  const cur = cards.find((c) => c.id === r.current_id) ?? cards[0];
  return (
    <div className="space-y-4">
      <ZoneHeader title="Rate card" sub="Every change is a new version with an effective date. Quotes keep the version they were made with." />
      <Section title="Versions" flush>
        <ul className="divide-y divide-cx-line">{cards.map((c) => (
          <li key={c.id} className="px-5 py-3 text-[13.5px]">
            <p className="text-cx-text"><strong>Version {c.version}</strong>{c.id === r.current_id ? " (in use now)" : ""}, effective {S.dmy(c.effective_from)}, made by {c.created_by} on {S.dmy(c.created_at)}</p>
            {c.note && <p className="mt-0.5 text-[13px] text-cx-muted">{c.note}</p>}
            <p className="mt-0.5 text-[13px] text-cx-text-2">College {c.config.college.pct}% of yearly fee (₹{c.config.college.min} to ₹{c.config.college.max}) · school ₹{c.config.school.base_month} per student per month · GST {c.config.gst_pct}% · default discount limit {c.config.discount_limit.csm}% (people with their own limit on the Team page use theirs)</p>
          </li>))}</ul>
      </Section>
      {cur && edit && <Section title="Make a new version" desc={`Starts from version ${cur.version}. Nothing changes until you save, and the effective date decides when it starts to apply.`}><RateCardForm base={cur.config} /></Section>}
    </div>
  );
}
