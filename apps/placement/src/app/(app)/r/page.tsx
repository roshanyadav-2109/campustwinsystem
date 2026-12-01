import Link from "next/link";
import { requireRecruiter } from "@/lib/context";
import { loose } from "@/lib/loose";
import { istShort, ROUND_MODE } from "@/lib/drive";
import { FIELD_LABEL } from "@/lib/recruiter";
import { PageHeader, Section, Empty, Kpi, kpiStrip, linkCls } from "@/components/ui";

export const metadata = { title: "Recruiter home" };
export const dynamic = "force-dynamic";

type Home = {
  company: { id: number; name: string }; me: { name: string | null; role: string }; institution: string;
  can: { jobs: boolean; results: boolean; slots: boolean; offers: boolean }; fields: string[]; drives: number;
  upcoming: { round_id: number; drive_id: number; drive: string; name: string; starts_at: string | null; venue: string | null; mode: string }[];
};

export default async function RecruiterHome() {
  const c = await requireRecruiter();
  const { data } = await loose(c.db).rpc("r_home", { p_org: c.org.id });
  const h = data as Home | null;
  if (!h) return <Empty>Your recruiter access is not active.</Empty>;
  return (
    <div className="max-w-[1000px] space-y-4">
      <PageHeader title={h.company.name} sub={`Recruiting at ${h.institution}. You see only students who agreed to share their details with your company for that drive.`} />
      <div className={kpiStrip}>
        <Kpi label="Drives open to you" value={h.drives} />
        <Kpi label="Rounds in the next 30 days" value={h.upcoming.length} />
      </div>
      <Section title="Coming up" flush>
        {h.upcoming.length ? (
          <ul className="divide-y divide-cx-line">
            {h.upcoming.map((u) => (
              <li key={u.round_id} className="flex flex-wrap justify-between gap-2 px-5 py-2.5 text-[13.5px]">
                <span><Link href={`/r/drives/${u.drive_id}`} className={linkCls}>{u.drive || "Drive"}</Link> · {u.name}</span>
                <span className="text-cx-muted">{istShort(u.starts_at)} · {ROUND_MODE[u.mode] ?? u.mode}{u.venue ? ` · ${u.venue}` : ""}</span>
              </li>
            ))}
          </ul>
        ) : <Empty>No rounds scheduled.</Empty>}
      </Section>
      <Section title="What the institution shares with you">
        <p className="text-[13.5px] text-cx-text-2">{h.fields.map((f) => FIELD_LABEL[f] ?? f).join(", ") || "Nothing yet"}. Email and phone appear only for shortlisted students who agreed to share them.</p>
        <ul className="mt-2 list-disc pl-5 text-[13.5px] text-cx-text-2">
          <li>{h.can.jobs ? "You can post jobs; the placement office approves them." : "Jobs are posted by the placement office."}</li>
          <li>{h.can.results ? "You can record round results." : "Round results are recorded by the placement office."}</li>
          <li>{h.can.slots ? "You can propose interview times; the office confirms them." : "Interview times are set by the placement office."}</li>
          <li>{h.can.offers ? "You can record offers for your applicants." : "Offers are recorded by the placement office."}</li>
        </ul>
      </Section>
    </div>
  );
}
