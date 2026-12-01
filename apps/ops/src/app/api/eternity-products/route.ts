/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import { getOpsCtx } from "@/lib/context";

// Products this person can open at this institution, for the product switcher (public.link_switcher, 0563).
// Operations runs on the CampusTwin campus, so the database uses the current campus, not an org id.
export async function GET() {
  const { db } = await getOpsCtx();
  const { data } = await (db as any).schema("public").rpc("link_switcher", { p_product: "ops", p_org: null });
  return NextResponse.json(Array.isArray(data) ? data : [], { headers: { "cache-control": "private, no-store" } });
}
