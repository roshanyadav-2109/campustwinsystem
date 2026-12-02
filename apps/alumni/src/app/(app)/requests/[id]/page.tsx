/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { RequestView, type ReqTicket } from "@/components/desk-requests";
import { replyRequest } from "../actions";

export const metadata = { title: "Request" };

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const { db, org } = await getCtx();
  const { data } = await (db as any).schema("public").rpc("desk_req_get", { p_product: "alumni", p_org: org.id, p_ticket: id });
  if (!data) notFound();
  return (
    <>
      <PageHeader title="Request" keep sub={<Link href="/requests" className="text-cx-link hover:underline">Back to requests</Link>} />
      <RequestView t={data as ReqTicket} reply={replyRequest} idem={crypto.randomUUID()} />
    </>
  );
}
