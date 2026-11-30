import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { loadReport, parseParams, toCsv } from "@/lib/reports";

// CSV of any report on the Reports page, with the same filters (/reports/csv?r=tb&from=...&to=...).
export async function GET(req: Request) {
  const { db, org } = await getCtx();
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const { key, p } = parseParams(sp);
  let csv: string;
  try {
    csv = toCsv(await loadReport(db, org.id, key, p));
  } catch {
    return new Response("Could not run this report.", { status: 400 });
  }
  // exports are part of the audit trail (0324); a failure to log must not block the download
  await loose(db).rpc("audit_event", { p_org: org.id, p_kind: "export", p_action: "exported", p_entity: "report", p_entity_id: key, p_label: `${key} ${p.from} to ${p.to}` });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${key}-${p.from}-to-${p.to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
