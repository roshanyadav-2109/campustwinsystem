import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { strParam } from "@/lib/utils";
import { sendToOps } from "@/lib/ops-redirect";

type SP = Promise<Record<string, string | string[] | undefined>>;
// The old library desk. Reservations, e-resources, usage and the public catalogue switch are in Eternity Operations (Library);
// anyone else who opens this old address goes to the library page.
const OPS_PAGE: Record<string, string> = { holds: "/library/holds", eresources: "/library/eresources", usage: "/library/usage", public: "/library/public" };

export default async function LibraryDeskMoved({ searchParams }: { searchParams: SP }) {
  const session = await getSession();
  const view = strParam((await searchParams).view) ?? "holds";
  sendToOps(session, "library", OPS_PAGE[view] ?? "/library");
  redirect("/dashboard/library");
}
