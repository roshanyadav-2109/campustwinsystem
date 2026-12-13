import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { can, getConsoleUser, logActivity } from "@/lib/support";
import { fileStore } from "@/lib/files/store";

// A cheque / transfer proof or a purchase order file (Billing, Owner, Admin): kept in our private store under
// console/billing/, never public. The payment or PO saved next names the key; only then can it be opened (file/route.ts).
const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX = 5 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const u = await getConsoleUser();
  if (!u || !can(u, "money.manage")) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file." }, { status: 400 });
  const ext = TYPES[(file.type || "").toLowerCase()];
  if (!ext) return NextResponse.json({ error: "A PDF or a photo (JPG, PNG, WebP), please." }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: "The file is over 5 MB." }, { status: 400 });
  const store = await fileStore("private");
  if (!store) return NextResponse.json({ error: "File storage is not set up here." }, { status: 503 });
  const key = `console/billing/${new Date().toISOString().slice(0, 10)}-${randomBytes(12).toString("hex")}.${ext}`;
  if (!(await store.put(key, await file.arrayBuffer(), file.type))) return NextResponse.json({ error: "Could not store the file. Try again." }, { status: 502 });
  await logActivity(u, "billing", "uploaded billing file", key, { name: file.name.slice(0, 120), size: file.size });
  return NextResponse.json({ key });
}
