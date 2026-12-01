import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/context";
import { TEMPLATE } from "@/lib/import";

// The student import template (CSV). Office only.
export async function GET() {
  await requireStaff();
  return new NextResponse(TEMPLATE, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="students-template.csv"', "Cache-Control": "private, no-store" },
  });
}
