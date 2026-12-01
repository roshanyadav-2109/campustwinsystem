import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { istShort } from "@/lib/drive";
import { PageHeader, Section, btnGhost } from "@/components/ui";
import { RoundCheckin } from "@/components/round-checkin";
import { checkIn } from "../../../actions";

export const metadata = { title: "Check-in" };
export const dynamic = "force-dynamic";

export default async function CheckinPage({ params }: { params: Promise<{ id: string; round: string }> }) {
  const c = await getCtx();
  if (!c.isStaff) redirect("/home");
  const p = await params;
  const id = Number(p.id), rid = Number(p.round);
  if (!Number.isInteger(id) || !Number.isInteger(rid)) notFound();
  const L = loose(c.db);
  const { data: r } = await L.from("round").select("id, name, seq, starts_at, venue, drive_id").eq("id", rid).eq("drive_id", id).maybeSingle();
  if (!r) notFound();
  const [apps, checks] = await Promise.all([
    L.rpc("applications_list", { p_org: c.org.id, p_drive: id, p_limit: 500 }),
    L.from("round_checkin").select("application_id").eq("round_id", rid),
  ]);
  const done = new Set(((checks.data ?? []) as { application_id: number }[]).map((x) => x.application_id));
  const people = ((apps.data ?? []) as { id: number; full_name: string; roll_number: string; status: string }[])
    .filter((a) => a.status === "registered" || a.status === "shortlisted")
    .map((a) => ({ id: a.id, name: a.full_name, roll: a.roll_number, checked: done.has(a.id) }));
  return (
    <div className="max-w-[720px] space-y-4">
      <PageHeader title={`Check-in: ${r.name}`} sub={`${r.starts_at ? istShort(r.starts_at) : ""}${r.venue ? ` · ${r.venue}` : ""} · ${done.size} of ${people.length} checked in`}>
        <Link href={`/office/drives/${id}#round-${rid}`} className={btnGhost}>Back to the drive</Link>
      </PageHeader>
      <Section title="Students" desc="Each student shows a QR code on their application page (My applications). Scan it, type the code under it, or tick the student.">
        <RoundCheckin roundId={rid} people={people} checkIn={checkIn} />
      </Section>
    </div>
  );
}
