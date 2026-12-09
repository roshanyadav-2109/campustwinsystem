import Link from "next/link";
import { hostelScope } from "@/lib/hostel/data";
import { todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, inputBase, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { allot, moveBed, removeRoom, saveRoom, vacate } from "../actions";
import { HostelFrame, Hidden, NoHostel } from "../parts";

export const metadata = { title: "Rooms and beds" };

type Occ = { allocation_id: number; bed: number; student_id: number; name: string; adm: string; from: string; to: string | null };
type Room = { room_id: number; name: string; floor: number | null; beds: number; block_unit_id: number | null; block_name: string | null; can_edit: boolean; occupants: Occ[] };
type Found = { student_id: number; name: string; admission_no: string; class_label: string | null; hostel: string | null; room: string | null; bed: number | null };

// Rooms and beds of the chosen hostel (block staff: their block's rooms only): give a bed, move, move out; heads add rooms.
export default async function Rooms({ searchParams }: { searchParams: Promise<{ h?: string; b?: string; q?: string; bed?: string }> }) {
  const sp = await searchParams;
  const s = await hostelScope(sp);
  if (!s.hostel) return <><PageHeader title="Rooms and beds" /><NoHostel /></>;
  const q = (sp.q ?? "").trim().slice(0, 60);
  const [{ data: rr }, found] = await Promise.all([
    s.ldb.rpc("ops_hostel_rooms", { p_hostel: s.hostel.hostel_id }),
    q.length >= 2 && s.canAct ? s.ldb.rpc("ops_hostel_find_students", { p_q: q }) : Promise.resolve({ data: [] as Found[] }),
  ]);
  const rooms = ((rr ?? []) as Room[]).filter((r) => !s.block || r.block_unit_id === s.block);
  const results = (found.data ?? []) as Found[];
  const free = rooms.filter((r) => r.can_edit).flatMap((r) => Array.from({ length: r.beds }, (_, i) => i + 1)
    .filter((bed) => !r.occupants.some((o) => o.bed === bed)).map((bed) => ({ room: r.room_id, bed, label: `${r.block_name ? r.block_name + " · " : ""}${r.name} bed ${bed}` })));
  const groups = [...new Set(rooms.map((r) => r.block_name ?? ""))];
  const taken = rooms.reduce((n, r) => n + r.occupants.length, 0); const beds = rooms.reduce((n, r) => n + r.beds, 0);
  const today = todayIST();
  // "Give" on a free bed keeps that bed chosen while the student is found
  const bed = free.some((f) => `${f.room}:${f.bed}` === sp.bed) ? sp.bed! : "";
  const bedLabel = free.find((f) => `${f.room}:${f.bed}` === bed)?.label;

  return (
    <>
      <PageHeader title="Rooms and beds" sub={`${s.hostel.name}: ${taken} of ${beds} beds taken. A bed cannot be given twice, and a student holds one bed at a time.`} />
      <HostelFrame s={s} at="/rooms" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          {rooms.length === 0 && <Section><Empty>No rooms yet.{s.isHead ? " Add the rooms on the right." : " The hostel head adds rooms."}</Empty></Section>}
          {groups.map((g) => (
            <Section key={g || "none"} title={g || (s.blocks.length ? "Not in a block" : "Rooms")} flush>
              <ul className="divide-y divide-cx-line">
                {rooms.filter((r) => (r.block_name ?? "") === g).map((r) => (
                  <li key={r.room_id} className="px-5 py-3">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="text-[14px] font-medium text-cx-text">{r.name}</span>
                      <span className="text-[12.5px] text-cx-muted">{r.floor !== null ? `floor ${r.floor} · ` : ""}{r.occupants.length} of {r.beds} beds</span>
                    </div>
                    <ul className="mt-1.5 space-y-1.5">
                      {Array.from({ length: r.beds }, (_, i) => i + 1).map((bed) => {
                        const o = r.occupants.find((x) => x.bed === bed);
                        return (
                          <li key={bed} className="flex flex-wrap items-center gap-2 text-[13px]">
                            <span className="w-12 text-cx-muted">Bed {bed}</span>
                            {o ? (
                              <>
                                <span className="min-w-32 flex-1 text-cx-text">{o.name} <span className="text-cx-muted">· {o.adm}{o.to ? ` · leaving ${o.to}` : ""}</span></span>
                                {r.can_edit && s.canAct && (
                                  <>
                                    <ActionForm action={moveBed} className="flex flex-wrap items-center gap-1.5">
                                      <Hidden name="allocation" value={o.allocation_id} />
                                      <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">New bed <select name="target" required aria-label="New bed" className={`${inputBase} w-44`} defaultValue="">
                                        <option value="">Move to…</option>{free.map((f) => <option key={`${f.room}:${f.bed}`} value={`${f.room}:${f.bed}`}>{f.label}</option>)}
                                      </select></label>
                                      <input type="date" name="on" aria-label="From" defaultValue={today} className={`${inputBase} w-36`} />
                                      <Submit className={btnGhost} pending="Moving">Move</Submit>
                                    </ActionForm>
                                    <ActionForm action={vacate}><Hidden name="allocation" value={o.allocation_id} /><Hidden name="on" value={today} /><Submit className={btnQuiet} pending="Saving">Move out today</Submit></ActionForm>
                                  </>
                                )}
                              </>
                            ) : (
                              <>
                                <span className="flex-1 text-cx-faint">Free</span>
                                {r.can_edit && s.canAct && <Link href={`/hostel/rooms${s.qs}&bed=${r.room_id}:${bed}${q ? `&q=${encodeURIComponent(q)}` : ""}#give`} className="text-[13px] text-cx-link hover:underline">Give</Link>}
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {s.isHead && r.can_edit && (
                      <details className="mt-2 text-[13px]"><summary className="cursor-pointer text-cx-muted">Change room</summary>
                        <div className="mt-2 flex flex-wrap items-end gap-2">
                          <ActionForm action={saveRoom} className="flex flex-wrap items-end gap-2">
                            <Hidden name="id" value={r.room_id} /><Hidden name="hostel" value={s.hostel!.hostel_id} />
                            <div><label className={labelCls}>Name</label><input required name="name" defaultValue={r.name} maxLength={30} className={`${inputBase} w-28`} /></div>
                            <div><label className={labelCls}>Beds</label><input required name="beds" type="number" min={1} max={40} defaultValue={r.beds} className={`${inputBase} w-20`} /></div>
                            <div><label className={labelCls}>Floor</label><input name="floor" type="number" min={-2} max={60} defaultValue={r.floor ?? ""} className={`${inputBase} w-20`} /></div>
                            {s.blocks.length > 0 && <div><label className={labelCls}>Block</label>
                              <select name="block" defaultValue={r.block_unit_id ?? ""} className={`${inputBase} w-36`}><option value="">None</option>{s.blocks.map((b) => <option key={b.unit_id} value={b.unit_id}>{b.name}</option>)}</select></div>}
                            <Submit className={btnGhost} pending="Saving">Save</Submit>
                          </ActionForm>
                          {r.occupants.length === 0 && <ActionForm action={removeRoom}><Hidden name="id" value={r.room_id} /><Submit className={btnQuiet} pending="Removing">Remove room</Submit></ActionForm>}
                        </div>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          ))}
        </div>
        <div className="space-y-4">
          {s.canAct && (
            <div id="give"><Section title="Give a bed" desc={bedLabel ? `${bedLabel}: now find the student.` : "Tap Give on a free bed, or find the student first."}>
              <form className="mb-3 flex gap-2" action="/hostel/rooms">
                <Hidden name="h" value={s.hostel.hostel_id} /><Hidden name="b" value={s.block} />{bed && <Hidden name="bed" value={bed} />}
                <input name="q" defaultValue={q} autoFocus={!!bed && !q} placeholder="Student name or admission no." aria-label="Find a student" className={`${inputBase} min-w-0 flex-1`} />
                <button className={btnGhost}>Find</button>
              </form>
              {q.length >= 2 && !results.length && <p className="mb-3 text-[13px] text-cx-muted">No student found.</p>}
              {results.length > 0 && (
                <ActionForm action={allot} className="space-y-3">
                  <div><label className={labelCls} htmlFor="student">Student</label>
                    <select id="student" name="student" className={inputCls} required>
                      {results.map((r) => <option key={r.student_id} value={r.student_id} disabled={!!r.room}>{r.name} · {r.admission_no}{r.class_label ? ` · ${r.class_label}` : ""}{r.room ? ` (has ${r.hostel} ${r.room})` : ""}</option>)}
                    </select></div>
                  <div><label className={labelCls} htmlFor="bedpick">Bed</label>
                    <BedPick free={free} chosen={bed} /></div>
                  <div><label className={labelCls} htmlFor="from">From</label><input id="from" name="from" type="date" defaultValue={today} className={inputCls} /></div>
                  <Submit className={`${btnPrimary} w-full`} pending="Saving">Give the bed</Submit>
                  <p className="text-[12px] text-cx-faint">A student who already has a bed is moved with Move instead.</p>
                </ActionForm>
              )}
            </Section></div>
          )}
          {s.isHead && (
            <Section title="Add a room">
              <ActionForm action={saveRoom} className="space-y-3" reset>
                <Hidden name="hostel" value={s.hostel.hostel_id} />
                <div><label className={labelCls} htmlFor="rname">Room</label><input id="rname" name="name" maxLength={30} required className={inputCls} placeholder="G-12" /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label className={labelCls} htmlFor="rbeds">Beds</label><input required id="rbeds" name="beds" type="number" min={1} max={40} defaultValue={2} className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="rfloor">Floor</label><input id="rfloor" name="floor" type="number" min={-2} max={60} className={inputCls} /></div>
                </div>
                {s.blocks.length > 0 && <div><label className={labelCls} htmlFor="rblock">Block</label>
                  <select id="rblock" name="block" className={inputCls} defaultValue={s.block ?? ""}><option value="">None</option>{s.blocks.map((b) => <option key={b.unit_id} value={b.unit_id}>{b.name}</option>)}</select></div>}
                <Submit className={`${btnPrimary} w-full`} pending="Adding">Add room</Submit>
                <p className="text-[12px] text-cx-faint">Blocks are added under Units, inside this hostel.</p>
              </ActionForm>
            </Section>
          )}
        </div>
      </div>
    </>
  );
}

// room and bed travel as one value "room:bed"; split into the two fields the action expects
function BedPick({ free, chosen }: { free: { room: number; bed: number; label: string }[]; chosen: string }) {
  return (
    <>
      <select id="bedpick" name="roombed" className={inputCls} required defaultValue={chosen || undefined}>{free.map((f) => <option key={`${f.room}:${f.bed}`} value={`${f.room}:${f.bed}`}>{f.label}</option>)}</select>
      {free.length === 0 && <p className="mt-1 text-[12px] text-cx-bad">No free bed in your rooms.</p>}
    </>
  );
}
