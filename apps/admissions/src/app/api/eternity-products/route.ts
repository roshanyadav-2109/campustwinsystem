/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";

// Products this person can open at this institution, for the product switcher (public.link_switcher, 0563; Admissions since 1040).
export async function GET() {
  const { db, org } = await getCtx();
  const { data } = await (db as any).schema("public").rpc("link_switcher", { p_product: "admissions", p_org: org.id });
  return NextResponse.json(Array.isArray(data) ? data : [], { headers: { "cache-control": "private, no-store" } });
}
