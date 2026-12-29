import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { opsUrl, safeOpsPath } from "@/lib/ops-link";
import { strParam } from "@/lib/utils";
import { GoingToOperations } from "@/components/operations/going";

// The stop on the way to Eternity Operations (owner, 29 Dec 2026): nobody is thrown out of CampusTwin without a word. The screen
// says so for 2 seconds, then Operations opens in a new tab and CampusTwin goes to its home page. ?to=<page there>.
export default async function OperationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session?.opsAccess) redirect("/dashboard");
  return <GoingToOperations href={opsUrl(safeOpsPath(strParam(sp.to)), session.school.slug)} />;
}
