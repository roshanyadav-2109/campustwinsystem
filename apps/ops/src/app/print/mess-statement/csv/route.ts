import { messScope, monthStart } from "@/lib/mess/data";
import { todayIST } from "@/lib/format";

type Line = { on_date: string; meal: string; students: number; guests: number; heads: number; rate: number | null; amount: number; caterer: string | null };
const cell = (v: unknown) => { const t = String(v ?? ""); return /[",\n]/.test(t) || /^[=+\-@]/.test(t) ? `"${t.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : t; };

// The caterer statement as a CSV file (opens in Excel).
export async function GET(req: Request) {
  const url = new URL(req.url);
  const s = await messScope({ m: url.searchParams.get("m") ?? undefined });
  if (!s.mess) return new Response("Not found", { status: 404 });
  const asked = url.searchParams.get("month") ?? "";
  const month = /^\d{4}-\d{2}-01$/.test(asked) ? asked : monthStart(todayIST());
  const { data } = await s.ldb.rpc("ops_mess_vendor_statement", { p_mess: s.mess.unit_id, p_month: month });
  const rows = (data ?? []) as Line[];
  const csv = [["Day", "Meal", "Students", "Guests", "Heads", "Rate", "Amount", "Caterer"].join(","),
    ...rows.map((l) => [l.on_date, l.meal, l.students, l.guests, l.heads, l.rate ?? "", l.amount, l.caterer ?? ""].map(cell).join(","))].join("\n");
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="caterer-${month.slice(0, 7)}.csv"`, "cache-control": "private, no-store" } });
}
