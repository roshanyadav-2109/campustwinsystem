import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { tallyXml, journalCsv, type Journal, type CsvLayout } from "@/lib/accounting";

// The accounting entry of a run as a file for Tally (XML), Busy, Marg or any other software (CSV). The journal is built in the
// database from the payslip lines; the database checks the role and the download goes to the access log.
export const dynamic = "force-dynamic";

const FORMATS = ["tally", "tally-masters", "busy", "marg", "csv"];
const file = (body: string, name: string, type: string) => new Response(body, { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return new Response("Open this from the accounting page.", { status: 400 });
  const ctx = await getCtx();
  const u = new URL(request.url);
  const run = u.searchParams.get("run") ?? "";
  const kind = u.searchParams.get("kind") === "payment" ? "payment" : "salary";
  if (!/^\d+$/.test(run)) return new Response("Choose a run.", { status: 400 });
  const db = loose(ctx.db);
  const { data, error } = await db.rpc("acct_journal", { p_run: Number(run), p_kind: kind });
  if (error) return new Response(error.message, { status: 400 });
  const j = data as Journal;
  const asked = u.searchParams.get("format") ?? "";
  const format = FORMATS.includes(asked) ? asked : j.target === "tally" || j.target === "busy" || j.target === "marg" ? j.target : "csv";
  const name = `${kind === "payment" ? "salary-payment" : "salary-journal"}-${j.month.slice(0, 7)}-run${run}`;
  try {
    let body: string; let ext: string; let type: string; let target = format;
    if (format === "tally" || format === "tally-masters") {
      body = tallyXml(j, { company: j.company, voucherType: j.voucher_type, masters: j.create_masters, part: format === "tally-masters" ? "masters" : "all" });
      ext = "xml"; type = "text/xml; charset=utf-8"; target = "tally";
    } else {
      const { data: s } = await db.rpc("acct_get", { p_org: ctx.org.id });
      const codes: Record<string, string> = {};
      for (const m of (s?.maps ?? []) as { ledger: string; code: string | null }[]) if (m.code) codes[m.ledger] = m.code;
      body = journalCsv(j, format as CsvLayout, codes);
      ext = "csv"; type = "text/csv; charset=utf-8";
    }
    await db.rpc("acct_note_export", { p_run: Number(run), p_kind: kind, p_target: target });
    return file(body, `${name}-${format}.${ext}`, type);
  } catch (e) {
    return new Response(e instanceof Error ? e.message : "The file could not be made.", { status: 400 });
  }
}
