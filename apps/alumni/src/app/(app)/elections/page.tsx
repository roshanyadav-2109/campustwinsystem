import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Status, linkCls } from "@/components/ui";

export const metadata = { title: "Elections" };

type E = { id: number; title: string; body: string; electorate: string; status: string; phase: string; nom_closes: string; vote_opens: string; vote_closes: string; eligible: boolean; voted: boolean };
const PHASE: Record<string, string> = { draft: "Draft", upcoming: "Opens soon", nominations: "Nominations open", between: "Nominations closed", voting: "Voting open", closed: "Closed", cancelled: "Cancelled" };

export default async function Elections() {
  const { db, org, isOfficeAdmin } = await requireSetUp();
  const { data } = await loose(db).rpc("election_list", { p_org: org.id });
  const rows = (data ?? []) as E[];
  return (
    <div>
      <PageHeader title="Elections" keep sub="Association and chapter elections. The ballot is secret: nobody, including the office, can see how you voted.">
        {isOfficeAdmin && <Link href="/office/elections" className={linkCls}>Run an election</Link>}
      </PageHeader>
      <Section flush>
        {rows.length ? (
          <ul className="divide-y divide-cx-line">
            {rows.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-cx-text"><Link href={`/elections/${e.id}`} className="hover:underline">{e.title}</Link></p>
                  <p className="text-[12.5px] text-cx-muted">{e.phase === "voting" ? `Voting closes ${fmtWhen(e.vote_closes)}` : e.phase === "nominations" ? `Nominations close ${fmtWhen(e.nom_closes)}` : e.phase === "between" ? `Voting opens ${fmtWhen(e.vote_opens)}` : ""}{e.electorate === "paid_members" ? " · paid association members" : ""}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {e.phase === "voting" && e.eligible && <Status tone={e.voted ? "ok" : "warn"}>{e.voted ? "You voted" : "Your vote is needed"}</Status>}
                  <Status tone={e.phase === "voting" || e.phase === "nominations" ? "ok" : "off"}>{PHASE[e.phase] ?? e.phase}</Status>
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty>No elections at the moment.</Empty>}
      </Section>
    </div>
  );
}
