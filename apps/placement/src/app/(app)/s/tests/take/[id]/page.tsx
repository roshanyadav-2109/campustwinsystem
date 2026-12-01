import { notFound, redirect } from "next/navigation";
import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import type { Paper } from "@/lib/tests";
import { TestPaper } from "./paper";

export const metadata = { title: "Mock test" };
export const dynamic = "force-dynamic";

export default async function TakeTest({ params }: { params: Promise<{ id: string }> }) {
  const c = await requireStudent();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const { data, error } = await loose(c.db).rpc("test_paper", { p_org: c.org.id, p_attempt: id });
  if (error) redirect("/s/tests");
  if ((data as { finished?: boolean }).finished) redirect(`/s/tests/result/${id}`);
  return <div className="max-w-[860px]"><TestPaper p={data as Paper} /></div>;
}
