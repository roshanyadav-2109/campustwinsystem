import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { sanitizeCsv } from "@/lib/csv";

// The payroll register and the bank file. Both are built in the database (nothing is
// computed here); the functions check the role and write the download to the access log.
export const dynamic = "force-dynamic";

const BANKS = ["generic", "hdfc", "icici", "sbi", "axis", "kotak"];

function download(body: string, name: string) {
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const ctx = await getCtx();
  const u = new URL(request.url);
  const kind = u.searchParams.get("kind");
  if (kind === "held") {
    // Salaries released from hold since the last bank file: one supplementary file, recorded so no one is paid twice
    // (the same file can be made again for 30 days with again=1). A plain link: a prefetch must not use it up.
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") return new Response("Open this from the payroll page.", { status: 400 });
    const { data, error } = await loose(ctx.db).rpc("held_payout_file", { p_org: ctx.org.id, p_again: u.searchParams.get("again") === "1", p_format: BANKS.includes(u.searchParams.get("format") ?? "") ? u.searchParams.get("format") : "generic" });
    if (error) return new Response(error.message, { status: 400 });
    return download(String(data.content), data.filename);
  }
  const run = u.searchParams.get("run") ?? "";
  if (!/^\d+$/.test(run)) return new Response("Choose a run.", { status: 400 });
  const db = loose(ctx.db);
  if (kind === "register") {
    const { data, error } = await db.rpc("register_csv", { p_run: Number(run) });
    if (error) return new Response(error.message, { status: 400 });
    return download(sanitizeCsv(String(data)), `payroll-register-${run}.csv`);
  }
  if (kind === "bank") {
    const format = BANKS.includes(u.searchParams.get("format") ?? "") ? (u.searchParams.get("format") as string) : "generic";
    const { data, error } = await db.rpc("bank_file", { p_run: Number(run), p_format: format });
    if (error) return new Response(error.message, { status: 400 });
    // Only transfer rows go into the file (a bank rejects the whole file for one stray line). People left out, and why,
    // are on the run page's check list. Names are already cleaned to plain characters in the database.
    return download(String(data.content), data.filename);
  }
  return new Response("Unknown file.", { status: 400 });
}
