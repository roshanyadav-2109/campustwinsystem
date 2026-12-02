import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Status, linkCls } from "@/components/ui";

export const metadata = { title: "Yearbook" };
type Y = { batch_year: number; title: string; entries: number; pending: number; mine: boolean };

export default async function YearbookList() {
  const { db, org, memberId, isOffice } = await requireSetUp();
  const { data } = await loose(db).rpc("yearbook_list", { p_org: org.id });
  const rows = (data ?? []) as Y[];
  return (
    <div>
      <PageHeader title="Yearbook" keep sub="Messages, memories and photos from each batch. Only the batch and the alumni office can read it." />
      <Section flush>
        {rows.length ? <ul className="divide-y divide-cx-line">{rows.map((y) => (
          <li key={y.batch_year} className="flex items-center justify-between gap-3 px-5 py-3.5">
            <Link href={`/yearbook/${y.batch_year}`} className={`${linkCls} text-[15px]`}>{y.title}{y.mine ? " (your batch)" : ""}</Link>
            <span className="flex items-center gap-3 text-[13px] text-cx-muted">{y.entries} entries{y.pending > 0 && <Status tone="warn">{y.pending} to approve</Status>}</span>
          </li>))}</ul> : <Empty>{memberId || isOffice ? "No yearbook yet." : "The yearbook opens once your record is verified."}</Empty>}
      </Section>
    </div>
  );
}
