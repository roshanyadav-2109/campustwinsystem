import { getOpsCtx, seesArea } from "@/lib/context";
import { loose } from "@/lib/loose";
import { csvLine } from "@/lib/csv";
import { assetQuery, ownFields, ownValue } from "@/lib/facilities/asset-list";
import { assetStatusLabel } from "@/lib/facilities/labels";
import { withPeople, staffLink } from "@/lib/attach-people";

type Row = { unit_id: number; code: string; name: string; category: string | null; sub_category: string | null; status: string; serial_no: string | null; purchase_date: string | null; purchase_value: number | null;
  warranty_to: string | null; amc_to: string | null; insured_to: string | null; extra: Record<string, string> | null; facility: { name: string } | null; holder: { full_name: string } | null };

// The register as a file, with the filters on screen. Row rules decide which assets come back.
export async function GET(req: Request) {
  const ctx = await getOpsCtx();
  if (!seesArea(ctx, "assets") && !seesArea(ctx, "facilities")) return new Response("Not found", { status: 404 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const db = loose(ctx.db);
  const columns = "unit_id, code, name, category, sub_category, status, serial_no, purchase_date, purchase_value, warranty_to, amc_to, insured_to, extra, assigned_staff_id, facility:facility!facility_id(name)";
  const rows: Row[] = [];
  for (let at = 0; at < 20000; at += 1000) {
    const { data, error } = await withPeople(db, assetQuery(db, columns, sp).q.order("code").range(at, at + 999), [staffLink("assigned_staff_id", "holder")]);
    if (error) return new Response("The list could not be made. Try again.", { status: 500 });
    rows.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  const fields = await ownFields(db);
  // one column for each field name, whichever category it belongs to
  const names = [...new Set(fields.map((f) => f.name))];
  const units = new Map(ctx.units.map((u) => [u.id, u.name]));
  const lines = [csvLine(["Tag", "Asset", "Category", "Sub-category", "Where", "Status", "Issued to", "Serial no.", "Bought on", "Cost", "Warranty until", "AMC until", "Insured until", ...names]),
    ...rows.map((r) => csvLine([r.code, r.name, r.category, r.sub_category, r.facility?.name ?? units.get(r.unit_id), assetStatusLabel(r.status), r.holder?.full_name, r.serial_no, r.purchase_date,
      r.purchase_value == null ? "" : Number(r.purchase_value), r.warranty_to, r.amc_to, r.insured_to,
      ...names.map((n) => { const f = fields.find((x) => x.name === n && x.category.trim().toLowerCase() === (r.category ?? "").trim().toLowerCase()); return f ? ownValue(f, r.extra?.[String(f.id)] ?? "") : ""; })]))];
  return new Response("\uFEFF" + lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="assets.csv"`, "Cache-Control": "private, no-store" },
  });
}
