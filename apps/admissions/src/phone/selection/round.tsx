import { PhoneGroup, PhoneRow, PhoneStrip } from "@/phone/list";
import { Empty, Facts, Section } from "@/components/ui";
import { SEAT_CAT, type Round, type RoundEntry } from "@/lib/selection";

/** One merit round on a phone: the counts (each shows those people), the list in rank order, the cut-offs. */
export function PhoneRound({ base, counts, filters, shown, outcome, cut, empty }: { base: string; counts: { ranked: number; allotted: number; waitlist: number; not_eligible: number }; filters: React.ReactNode; shown: RoundEntry[]; outcome: (e: RoundEntry) => React.ReactNode; cut: [string, NonNullable<Round["cutoffs"]>[string]][]; empty: string }) {
  return (
    <div className="space-y-4">
      <PhoneStrip items={[
        { label: "Ranked", value: counts.ranked, colour: "#3b63ea", href: base },
        { label: "Seat given", value: counts.allotted, colour: "#0f7f50", href: `${base}?result=allotted` },
        { label: "Waiting", value: counts.waitlist, colour: "#a8560a", href: `${base}?result=waitlist` },
        { label: "Not eligible", value: counts.not_eligible, colour: "#c1223f", href: `${base}?result=not_eligible` },
      ]} />
      <div className="[&>div]:mb-0">{filters}</div>
      <PhoneGroup>
        {shown.length ? shown.map((e) => (
          <PhoneRow key={e.entry_id} href={`/applications/${e.application_id}`} name={e.full_name}
            mark={<span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-[#eef4fd] text-[15px] font-semibold tabular-nums text-[#2b4fd8]">{e.rank ?? ""}</span>}
            small={<span>{e.score != null ? `Score ${e.score}` : e.reason ?? e.app_no}</span>} end={<>{outcome(e)}{e.released && <span className="text-cx-muted">Given up</span>}</>} />
        )) : <li><Empty>{empty}</Empty></li>}
      </PhoneGroup>
      {cut.length > 0 && <Section title="Cut-offs"><Facts rows={cut.map(([c, v]) => [SEAT_CAT[c] ?? c, v.last_score != null ? `${v.last_score}, rank ${v.last_rank ?? ""}` : `${v.allotted} given`])} /></Section>}
    </div>
  );
}
