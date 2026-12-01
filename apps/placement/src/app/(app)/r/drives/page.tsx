import Link from "next/link";
import { requireRecruiter } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { DRIVE_KIND, DRIVE_STATUS, driveTone } from "@/lib/drive";
import { PageHeader, Section, Empty, Status, Table, td, linkCls } from "@/components/ui";

export const metadata = { title: "Drives" };
export const dynamic = "force-dynamic";

type Drive = { id: number; title: string; kind: string; status: string; starts_on: string | null; venue: string | null; jobs: { id: number; title: string }[];
  visible_applicants: number; all_applicants: number | null };

export default async function RecruiterDrives() {
  const c = await requireRecruiter();
  const { data, error } = await loose(c.db).rpc("r_drives", { p_org: c.org.id });
  const rows = (data ?? []) as Drive[];
  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title="Drives" sub="Drives the placement office has opened to your company." />
      <Section flush>
        {error ? <Empty>Could not load drives.</Empty> : rows.length ? (
          <Table head={[{ label: "Drive" }, { label: "Kind" }, { label: "Starts" }, { label: "Jobs" }, { label: "Applicants you can see", right: true }, { label: "All applicants", right: true }, { label: "Status" }]}>
            {rows.map((d) => (
              <tr key={d.id}>
                <td className={td}><Link href={`/r/drives/${d.id}`} className={linkCls}>{d.title}</Link>{d.venue && <div className="text-[12.5px] text-cx-muted">{d.venue}</div>}</td>
                <td className={td}>{DRIVE_KIND[d.kind] ?? d.kind}</td>
                <td className={td}>{fmtDate(d.starts_on)}</td>
                <td className={td}>{d.jobs.map((j) => j.title).join(", ")}</td>
                <td className={td + " text-right"}>{d.visible_applicants}</td>
                <td className={td + " text-right"}>{d.all_applicants ?? "fewer than 5"}</td>
                <td className={td}><Status tone={driveTone(d.status)}>{DRIVE_STATUS[d.status] ?? d.status}</Status></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No drives are open to you yet. The placement office opens each drive when it is ready.</Empty>}
      </Section>
    </div>
  );
}
