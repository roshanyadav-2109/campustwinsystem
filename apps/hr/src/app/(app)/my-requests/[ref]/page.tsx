/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { MyRequestView, type MyTicket } from "@/components/my-requests";
import { replyMyRequest } from "../actions";

export const metadata = { title: "My request" };

export default async function MyRequestPage({ params }: { params: Promise<{ ref: string }> }) {
  const ref = decodeURIComponent((await params).ref).slice(0, 40);
  const { db, org } = await getCtx();
  const { data } = await (db as any).schema("public").rpc("desk_my_request_get", { p_product: "hr", p_org: org.id, p_ref: ref });
  if (!data) notFound();
  return (
    <>
      <PageHeader title="My request" sub={<Link href="/my-requests" className="text-cx-link hover:underline">Back to my requests</Link>} />
      <MyRequestView t={data as MyTicket} reply={replyMyRequest} />
    </>
  );
}
