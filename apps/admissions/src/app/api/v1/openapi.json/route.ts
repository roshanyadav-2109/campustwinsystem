import { NextResponse, type NextRequest } from "next/server";
import { openApi } from "@/lib/api-spec";

// Public description of the open API (no data, no key needed).
export function GET(req: NextRequest) {
  return NextResponse.json(openApi(req.nextUrl.origin), { headers: { "Cache-Control": "public, max-age=3600" } });
}
