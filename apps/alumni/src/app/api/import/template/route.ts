import { TEMPLATE } from "@/lib/import";

export async function GET() {
  return new Response(TEMPLATE, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="alumni-import-template.csv"', "Cache-Control": "public, max-age=3600" } });
}
