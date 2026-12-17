import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { peopleOf } from "@/lib/data";
import { STAGE_NAME } from "@/lib/leads";
import { logAccess } from "@/lib/access";
import { csvCell } from "@/lib/csv";

export const dynamic = "force-dynamic";

type Row = {
  lead_no: string; full_name: string; phone: string | null; email: string | null; city: string | null; state: string | null; stage: string; temperature: string | null; score: number;
  owner_id: string | null; next_follow_up_at: string | null; created_at: string; programme: { code: string; name: string } | null; source: { name: string } | null;
};
const MAX = 10000, STEP = 1000;

// The enquiries list as a CSV file (up to 10,000 rows), with the same filters as the list. Read with the person's own session, so
// they get only what they may see. The export is written to the access log.
export async function GET(req: NextRequest) {
  const ctx = await getCtx();
  if (!ctx.isOffice) return new NextResponse("Not found", { status: 404 });
  const sp = req.nextUrl.searchParams;
  const db = loose(ctx.db);
  const [people, { data: cyc }] = await Promise.all([
    peopleOf(ctx),
    db.from("cycle").select("id, name").eq("org_id", ctx.org.id).eq("is_current", true).maybeSingle(),
  ]);
  const cycle = cyc as { id: number; name: string } | null;
  const names = new Map(people.map((p) => [p.user_id, p.name]));
  const term = (sp.get("q") ?? "").replace(/[%,()*\\]/g, " ").trim().slice(0, 60);
  const stage = sp.get("stage") ?? "", programme = sp.get("programme") ?? "", source = sp.get("source") ?? "", owner = sp.get("owner") ?? "";
  const rows: Row[] = [];
  for (let from = 0; from < MAX; from += STEP) {
    let q = db.from("lead")
      .select("lead_no, full_name, phone, email, city, state, stage, temperature, score, owner_id, next_follow_up_at, created_at, programme:programme!lead_programme_id_fkey(code, name), source:source!lead_source_id_fkey(name)")
      .eq("org_id", ctx.org.id).is("merged_into", null);
    if (cycle) q = q.eq("cycle_id", cycle.id);
    if (term) {
      const digits = term.replace(/\D/g, "");
      q = q.or([`full_name.ilike.%${term}%`, `lead_no.ilike.%${term}%`, `email.ilike.%${term}%`, ...(digits.length >= 4 ? [`phone.like.%${digits.slice(-10)}%`] : [])].join(","));
    }
    if (stage && STAGE_NAME[stage]) q = q.eq("stage", stage);
    if (/^\d+$/.test(programme)) q = q.eq("programme_id", Number(programme));
    if (/^\d+$/.test(source)) q = q.eq("source_id", Number(source));
    if (owner === "me") q = q.eq("owner_id", ctx.userId);
    else if (owner === "none") q = q.is("owner_id", null);
    else if (/^[0-9a-f-]{36}$/i.test(owner)) q = q.eq("owner_id", owner);
    const { data, error } = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + STEP - 1);
    if (error) return new NextResponse("The list could not be read.", { status: 500 });
    const part = (data ?? []) as Row[];
    rows.push(...part);
    if (part.length < STEP) break;
  }
  await logAccess(ctx, "export", "lead:", `Enquiries list (${rows.length} rows${cycle ? `, cycle ${cycle.name}` : ""})`);
  const lines = [["number", "name", "phone", "email", "city", "state", "programme", "source", "stage", "temperature", "score", "counsellor", "next_follow_up", "created"].join(",")];
  for (const r of rows) {
    lines.push([r.lead_no, r.full_name, r.phone, r.email, r.city, r.state, r.programme ? `${r.programme.code} ${r.programme.name}` : "", r.source?.name, STAGE_NAME[r.stage] ?? r.stage,
      r.temperature, r.score, r.owner_id ? names.get(r.owner_id) ?? "Former staff" : "", r.next_follow_up_at, r.created_at].map(csvCell).join(","));
  }
  return new NextResponse("\uFEFF" + lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="enquiries.csv"', "Cache-Control": "no-store" },
  });
}
