import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { csvCell, sanitizeCsv } from "@/lib/csv";

// Upload-ready statutory files. The database function checks the role and logs the download.
export const dynamic = "force-dynamic";

function download(body: string, name: string, type = "text/plain") {
  return new Response(body, { headers: { "Content-Type": `${type}; charset=utf-8`, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const ctx = await getCtx();
  const u = new URL(request.url);
  const kind = u.searchParams.get("kind") ?? "";
  const month = (u.searchParams.get("month") ?? "") + "-01";
  const db = loose(ctx.db);
  const fail = (m: string) => new Response(m, { status: 400 });
  if (["ecr", "esi", "pt", "lwf"].includes(kind) && !/^\d{4}-\d{2}-01$/.test(month)) return fail("Choose a month.");

  if (kind === "ecr") {
    const { data, error } = await db.rpc("ecr_file", { p_org: ctx.org.id, p_month: month });
    if (error) return fail(error.message);
    return download(data.file, `ECR_${month.slice(0, 7)}.txt`);
  }
  if (kind === "esi") {
    const { data, error } = await db.rpc("esi_return", { p_org: ctx.org.id, p_month: month });
    if (error) return fail(error.message);
    return download(sanitizeCsv(String(data.file)), `ESI_${month.slice(0, 7)}.csv`, "text/csv");
  }
  if (kind === "pt" || kind === "lwf") {
    const { data, error } = await db.rpc(kind === "pt" ? "pt_return" : "lwf_return", { p_org: ctx.org.id, p_month: month });
    if (error) return fail(error.message);
    const rows = (data ?? []) as Record<string, unknown>[];
    const head = kind === "pt" ? ["State", "Registration", "Code", "Name", "Gross", "Tax"] : ["State", "Registration", "Code", "Name", "Employee share", "Employer share"];
    const keys = kind === "pt" ? ["state", "registration", "code", "full_name", "gross", "pt"] : ["state", "registration", "code", "full_name", "employee_share", "employer_share"];
    const csv = [head.join(","), ...rows.map((r) => keys.map((k) => csvCell(r[k])).join(","))].join("\n");
    return download(csv, `${kind.toUpperCase()}_${month.slice(0, 7)}.csv`, "text/csv");
  }
  if (kind === "form138") {
    const fy = u.searchParams.get("fy") ?? "";
    const q = Number(u.searchParams.get("q"));
    if (!/^\d{4}-04-01$/.test(fy) || !(q >= 1 && q <= 4)) return fail("Choose the year and quarter.");
    const { data, error } = await db.rpc("form138_data", { p_org: ctx.org.id, p_fy: fy, p_quarter: q });
    if (error) return fail(error.message);
    return download(sanitizeCsv(String(data.csv)), `Form138_${fy.slice(0, 4)}_Q${q}.csv`, "text/csv");
  }
  return fail("Unknown file.");
}
