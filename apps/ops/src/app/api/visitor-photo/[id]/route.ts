import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { getPhoto } from "@/lib/frontdesk/photo";

// A visitor's photo (0868). The database decides who may see it (anyone who can see that desk, within 90 days); the file is then
// read from the private store and sent with no caching anywhere.
export const dynamic = "force-dynamic";

const none = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return none();
  const ctx = await getOpsCtx();
  const { data: key } = await loose(ctx.db).rpc("ops_visitor_photo_key", { p_id: id });
  if (typeof key !== "string" || !key) return none();
  const obj = await getPhoto(key);
  if (!obj) return none();
  return new Response(obj.body, {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
