import { admsGet, admsPost, vendorPost } from "@/lib/punch-ingest";

// Machines that can be given a full address with a path: /api/punch/<secret>/<vendor>
//   vendor = hikvision | cosec | biostar | realtime | mantra | generic
//   ADMS variant: /api/punch/<secret>/iclock/cdata (and /iclock/getrequest) for ZK firmware that accepts a path.
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ token: string; rest: string[] }> };

export async function POST(r: Request, { params }: Ctx) {
  const { token, rest } = await params;
  if (rest[0] === "iclock") return rest[1] === "cdata" ? admsPost(r, token) : new Response("OK");
  return vendorPost(r, token, rest[0] ?? "generic");
}
export async function GET(r: Request, { params }: Ctx) {
  const { token, rest } = await params;
  if (rest[0] === "iclock" && (rest[1] === "cdata" || rest[1] === "getrequest")) return admsGet(r, token, rest[1] === "getrequest");
  return new Response("Eternity HR attendance endpoint", { status: 405 });
}
