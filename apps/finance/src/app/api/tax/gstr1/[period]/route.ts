import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { validPeriod } from "@/lib/tax";

// GSTR-1 data in the portal's offline JSON shape, for the customer or their CA to check in the GST offline tool and upload. Not a filing.
export async function GET(_: Request, { params }: { params: Promise<{ period: string }> }) {
  const { period } = await params;
  if (!validPeriod(period)) return new Response("Bad period", { status: 400 });
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("gstr1_json", { p_org: org.id, p_period: period });
  if (error) return new Response(error.message.slice(0, 200), { status: 403 });
  return new Response(JSON.stringify(data, null, 1), { headers: { "content-type": "application/json", "content-disposition": `attachment; filename="GSTR1_${period}.json"`, "cache-control": "no-store" } });
}
