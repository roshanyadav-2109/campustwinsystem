import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { peopleOf, programmesOf } from "@/lib/data";
import { SLOT_KIND, type Slot } from "@/lib/selection";
import { isPast } from "@/lib/leads";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { SlotFields } from "./slot-fields";
import { saveSlot } from "../actions";

export const metadata = { title: "Tests and interviews" };
export const dynamic = "force-dynamic";

// Entrance tests, interviews and group discussions of the current cycle: upcoming first, then past ones.
export default async function Slots() {
  const ctx = await requireOffice();
  const db = loose(ctx.db);
  const [{ data }, { data: bk }, programmes, people] = await Promise.all([
    db.from("slot").select("id, kind, programme_id, title, starts_at, ends_at, venue, online_link, capacity, panel, criteria, is_open").eq("org_id", ctx.org.id).order("starts_at", { ascending: true }).limit(500),
    db.from("booking").select("slot_id").eq("org_id", ctx.org.id).neq("status", "cancelled").limit(20000),
    programmesOf(ctx), peopleOf(ctx),
  ]);
  const slots = (data ?? []) as Slot[];
  const booked = new Map<number, number>();
  for (const b of (bk ?? []) as { slot_id: number }[]) booked.set(b.slot_id, (booked.get(b.slot_id) ?? 0) + 1);
  const upcoming = slots.filter((s) => !isPast(s.ends_at ?? s.starts_at));
  const past = slots.filter((s) => isPast(s.ends_at ?? s.starts_at)).reverse();
  const prog = (id: number | null) => (id == null ? "Every programme" : programmes.find((p) => p.id === id)?.name ?? "A programme");
  const names = (ids: string[]) => ids.map((i) => people.find((p) => p.user_id === i)).filter(Boolean).map((p) => p!.name || p!.email).join(", ");
  const table = (list: Slot[]) => (
    <Table head={[{ label: "Name" }, { label: "Kind" }, { label: "Programme" }, { label: "When" }, { label: "Where" }, { label: "Booked", right: true }, { label: "Panel" }]}>
      {list.map((s) => (
        <tr key={s.id} className="align-top">
          <td className={td}><Link href={`/selection/slots/${s.id}`} className={linkCls}>{s.title}</Link>{!s.is_open && <span className="block text-[12.5px] text-cx-muted">Office books only</span>}</td>
          <td className={td}>{SLOT_KIND[s.kind]}</td>
          <td className={td}>{prog(s.programme_id)}</td>
          <td className={td}>{fmtWhen(s.starts_at)}</td>
          <td className={td}>{[s.venue, s.online_link ? "Online" : ""].filter(Boolean).join(" · ")}</td>
          <td className={`${td} text-right tabular-nums`}>{booked.get(s.id) ?? 0} / {s.capacity}</td>
          <td className={td}>{names(s.panel) || <span className="text-cx-muted">None</span>}</td>
        </tr>
      ))}
    </Table>
  );
  return (
    <div className="max-w-[1180px] space-y-4">
      <PageHeader title="Tests and interviews" sub="Entrance tests, interviews and group discussions. Applicants book an open slot in their portal." />
      <Section title="Coming up" flush>{upcoming.length ? table(upcoming) : <Empty>Nothing is planned yet.</Empty>}</Section>
      {past.length > 0 && <Section title="Past" flush>{table(past)}</Section>}
      {ctx.isHead && (
        <Section title="Add a slot">
          <ActionForm action={saveSlot} className="space-y-3"><SlotFields programmes={programmes} people={people} /><Submit className={btnPrimary} pending="Adding">Add slot</Submit></ActionForm>
        </Section>
      )}
    </div>
  );
}
