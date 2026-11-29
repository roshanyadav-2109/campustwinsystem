import { notFound } from "next/navigation";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { EmptyState } from "@/components/ui/empty";
import { TalkThread } from "@/components/talk/thread";

// One TALK thread (links from notifications land here).
export default async function TalkThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await guardTab("/dashboard/talk");
  if (denied) return denied;
  const [session, { id }] = await Promise.all([getSession(), params]);
  if (!session) return null;
  if (!session.school.higherEd) return <EmptyState art="nothing-yet" title="For colleges and universities" />;
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) notFound();
  return <TalkThread id={n} />;
}
