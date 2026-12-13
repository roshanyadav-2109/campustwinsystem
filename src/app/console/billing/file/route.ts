import { NextResponse, type NextRequest } from "next/server";
import { getConsoleUser, logActivity } from "@/lib/support";
import { fileStore } from "@/lib/files/store";
import { fileOk } from "@/lib/billing";

// Opens a payment proof or PO file: only for someone who sees billing, and only a key a payment or PO really names.
export async function GET(req: NextRequest) {
  const u = await getConsoleUser();
  const key = req.nextUrl.searchParams.get("key") ?? "";
  if (!u || !/^console\/billing\/[A-Za-z0-9._-]{1,120}$/.test(key) || !(await fileOk(u.email, key))) return new NextResponse("Not found.", { status: 404 });
  const store = await fileStore("private");
  const o = store ? await store.get(key) : null;
  if (!o) return new NextResponse("Not found.", { status: 404 });
  await logActivity(u, "billing", "opened billing file", key);
  const type = key.endsWith(".pdf") ? "application/pdf" : key.endsWith(".png") ? "image/png" : key.endsWith(".webp") ? "image/webp" : "image/jpeg";
  return new NextResponse(o.body, { headers: { "content-type": type, "cache-control": "private, no-store", "content-disposition": "inline" } });
}
