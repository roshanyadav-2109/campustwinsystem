import { getCloudflareContext } from "@opennextjs/cloudflare";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";

// The picture or PDF of one payment proof, for accounts staff of these books only. It is read from CampusTwin's private file
// store through this Worker's binding, after the database has said this person may see it; there is no address to share.
const TYPE: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png" };
type Bucket = { get(key: string): Promise<{ body: ReadableStream } | null> };

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await feeCtx("read");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return new Response("Not found", { status: 404 });
  const { data: key } = await loose(ctx.db).rpc("proof_file", { p_org: ctx.org.id, p_id: id });
  if (typeof key !== "string" || !key || key.includes("..")) return new Response("Not found", { status: 404 });
  const env = getCloudflareContext().env as unknown as Record<string, unknown>;
  const bucket = env.FILES_PRIVATE as Bucket | undefined;
  // in one shared bucket every store is a folder named after its own bucket (src/core/file-token.ts physicalKey)
  const file = await bucket?.get(env.FILES_SHARED === "1" ? `campustwin-private/${key}` : key);
  if (!file) return new Response("The file is not available", { status: 404 });
  const ext = key.split(".").pop() ?? "";
  return new Response(file.body, {
    headers: {
      "content-type": TYPE[ext] ?? "application/octet-stream",
      "content-disposition": `inline; filename="payment-proof-${id}.${ext in TYPE ? ext : "bin"}"`,
      "cache-control": "private, no-store", "x-content-type-options": "nosniff",
    },
  });
}
