import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { sendToOps } from "@/lib/ops-redirect";

// Purchase orders are in Eternity Operations now; an old link opens the order there for office and store staff.
export default async function OldOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const [session, { id }] = await Promise.all([getSession(), params]);
  if (/^\d+$/.test(id)) sendToOps(session, "inventory", `/inventory/orders/${id}`);
  notFound();
}
