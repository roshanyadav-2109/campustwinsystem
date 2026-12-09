import { redirect } from "next/navigation";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnerEmail } from "@/lib/owner";
import { ZoneHeader, ConsoleTable } from "@/components/console/table";
import { Section, inputCls, labelCls, btnGhost } from "@/components/console/ui";
import { ActForm } from "@/components/console/link-forms";
import { setGraceDays } from "@/app/console/closure-actions";

export const metadata = { title: "Closures" };

export type ClosureRow = {
  id: number; kind: "campus" | "account"; label: string; status: string; status_text: string; reason: string; via: string;
  closed_by_label: string | null; closed_at: string; archive_after: string; archived_at: string | null; legal_hold: boolean;
  legal_hold_note: string | null; target_school: number | null; target_account: string | null; last_error: string | null;
};
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");

// Every institution our team or a main admin has closed (0930): Active -> Closed (day n of 30) -> Archived on <date>.
export default async function ClosuresPage() {
  if (!(await getOwnerEmail())) redirect("/console");
  const core = createAdminClient().schema("core" as never);
  const [{ data }, { data: setting }] = await Promise.all([
    core.rpc("closure_list" as never),
    core.from("closure_setting" as never).select("grace_days").maybeSingle(),
  ]);
  const rows = (data ?? []) as ClosureRow[];
  const grace = (setting as { grace_days?: number } | null)?.grace_days ?? 30;
  return (
    <div>
      <ZoneHeader title="Closures" sub="Closed institutions are blocked and read-only. Restore with one click during the grace period; after it the nightly job moves their rows to the archive database." />
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <div>
            <ConsoleTable<ClosureRow>
              rowKey={(r) => String(r.id)}
              rows={rows}
              empty="No institution has been closed."
              columns={[
                { key: "label", label: "Institution", render: (r) => <Link href={`/console/closures/${r.id}`} className="font-medium text-[#0b57d0] hover:underline">{r.label}</Link> },
                { key: "kind", label: "What", render: (r) => (r.kind === "account" ? "Whole account" : "One campus") },
                { key: "status", label: "Status", render: (r) => r.status_text },
                { key: "closed", label: "Closed", render: (r) => `${day(r.closed_at)} by ${r.closed_by_label ?? r.via}` },
              ]}
            />
          </div>
        </div>
        <Section title="Grace period" desc="Days between closing and archiving, for institutions closed from now on">
          <ActForm action={setGraceDays} submit="Save" btn={btnGhost}>
            <div className="w-28"><label className={labelCls} htmlFor="g-days">Days</label>
              <input id="g-days" name="days" type="number" min={1} max={365} defaultValue={grace} className={inputCls} /></div>
          </ActForm>
          <p className="mt-3 text-[12.5px] text-cx-muted">To close an institution, open it (or its account under Accounts) and choose Close.</p>
        </Section>
      </div>
    </div>
  );
}
