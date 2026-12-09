import Link from "next/link";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { day } from "@/components/linkd/request-views";
import { GrievanceForm, type GrvType } from "@/components/grievances/grievance-form";
import { fileGrievance } from "./actions";

type Row = { ref: string; subject: string | null; type: string | null; status: string; label: string; created_at: string; updated_at: string };
type Home = { can: boolean; on?: boolean; reason?: string; kind?: "student" | "parent"; edition?: string; writable?: boolean; reopen_days?: number;
  types?: GrvType[]; children?: { id: number; name: string }[] | null; rows?: Row[] };

const LABEL_TONE: Record<string, string> = { Resolved: "text-up", Closed: "text-ink-500", "Moved up": "text-down", "Waiting on you": "text-down" };

// Students (every edition) and parents (schools; colleges and universities only when the institution allows) raise grievances
// to the institution. They are handled in Eternity Desk by the cell concerned (0905).
export default async function GrievancesPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const denied = await guardTab("/dashboard/grievances");
  if (denied) return denied;
  const typeId = Number((await searchParams).type) || null;
  const { data } = await (await createClient()).rpc("grievance_home" as never);
  const d = (data ?? { can: false }) as unknown as Home;
  const types = d.types ?? [];
  const chosen = types.find((t) => t.id === typeId) ?? null;
  const rows = d.rows ?? [];
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Grievance" description="Tell the institution about a problem. It goes to the people who deal with it." />
      {!d.can ? <p className="text-[14px] text-ink-500">Only students and parents can raise grievances here.</p>
        : !d.on ? <p className="text-[14px] text-ink-500">{d.reason === "parents" ? "Your institution takes grievances from students only." : "Your institution hasn't set up grievances yet."}</p> : (
        <>
          <Card>
            <CardHeader title="Raise a grievance" />
            <CardBody className="space-y-3">
              {d.writable === false ? <p className="text-[13.5px] text-ink-500">Grievances cannot be sent just now. Please try again later.</p> : (
                <>
                  <p className="text-[13px] text-ink-500">What is it about?</p>
                  <div className="flex flex-wrap gap-1.5">
                    {types.map((t) => (
                      <Link key={t.id} href={`/dashboard/grievances?type=${t.id}`} aria-current={t.id === typeId ? "true" : undefined}
                        className={`rounded-md border px-2.5 py-1 text-[13px] ${t.id === typeId ? "border-ink-900 bg-panel font-medium" : "border-hair text-ink-700 hover:border-ink-500"}`}>{t.name}</Link>
                    ))}
                  </div>
                  {chosen && <GrievanceForm key={chosen.id} type={chosen} kids={d.kind === "parent" ? d.children ?? [] : null} action={fileGrievance} />}
                </>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="My grievances" />
            {rows.length === 0 ? <CardBody><p className="text-[13.5px] text-ink-500">None yet. Grievances sent without your name are not listed here; follow them with their private link.</p></CardBody> : (
              <ul className="divide-y divide-hair">
                {rows.map((r) => (
                  <li key={r.ref} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <Link href={`/dashboard/grievances/${encodeURIComponent(r.ref)}`} className="text-[14px] font-medium text-[#2a5ee0] hover:underline">{r.subject ?? r.type ?? "Grievance"}</Link>
                      <p className="mt-0.5 text-[12.5px] text-ink-500">{r.ref}{r.type ? `, ${r.type}` : ""}, {day(r.created_at)}</p>
                    </div>
                    <p className={`text-[13px] ${LABEL_TONE[r.label] ?? "text-ink-700"}`}>{r.label}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
