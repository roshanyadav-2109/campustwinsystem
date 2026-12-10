import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { ACX_ALL_TYPES } from "@/lib/acx";

// POST /api/export/accounting: the TallyPrime XML or Zoho Books CSV (0947). A POST because it records the export and marks what
// went out (fin.acx_run / fin.acx_masters decide who may and what is sent). The file is made on the fly; nothing is stored.
// part=vouchers: target, from, to, types (repeated), campus ("" all, "none" no campus, or an id), only_new, own_names.
// part=masters: target, opening_on (optional date).
// A refusal goes back to the export screen with the reason.
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(req: Request) {
  const { db, org } = await getCtx();
  const f = await req.formData();
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const target = s("target") === "zoho" ? "zoho" : "tally";
  const back = new URL("/export", req.url);
  const fail = (msg: string) => {
    for (const k of ["from", "to", "campus"]) if (s(k)) back.searchParams.set(k, s(k));
    for (const t of f.getAll("types")) back.searchParams.append("types", String(t));
    if (s("part") !== "masters") back.searchParams.set("go", "1");
    back.searchParams.set("only_new", s("only_new") === "1" ? "1" : "0");
    back.searchParams.set("error", msg.slice(0, 300));
    return Response.redirect(back, 303);
  };

  let res: { data: { file: string; file_name: string; mime: string; hash: string } | null; error: { message: string } | null };
  if (s("part") === "masters") {
    const opening = s("opening_on");
    if (opening && !DAY.test(opening)) return fail("The opening balance date is not a date.");
    res = await loose(db).rpc("acx_masters", { p_org: org.id, p_target: target, p_opening_on: opening || null });
  } else {
    const from = s("from"), to = s("to");
    if (!DAY.test(from) || !DAY.test(to)) return fail("Choose the dates.");
    const types = f.getAll("types").map(String).filter((t) => ACX_ALL_TYPES.has(t));
    if (!types.length) return fail("Choose at least one voucher type.");
    const c = s("campus");
    const campus = c === "none" ? 0 : /^\d+$/.test(c) ? Number(c) : null;
    res = await loose(db).rpc("acx_run", {
      p_org: org.id, p_target: target, p_from: from, p_to: to, p_types: types, p_campus: campus,
      p_only_new: s("only_new") === "1", p_own_names: s("own_names") === "1",
    });
  }
  if (res.error || !res.data) return fail(friendly(res.error?.message));
  const { file, file_name, mime, hash } = res.data;
  return new Response(file, {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `attachment; filename="${file_name.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
      "Cache-Control": "no-store",
      "X-Content-SHA256": hash,
    },
  });
}
