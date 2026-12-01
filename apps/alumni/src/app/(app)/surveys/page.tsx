import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Status, linkCls } from "@/components/ui";

export const metadata = { title: "Surveys" };

export default async function Surveys() {
  const { db, org, memberId, isOffice } = await requireSetUp();
  const { data } = await loose(db).rpc("my_surveys", { p_org: org.id });
  const rows = (data ?? []) as { id: number; title: string; kind: string; anonymous: boolean; closes_at: string | null; done: boolean }[];
  return (
    <div>
      <PageHeader title="Surveys" sub="Short forms from the alumni office. Your answers help the institution and its reports." />
      <Section flush>
        {rows.length ? (
          <ul className="divide-y divide-cx-line">
            {rows.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-cx-text">{s.done ? s.title : <Link href={`/surveys/${s.id}`} className={linkCls}>{s.title}</Link>}</p>
                  <p className="text-[12.5px] text-cx-muted">{s.anonymous ? "Anonymous: your name is not stored with your answers." : "Your name is kept with your answers."}{s.closes_at ? ` Closes ${fmtWhen(s.closes_at)}.` : ""}</p>
                </div>
                <Status tone={s.done ? "ok" : "warn"}>{s.done ? "Answered" : "Open"}</Status>
              </li>
            ))}
          </ul>
        ) : <Empty>{memberId || isOffice ? "No survey is open right now." : "Surveys are for verified alumni."}</Empty>}
      </Section>
    </div>
  );
}
