import { guardTab } from "@/lib/access";
import { getItContext } from "@/lib/it";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { TicketForm } from "@/components/it/tickets";

// A new ticket to Eternity (0972). From Issues or the checker the title, product and the problem come filled in.
export default async function NewItTicketPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const denied = await guardTab("/dashboard/it/tickets/new");
  if (denied) return denied;
  if (!(await getItContext())) return null;
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  let context: string = "";
  try { context = one("ctx") ? JSON.stringify(JSON.parse(one("ctx"))) : ""; } catch { context = ""; }
  return (
    <Card>
      <CardHeader title="New ticket to Eternity" />
      <CardBody>
        <TicketForm title={one("title").slice(0, 160)} product={one("product") || "campustwin"} context={context} />
      </CardBody>
    </Card>
  );
}
