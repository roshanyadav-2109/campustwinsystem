import { sessionOf } from "@/lib/session";
import { YearPicker } from "@/components/year-picker";
import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { peopleOf, programmesOf } from "@/lib/data";
import { SLOT_KIND, type Slot } from "@/lib/selection";
import { isPast } from "@/lib/leads";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, Meter, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Panel } from "@/components/panel";
import { Staff } from "@/components/people";
import { Face } from "@/components/dash/marks";
import { SlotFields } from "./slot-fields";
import { saveSlot } from "../actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneSlots } from "@/phone/selection/slots";

export const metadata = { title: "Tests and interviews" };
export const dynamic = "force-dynamic";

const KIND_TONE = { test: "info", interview: "violet", gd: "warn" } as const;

// Entrance tests, interviews and group discussions of the current cycle: upcoming first, then past ones.
export default async function Slots() {
  const ctx = await requireOffice();
  const db = loose(ctx.db);
  const [{ data }, { data: bk }, programmes, people] = await Promise.all([
    db.from("slot").select("id, kind, programme_id, title, starts_at, ends_at, venue, online_link, capacity, panel, criteria, is_open").eq("org_id", ctx.org.id).eq("cycle_id", (await sessionOf(ctx))?.id ?? -1).order("starts_at", { ascending: true }).limit(500),
    db.from("booking").select("slot_id").eq("org_id", ctx.org.id).neq("status", "cancelled").limit(20000),
    programmesOf(ctx), peopleOf(ctx),
  ]);
  const slots = (data ?? []) as Slot[];
  const booked = new Map<number, number>();
  for (const b of (bk ?? []) as { slot_id: number }[]) booked.set(b.slot_id, (booked.get(b.slot_id) ?? 0) + 1);
  const upcoming = slots.filter((s) => !isPast(s.ends_at ?? s.starts_at));
  const past = slots.filter((s) => isPast(s.ends_at ?? s.starts_at)).reverse();
  const prog = (id: number | null) => (id == null ? "Every programme" : programmes.find((p) => p.id === id)?.name ?? "A programme");
  const names = (ids: string[]) => ids.map((i) => people.find((p) => p.user_id === i)).filter(Boolean).map((p) => p!.name || p!.email);
  const panel = (ids: string[]) => {
    const n = names(ids);
    if (n.length < 2) return <Staff name={n[0]} none="Nobody" />;
    return <span className="flex items-center gap-1" title={n.join(", ")}>{n.slice(0, 4).map((x) => <Face key={x} name={x} />)}{n.length > 4 && <span className="text-[12.5px] text-cx-muted">+{n.length - 4}</span>}<span className="sr-only">{n.join(", ")}</span></span>;
  };
  const table = (list: Slot[]) => (
    <Table head={[{ label: "Name" }, { label: "When" }, { label: "Programme", hide: true }, { label: "Where", hide: true }, { label: "Booked", width: "150px" }, { label: "Panel", hide: true }]}>
      {list.map((s) => (
        <tr key={s.id}>
          <td className={td}>
            <Link href={`/selection/slots/${s.id}`} className={linkCls}>{s.title}</Link>
            <span className="mt-1 flex flex-wrap items-center gap-1.5"><Chip tone={KIND_TONE[s.kind as keyof typeof KIND_TONE] ?? "off"}>{SLOT_KIND[s.kind]}</Chip>{!s.is_open && <Chip tone="off">Office books</Chip>}</span>
          </td>
          <td className={td}>{fmtWhen(s.starts_at)}</td>
          <td className={tdHide}>{prog(s.programme_id)}</td>
          <td className={tdHide}>{s.venue}{s.online_link && <span className="block text-[12.5px] text-cx-muted">Online</span>}</td>
          <td className={td}><Meter value={booked.get(s.id) ?? 0} of={s.capacity} /></td>
          <td className={tdHide}>{panel(s.panel)}</td>
        </tr>
      ))}
    </Table>
  );
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Tests and interviews"><YearPicker />
        <Link href="/selection/tests" className={btnGhost}>Online tests</Link>
        {ctx.isHead && (
          <Panel button="Add slot" title="Add a slot" className={btnPrimary} wide>
            <ActionForm action={saveSlot} className="space-y-3"><SlotFields programmes={programmes} people={people} /><Submit className={btnPrimary} pending="Adding">Add slot</Submit></ActionForm>
          </Panel>
        )}
      </PageHeader>
      {phone ? <PhoneSlots upcoming={upcoming} past={past} booked={booked} /> : <div className="space-y-4">
        <Section title="Coming up" flush>{upcoming.length ? table(upcoming) : <Empty>Nothing is planned yet</Empty>}</Section>
        {past.length > 0 && <Section title="Past" flush>{table(past)}</Section>}
      </div>}
    </div>
  );
}
