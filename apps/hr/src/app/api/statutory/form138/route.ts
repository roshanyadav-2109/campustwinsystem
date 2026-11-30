import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

// The Form 138 return as the text file the department's Return Preparation Utility imports. The database function
// checks the role, opens the PANs and logs the download. A file with problems is not handed over unless asked for as a draft.
export const dynamic = "force-dynamic";

const text = (body: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...extra } });

export async function GET(request: Request) {
  const ctx = await getCtx();
  const u = new URL(request.url);
  const fy = u.searchParams.get("fy") ?? "";
  const q = Number(u.searchParams.get("q"));
  if (!/^\d{4}-04-01$/.test(fy) || !(q >= 1 && q <= 4)) return text("Choose the year and quarter.", 400);
  const { data, error } = await loose(ctx.db).rpc("form138_file", { p_org: ctx.org.id, p_fy: fy, p_quarter: q, p_created: null, p_seq: null });
  if (error) return text(error.message, 400);
  if (!data?.available) return text(String(data?.reason ?? "Not available."), 409);
  const list = (items: unknown, head: string) => (Array.isArray(items) && items.length ? `${head}\n${items.map((x) => `- ${x}`).join("\n")}\n\n` : "");
  const report = list(data.problems, "Problems to fix before this file can be used:") + list(data.warnings, "Check these:") + list(data.notes, "Notes:");
  if (u.searchParams.get("check")) {
    return text((data.ready ? "Ready. The file has no problems.\n\n" : "") + report + `Challans: ${data.counts?.challans}, deductee rows: ${data.counts?.deductee_rows}.`);
  }
  if (!data.ready && !u.searchParams.get("draft")) return text(report || "Not ready.", 409);
  const name = String(data.filename).replace(/[^A-Za-z0-9_.-]/g, "_").replace(/\.txt$/, data.ready ? ".txt" : "_DRAFT.txt");
  return new Response(String(data.file), {
    headers: { "Content-Type": "text/plain; charset=us-ascii", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
