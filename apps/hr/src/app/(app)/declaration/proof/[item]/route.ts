import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { presignGetNamed, storageReady } from "@/lib/r2";

const safeKey = (k: unknown): k is string => typeof k === "string" && /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,399}$/.test(k) && !k.includes("..");

// Opens a tax proof through a short-lived link, after row security has said this person (the employee,
// payroll, the HR Head, Accounts) may read the declaration. The key must be in this organisation's storage.
export async function GET(_: NextRequest, { params }: { params: Promise<{ item: string }> }) {
  const { item } = await params;
  if (!/^\d+$/.test(item) || !storageReady()) return new NextResponse("Not found", { status: 404 });
  const { db: sdb, org } = await getCtx();
  const db = loose(sdb);
  const { data: i } = await db.from("tax_decl_item").select("proof_key, code, employee_id").eq("org_id", org.id).eq("id", Number(item)).maybeSingle();
  if (!i || !i.proof_key || !safeKey(i.proof_key) || !i.proof_key.startsWith(`hr/${org.id}/${i.employee_id}/`)) return new NextResponse("Not found", { status: 404 });
  await db.rpc("log_view", { p_org: org.id, p_entity: "tax_proof", p_entity_id: item, p_label: null });
  const url = await presignGetNamed(i.proof_key, "Tax proof " + i.code);
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, no-store" } });
}
