/* eslint-disable @typescript-eslint/no-explicit-any */
import { getCtx } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { MyRequests, type MyList } from "@/components/my-requests";
import { createMyRequest } from "./actions";

export const metadata = { title: "My requests" };

// Requests to the institution's help desk (Eternity Desk link desk_hr_requests, 0590).
export default async function MyRequestsPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const typeId = Number((await searchParams).type) || null;
  const { db, org } = await getCtx();
  const { data } = await (db as any).schema("public").rpc("desk_my_requests", { p_product: "hr", p_org: org.id });
  return (
    <>
      <PageHeader title="My requests" sub="Ask the institution's offices for letters, records, help or anything else, and follow the answer here" />
      <MyRequests data={(data ?? { can: false }) as MyList} base="/my-requests" typeId={typeId} create={createMyRequest} idem={crypto.randomUUID()} />
    </>
  );
}
