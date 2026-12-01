import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { RequestList, type ReqList } from "@/components/linkd/request-views";

// Eternity Desk requests for this campus's office queues (link desk_campustwin_requests, 0590). The database decides who
// sees them (head, ERP coordinator, office) and never shows confidential or statutory cases.
export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ view?: string; page?: string }> }) {
  const denied = await guardTab("/dashboard/requests");
  if (denied) return denied;
  const sp = await searchParams;
  const view = ["open", "attention", "done"].includes(sp.view ?? "") ? sp.view! : "open";
  const page = Math.max(0, Math.min(200, Number(sp.page) || 0));
  const { data } = await (await createClient()).rpc("desk_req_list" as never, { p_product: "campustwin", p_org: null, p_view: view, p_limit: 50, p_offset: page * 50 } as never);
  return (
    <div className="space-y-5">
      <PageHeader title="Requests" description="Questions and requests from students, parents and staff, sent to your office through Eternity Desk. Your reply goes back to the person." />
      <RequestList data={(data ?? { can: false }) as unknown as ReqList} view={view} page={page} />
    </div>
  );
}
