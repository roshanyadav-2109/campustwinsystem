/* eslint-disable @typescript-eslint/no-explicit-any */
import { getOpsCtx } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { RequestsInbox, type ReqList } from "@/components/desk-requests";

export const metadata = { title: "Requests" };

// Eternity Desk requests for the Operations queues (link desk_ops_requests, 0590).
export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ view?: string; page?: string }> }) {
  const sp = await searchParams;
  const view = ["open", "attention", "done"].includes(sp.view ?? "") ? sp.view! : "open";
  const page = Math.max(0, Math.min(200, Number(sp.page) || 0));
  const { db } = await getOpsCtx();
  const { data } = await (db as any).schema("public").rpc("desk_req_list", { p_product: "ops", p_org: null, p_view: view, p_limit: 50, p_offset: page * 50 });
  return (
    <>
      <PageHeader title="Requests" sub="Questions and requests sent to the campus offices (hostel, transport, facilities, library) through Eternity Desk" />
      <RequestsInbox data={(data ?? { can: false }) as ReqList} view={view} page={page} base="/requests" productName="Eternity Operations" />
    </>
  );
}
