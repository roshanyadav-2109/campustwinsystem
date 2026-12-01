/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { getCtx } from "@/lib/context";
import { PageHeader, Section, Empty, Status, btnGhost, inputCls, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setReferral } from "./actions";

export const metadata = { title: "Alumni referrals" };

type Row = { id: number; alumnus: { name?: string; batch_year?: number; company?: string } | null; note: string | null; status: string; job_id: number | null; job: string | null; at: string };
type Data = { on: boolean; rows: Row[]; jobs: { id: number; title: string; company: string | null }[] } | null;
const STATUS: Record<string, string> = { received: "New", forwarded: "Forwarded to students", closed: "Closed" };

// Referral offers alumni post in Eternity Alumni (link placement_alumni_referrals, 0593). Attach one to a job and it shows
// under "Alumni referrals" on that job.
export default async function AlumniReferralsPage() {
  const { db, org } = await getCtx();
  const { data } = await (db as any).schema("plc").rpc("link_referrals", { p_org: org.id });
  const d = data as Data;
  return (
    <>
      <PageHeader title="Alumni referrals" sub="Alumni offering to refer your students at their companies" />
      {!d ? (
        <Section><p className="px-5 py-4 text-[13.5px] text-cx-muted">Only the placement office can see this.</p></Section>
      ) : (
        <div className="grid max-w-[900px] gap-4">
          {!d.on && <Section><p className="px-5 py-4 text-[13.5px] text-cx-muted">New offers arrive when your institution also uses Eternity Alumni and switches on the link (Settings, Linked products).</p></Section>}
          <Section flush title="Offers from alumni" desc="Only the alumnus' name, batch and company come across. Students reach them through the alumni network.">
            {d.rows.length === 0 ? <Empty>No referral offers yet.</Empty> : (
              <ul className="divide-y divide-cx-line">
                {d.rows.map((r) => (
                  <li key={r.id} className="grid gap-2 px-5 py-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 max-w-[600px]">
                        <p className="text-[13.5px] font-medium text-cx-text">{r.alumnus?.name ?? "An alumnus"}{r.alumnus?.batch_year ? ` (batch ${r.alumnus.batch_year})` : ""}{r.alumnus?.company ? ` · ${r.alumnus.company}` : ""}</p>
                        {r.note && <p className="mt-1 whitespace-pre-wrap text-[13px] text-cx-text-2">{r.note}</p>}
                        {r.job_id && <p className="mt-1 text-[12.5px] text-cx-muted">Attached to <Link className={linkCls} href={`/office/jobs/${r.job_id}`}>{r.job}</Link></p>}
                      </div>
                      <Status tone={r.status === "closed" ? "off" : r.status === "received" ? "warn" : "ok"}>{STATUS[r.status] ?? r.status}</Status>
                    </div>
                    {r.status !== "closed" && (
                      <ActionForm action={setReferral} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={r.id} />
                        <select name="job" defaultValue={r.job_id ?? ""} className={`${inputCls} max-w-[320px]`} aria-label="Placement job">
                          <option value="">No job</option>
                          {d.jobs.map((j) => <option key={j.id} value={j.id}>{j.title}{j.company ? ` · ${j.company}` : ""}</option>)}
                        </select>
                        <select name="status" defaultValue={r.status} className={`${inputCls} max-w-[220px]`} aria-label="Status">
                          <option value="received">New</option><option value="forwarded">Forwarded to students</option><option value="closed">Closed</option>
                        </select>
                        <Submit className={btnGhost}>Save</Submit>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      )}
    </>
  );
}
