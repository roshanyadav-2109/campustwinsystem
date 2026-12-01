import Link from "next/link";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { MY_STATUS, day } from "@/components/linkd/request-views";
import { NewRequestForm } from "@/components/linkd/request-forms";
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
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="My requests" description="Ask the institution's offices for certificates, records, help or anything else, and follow the answer here." />
      {!d.can ? <p className="text-[14px] text-ink-500">Requests can be raised here by students and staff.</p>
        : !d.on ? <p className="text-[14px] text-ink-500">Your institution has not switched on requests here yet.</p> : (
        <>
          <Card>
            <CardHeader title="Your requests" />
            {(d.rows ?? []).length === 0 ? <CardBody><p className="text-[13.5px] text-ink-500">You have not raised any requests yet.</p></CardBody> : (
              <ul className="divide-y divide-hair">
                {(d.rows ?? []).map((r) => (
                  <li key={r.ref} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <Link href={`/dashboard/my-requests/${encodeURIComponent(r.ref)}`} className="text-[14px] font-medium text-[#0F6CBD] hover:underline">{r.subject ?? r.type ?? "Request"}</Link>
                      <p className="mt-0.5 text-[12.5px] text-ink-500">{r.ref}{r.type ? ` · ${r.type}` : ""} · raised {day(r.created_at)}</p>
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
              {d.form_open === false ? <p className="text-[13.5px] text-ink-500">The help desk is not taking new requests at the moment.</p> : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {types.map((t) => (
                      <Link key={t.id} href={`/dashboard/my-requests?type=${t.id}`} aria-current={t.id === typeId ? "true" : undefined}
                        className={`rounded-md border px-2.5 py-1 text-[13px] ${t.id === typeId ? "border-ink-900 bg-panel font-medium" : "border-hair text-ink-700 hover:border-ink-500"}`}>{t.name}</Link>
                    ))}
                    {types.length === 0 && <p className="text-[13.5px] text-ink-500">No request types are open to you yet.</p>}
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
