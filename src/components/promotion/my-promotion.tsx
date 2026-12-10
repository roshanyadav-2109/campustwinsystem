import { Card, CardBody, CardHeader } from "@/components/ui/card";

export type MyPromotionRow = {
  outcome: "promote" | "atkt" | "provisional" | "year_back"; from_year: string; to_year: string; class_name: string | null; credits: number; backlogs: number;
  pending: string[]; reasons: string[]; deadline: string | null; time_flag: "ok" | "warn" | "over"; recheck: "cleared" | "now_fails" | null;
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };

// A student's (or parent's) promotion outcome for the year (0941), with the time limit to finish.
export function MyPromotion({ row }: { row: MyPromotionRow }) {
  const headline = row.outcome === "promote" ? `Promoted to ${row.class_name ?? row.to_year}`
    : row.outcome === "atkt" ? `Promoted to ${row.class_name ?? row.to_year} with ${row.backlogs} backlog${row.backlogs === 1 ? "" : "s"} to clear`
    : row.outcome === "provisional" ? `Promoted for now to ${row.class_name ?? row.to_year}, until pending results come in`
    : `Repeating the year in ${row.to_year}`;
  return (
    <Card>
      <CardHeader eyebrow={`${row.from_year} to ${row.to_year}`} title={headline} />
      <CardBody className="space-y-1.5 text-[13.5px]">
        <p className="text-ink-700">{Number(row.credits).toFixed(1)} credits earned so far{row.backlogs ? `, ${row.backlogs} backlog${row.backlogs === 1 ? "" : "s"}` : ", no backlogs"}.</p>
        {row.outcome === "provisional" && row.pending.length > 0 && <p className="text-ink-700">Waiting for: {row.pending.join("; ")}. This is checked again by itself when they come in.</p>}
        {row.recheck === "now_fails" && <p className="text-down">The new results are short of the rule. The exam cell will review your promotion; speak to them.</p>}
        {row.outcome === "year_back" && row.reasons.length > 0 && <p className="text-ink-700">Why: {row.reasons.filter((r) => !r.startsWith("Time limit")).join("; ")}.</p>}
        {row.deadline && row.time_flag !== "ok" && (
          <p role="status" className={row.time_flag === "over" ? "text-down" : "text-watch"}>
            {row.time_flag === "over" ? `The time allowed to finish the programme ended on ${day(row.deadline)}. Speak to the exam cell.` : `You must finish the programme by ${day(row.deadline)}.`}
          </p>
        )}
      </CardBody>
    </Card>
  );
}
