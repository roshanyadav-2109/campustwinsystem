/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";

// Products this person can open at this institution, for the product switcher (public.link_switcher, 0563).
export async function GET() {
  const { db, org } = await getCtx();
  const { data } = await (db as any).schema("public").rpc("link_switcher", { p_product: "placement", p_org: org.id });
  // The demo build (investor demo) shows only CampusTwin, Finance, HRMS, Alumni and Placement: no Operations, no Desk.
  const list = (Array.isArray(data) ? data : []) as { product?: string }[];
  const shown = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" ? list.filter((i) => i.product !== "ops" && i.product !== "desk") : list;
  return NextResponse.json(shown, { headers: { "cache-control": "private, no-store" } });
}
