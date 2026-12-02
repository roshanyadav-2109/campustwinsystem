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
  if (!h) return <Empty>Your access is not active. Ask the placement office.</Empty>;
  return (
    <div className="max-w-[1000px] space-y-4">
      <PageHeader title={h.company.name} sub={`${h.institution}. You see only students who agreed to share with your company for that drive.`} />
      <div className={kpiStrip}>
        <Kpi label="Drives" value={h.drives} />
        <Kpi label="Rounds, next 30 days" value={h.upcoming.length} />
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
      <Section title="What you can see">
        <p className="text-[13.5px] text-cx-text-2">{h.fields.map((f) => FIELD_LABEL[f] ?? f).join(", ") || "Nothing yet"}. Email and phone show only for shortlisted students who agreed to share them.</p>
        <ul className="mt-2 list-disc pl-5 text-[13.5px] text-cx-text-2">
          <li>{h.can.jobs ? "You can post jobs. The office approves them." : "The office posts jobs."}</li>
          <li>{h.can.results ? "You can record round results." : "The office records round results."}</li>
          <li>{h.can.slots ? "You can propose interview times. The office confirms them." : "The office sets interview times."}</li>
          <li>{h.can.offers ? "You can record offers for your applicants." : "The office records offers."}</li>
        </ul>
      </Section>
    </div>
  );
}
