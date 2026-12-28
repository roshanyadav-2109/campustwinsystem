import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { programmesOf } from "@/lib/data";
import { sessionsOf, type Session } from "@/lib/session";
import { Section, Table, td, tdHide, Chip, Empty, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { onPhone } from "@/phone/on-phone";
import { PhoneSessions } from "@/phone/settings/sessions";
import { saveCycle } from "../../setup/actions";
import { lockSession } from "./actions";
import { CarryForm } from "./carry-form";

export const metadata = { title: "Sessions" };
export const dynamic = "force-dynamic";

type Count = { id: number; people: number; applied: number; admitted: number; lost: number };

function Fields({ s }: { s?: Session }) {
  const k = s?.id ?? "new";
  return (
    <>
      {s && <input type="hidden" name="id" value={s.id} />}
      <div><label htmlFor={`sn-${k}`} className={labelCls}>Session</label><input id={`sn-${k}`} name="name" required minLength={2} maxLength={40} placeholder="2028-29" defaultValue={s?.name} className={inputCls} /></div>
      <div className="grid grid-cols-2 gap-3">
        <div><label htmlFor={`so-${k}`} className={labelCls}>Opens</label><input id={`so-${k}`} name="opens_on" type="date" defaultValue={s?.opens_on ?? ""} className={inputCls} /></div>
        <div><label htmlFor={`sc-${k}`} className={labelCls}>Closes</label><input id={`sc-${k}`} name="closes_on" type="date" defaultValue={s?.closes_on ?? ""} className={inputCls} /></div>
      </div>
      {!s?.running && <label className="flex items-center gap-2.5 text-[13.5px]"><input type="checkbox" name="is_current" className="h-4 w-4 accent-[#1f74dd]" />Run this session now</label>}
      <Submit className={`${btnPrimary} w-full`} pending="Saving">{s ? "Save" : "Add session"}</Submit>
    </>
  );
}

// Admission sessions (1166): start the next one, carry people into it, lock the finished one.
export default async function Sessions() {
  const ctx = await requireHead();
  const [list, { data }, programmes, phone] = await Promise.all([sessionsOf(ctx), loose(ctx.db).rpc("session_counts", { p_org: ctx.org.id }), programmesOf(ctx), onPhone()]);
  const counts = new Map(((data ?? []) as Count[]).map((c) => [c.id, c])), running = list.find((s) => s.running);
  const from = list.filter((s) => s.id !== running?.id && (counts.get(s.id)?.people ?? 0) > 0)[0] ?? list.find((s) => s.id !== running?.id);
  const state = (s: Session) => (s.running ? <Chip tone="ok">Running</Chip> : s.locked ? <Chip tone="off">Locked</Chip> : <Chip tone="info">Open</Chip>);
  const lock = (s: Session) => s.running ? null : (
    <ActionForm action={lockSession}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="lock" value={s.locked ? "" : "1"} /><Submit className={btnGhost} pending="Saving">{s.locked ? "Open again" : "Lock"}</Submit></ActionForm>
  );
  const edit = (s: Session) => s.locked ? null : <Panel button="Edit" title={`Session ${s.name}`}><ActionForm action={saveCycle} className="space-y-4"><Fields s={s} /></ActionForm></Panel>;
  return (
    <Section title="Admission sessions" flush right={<>
      {list.length > 1 && running && <Panel button="Carry people forward" title="Carry people forward" wide>
        <CarryForm sessions={list.map((s) => ({ id: s.id, name: s.name, locked: s.locked }))} from={from?.id ?? list[0].id} to={running.id} programmes={programmes.map((p) => ({ id: p.id, name: p.name }))} />
      </Panel>}
      <Panel button="Add session" title="Add session" className={btnPrimary}><ActionForm action={saveCycle} reset className="space-y-4"><Fields /></ActionForm></Panel>
    </>}>
      {!list.length ? <Empty>No session yet</Empty> : phone ? <PhoneSessions rows={list.map((s) => ({ id: s.id, name: s.name, people: counts.get(s.id)?.people ?? 0, admitted: counts.get(s.id)?.admitted ?? 0, state: state(s), actions: <>{edit(s)}{lock(s)}</> }))} /> : (
        <Table head={[{ label: "Session" }, { label: "Open", hide: true }, { label: "Enquiries", right: true }, { label: "Applied", right: true, hide: true }, { label: "Admitted", right: true }, { label: "Lost", right: true, hide: true }, { label: "State" }, { label: "", right: true }]}>
          {list.map((s) => { const c = counts.get(s.id); return (
            <tr key={s.id}>
              <td className={`${td} font-semibold`}>{s.name}</td>
              <td className={tdHide}>{s.opens_on || s.closes_on ? `${fmtDate(s.opens_on) || "Not set"} to ${fmtDate(s.closes_on) || "not set"}` : ""}</td>
              <td className={`${td} text-right tabular-nums`}>{c?.people ?? 0}</td><td className={`${tdHide} text-right tabular-nums`}>{c?.applied ?? 0}</td>
              <td className={`${td} text-right tabular-nums`}>{c?.admitted ?? 0}</td><td className={`${tdHide} text-right tabular-nums`}>{c?.lost ?? 0}</td>
              <td className={td}>{state(s)}</td>
              <td className={td}><div className="flex justify-end gap-2">{edit(s)}{lock(s)}</div></td>
            </tr>); })}
        </Table>
      )}
    </Section>
  );
}
