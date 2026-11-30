import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { presignGetNamed, storageReady } from "@/lib/r2";

const safeKey = (k: unknown): k is string => typeof k === "string" && /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,399}$/.test(k) && !k.includes("..");

// Opens a receipt through a short-lived link. The database function decides who may open it (the claimant,
// the approver, HR, payroll) and logs the opening; the key must also belong to this organisation.
export async function GET(_: NextRequest, { params }: { params: Promise<{ line: string }> }) {
  const { line } = await params;
  if (!/^\d+$/.test(line) || !storageReady()) return new NextResponse("Not found", { status: 404 });
  const { db, org } = await getCtx();
  const { data } = await loose(db).rpc("claim_receipt", { p_line: Number(line) });
  if (!data || !safeKey(data.key) || !data.key.startsWith(`hr/${org.id}/`)) return new NextResponse("Not found", { status: 404 });
  const url = await presignGetNamed(data.key, data.name || "receipt");
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, no-store" } });
}
