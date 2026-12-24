import Link from "next/link";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { MY_STATUS, day } from "@/components/linkd/request-views";
import { NewRequestForm } from "@/components/linkd/request-forms";
import { getSession } from "@/lib/session";
import { Btn, PageHead } from "@/ui/parts";
import { Icon } from "@/ui/kit";
import { FactBlocks, None, PanelButton, Records } from "@/components/student/record-list";
import { AskPanel } from "@/components/student/ask-form";
import { createMyRequest } from "./actions";

type FieldDef = { key: string; label: string; kind: string; required: boolean; options: string[] | null; help: string | null };
type MyType = { id: number; name: string; description: string | null; confidential: boolean; fields: FieldDef[] };
type MyList = { can: boolean; on?: boolean; form_open?: boolean; types?: MyType[];
  rows?: { ref: string; type: string | null; status: string; subject: string | null; expected_by: string | null; created_at: string }[] };

// A student's or staff member's own requests to the institution's help desk (Eternity Desk link, 0590).
export default async function MyRequestsPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const denied = await guardTab("/dashboard/my-requests");
  if (denied) return denied;
  const typeId = Number((await searchParams).type) || null;
  const { data } = await (await createClient()).rpc("desk_my_requests" as never, { p_product: "campustwin", p_org: null } as never);
  const d = (data ?? { can: false }) as unknown as MyList;
  const types = d.types ?? [];
  const chosen = types.find((t) => t.id === typeId) ?? null;
  if ((await getSession())?.role === "student") return <StudentRequests d={d} typeId={typeId} />;
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="My requests" description="Ask the offices for certificates, records or help."
        actions={<Link href="/dashboard/new-request" className="inline-flex h-9 items-center rounded-sm border border-hair bg-surface px-3 text-[14px] font-medium text-ink-900 hover:bg-panel">New request</Link>} />
      <p className="text-[13px] text-ink-500">Leave, certificates and grievances are listed on their own pages: <Link href="/dashboard/leave" className="text-[#2a5ee0] hover:underline">Leave</Link>, <Link href="/dashboard/certificates" className="text-[#2a5ee0] hover:underline">Certificates</Link>, <Link href="/dashboard/grievances" className="text-[#2a5ee0] hover:underline">Grievances</Link>.</p>
      {!d.can ? <p className="text-[14px] text-ink-500">Only students and staff can raise requests.</p>
        : !d.on ? <p className="text-[14px] text-ink-500">Requests are not switched on yet.</p> : (
        <>
          <Card>
            <CardHeader title="Your requests" />
            {(d.rows ?? []).length === 0 ? <CardBody><p className="text-[13.5px] text-ink-500">No requests yet.</p></CardBody> : (
              <ul className="divide-y divide-hair">
                {(d.rows ?? []).map((r) => (
                  <li key={r.ref} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <Link href={`/dashboard/my-requests/${encodeURIComponent(r.ref)}`} className="text-[14px] font-medium text-[#2a5ee0] hover:underline">{r.subject ?? r.type ?? "Request"}</Link>
                      <p className="mt-0.5 text-[12.5px] text-ink-500">{r.ref}{r.type ? ` ${r.type}` : ""} {day(r.created_at)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[13px] text-ink-700">{MY_STATUS[r.status] ?? r.status}</p>
                      {r.expected_by && <p className="mt-0.5 text-[12px] text-ink-500">expected by {day(r.expected_by)}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Raise a request" />
            <CardBody className="space-y-3">
              {d.form_open === false ? <p className="text-[13.5px] text-ink-500">New requests are closed for now.</p> : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {types.map((t) => (
                      <Link key={t.id} href={`/dashboard/my-requests?type=${t.id}`} aria-current={t.id === typeId ? "true" : undefined}
                        className={`rounded-md border px-2.5 py-1 text-[13px] ${t.id === typeId ? "border-ink-900 bg-panel font-medium" : "border-hair text-ink-700 hover:border-ink-500"}`}>{t.name}</Link>
                    ))}
                    {types.length === 0 && <p className="text-[13.5px] text-ink-500">No request types yet.</p>}
                  </div>
                  {chosen && <NewRequestForm key={chosen.id} type={chosen} action={createMyRequest} />}
                </>
              )}
            </CardBody>
          </Card>
        </>
      )}
    </div>
  );
}

// The student's requests: what is waiting on them first in view, one table, and the form in the side panel.
function StudentRequests({ d, typeId }: { d: MyList; typeId: number | null }) {
  const rows = d.rows ?? [], over = (s: string) => s === "resolved" || s === "closed";
  const waiting = rows.filter((r) => r.status === "waiting").length;
  const can = d.can && !!d.on, open = can && d.form_open !== false;
  return (
    <div>
      <PageHead title="My requests">
        <Btn href="/dashboard/new-request">Other requests</Btn>
        {open && <PanelButton label="Ask the office" icon="plus" startOpen={!!typeId}><AskPanel types={d.types ?? []} first={typeId} action={createMyRequest} /></PanelButton>}
      </PageHead>
      {!d.can ? <None>Only students and staff can send requests.</None> : !d.on ? <None>Requests are not switched on yet.</None> : (
        <>
          {rows.length > 0 && (
            <FactBlocks facts={[["In progress", rows.filter((r) => !over(r.status)).length],
              ["Waiting on you", waiting > 0 && <span key="w" className="inline-flex items-center gap-2"><span className="text-down"><Icon name="warning-circle" size={18} /></span>{waiting}</span>],
              ["Done", rows.filter((r) => over(r.status)).length], ["New requests", d.form_open === false && "Closed for now"]]} />
          )}
          <Records label="My requests" none={open ? "No requests yet." : "No requests yet. New requests are closed for now."}
            columns={[{ label: "Request" }, { label: "Type", width: "20%" }, { label: "Number", width: "14%", wide: true }, { label: "Sent", width: "13%" }, { label: "Expected by", width: "13%" }, { label: "Status", width: "15%" }]}
            filters={rows.length > 5 ? [{ key: "show", label: "Show", options: [{ value: "", label: "All" }, { value: "open", label: "In progress" }, { value: "over", label: "Done" }] }] : []}
            rows={rows.map((r) => ({
              id: r.ref, name: r.subject ?? r.type ?? "Request", href: `/dashboard/my-requests/${encodeURIComponent(r.ref)}`, tags: { show: over(r.status) ? "over" : "open" },
              cells: [r.subject ?? r.type ?? "Request", r.type ?? "", r.ref, day(r.created_at), day(r.expected_by),
                r.status === "waiting" ? <span key="s" className="kc-word"><Icon name="warning-circle" size={18} />{MY_STATUS.waiting}</span> : MY_STATUS[r.status] ?? r.status],
            }))} />
        </>
      )}
    </div>
  );
}
