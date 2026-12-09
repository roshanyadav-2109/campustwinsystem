import { headers } from "next/headers";
import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtTime, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { TimeTabs, ATTENDANCE_TABS } from "@/components/time-nav";
import { ActionForm, Submit } from "@/components/action-form";
import { addMachine, renewSecret, switchMachine, removeMachine, mapCode, setMachineAddresses, setMachineUse } from "./actions";
import { nowMs } from "@/lib/clock";

export const metadata = { title: "Attendance machines" };
export const dynamic = "force-dynamic";

type Search = { secret?: string; m?: string; d?: string; dev?: string };
type Machine = { id: number; name: string; vendor: string; serial: string | null; model: string | null; location: string | null; tz: string; token_hint: string;
  active: boolean; last_seen_at: string | null; last_push_at: string | null; last_rows: number; total_rows: number;
  allowed_ips: string[] | null; ip_flag: string | null; ip_flag_at: string | null;
  school_id: number | null; for_staff: boolean; for_students: boolean; place_kind: string; retired_at: string | null };
type LogRow = { at: string; code: string; direction: string | null; device_id: number; device: string; employee_id: number | null; employee: string | null };

// 0910: one machine may serve staff and students; the campus office sees it in Eternity Operations (place, student codes).
const USE_LABEL = (m: Machine) => (m.for_staff && m.for_students ? "Staff and students" : m.for_students ? "Students only (managed in Operations)" : "Staff");

const MAKES: [string, string][] = [["zkteco", "ZKTeco / eSSL / Identix / other ZK machine (ADMS push)"], ["hikvision", "Hikvision access control"],
  ["cosec", "Matrix COSEC"], ["biostar", "Suprema BioStar"], ["realtime", "Realtime"], ["mantra", "Mantra"], ["other", "Other (send JSON)"]];

export default async function Machines({ searchParams }: { searchParams: Promise<Search> }) {
  const { db, org } = await requireAdmin();
  const q = await searchParams;
  const host = (await headers()).get("host") ?? "";
  const lo = loose(db);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(q.d ?? "") ? q.d! : todayIST();
  const devFilter = /^\d+$/.test(q.dev ?? "") ? Number(q.dev) : null;
  const [mach, unk, people, camp, log] = await Promise.all([
    lo.from("punch_device").select("id, name, vendor, serial, model, location, tz, token_hint, active, last_seen_at, last_push_at, last_rows, total_rows, allowed_ips, ip_flag, ip_flag_at, school_id, for_staff, for_students, place_kind, retired_at").eq("org_id", org.id).order("name"),
    lo.rpc("punch_unknown_codes", { p_org: org.id }),
    db.from("employee").select("id, code, full_name").eq("org_id", org.id).neq("status", "left").order("full_name").limit(1000),
    lo.rpc("punch_campuses", { p_org: org.id }),
    lo.rpc("punch_log", { p_org: org.id, p_day: day, p_device: devFilter }),
  ]);
  const campuses = ((camp.data ?? []) as { id: number; name: string }[]);
  const campusName = new Map(campuses.map((c) => [c.id, c.name]));
  const punches = ((log.data ?? []) as LogRow[]);
  const list = ((mach as { data: Machine[] | null }).data ?? []);
  const unknown = (unk.data ?? []) as { code: string; punches: number; first_at: string; last_at: string; device: string }[];
  const staff = people.data ?? [];
  const now = nowMs();
  const secretFor = q.m ? list.find((m) => String(m.id) === q.m) : undefined;
  const secret = q.secret && /^[0-9a-f]{64}$/.test(q.secret) ? q.secret : "";

  return (
    <div className="max-w-[980px] space-y-4">
      <PageHeader title="Attendance machines" />
      <TimeTabs items={ATTENDANCE_TABS} current="/attendance/machines" />

      {secret && secretFor && (
        <Section title={`Settings for ${secretFor.name}`} desc="The secret is shown only now. Copy it before leaving this page.">
          <dl className="space-y-1.5 px-5 pb-4 text-[13.5px]">
            {secretFor.vendor === "zkteco" ? (
              <>
                <div>On the machine: Menu, Comm., Cloud Server Setting (ADMS).</div>
                <div><b>Server address</b>: <code>{host}</code> &nbsp; <b>Server port</b>: <code>443</code> with HTTPS switched on (port <code>80</code> only if the machine has no HTTPS option and your host allows plain HTTP).</div>
                <div>The machine is recognised by its serial number <code>{secretFor.serial}</code>. If your firmware accepts a path in the address, use <code>{host}/api/punch/{secret}</code> instead.</div>
              </>
            ) : (
              <>
                <div><b>URL</b>: <code className="break-all">https://{host}/api/punch/{secret}/{secretFor.vendor === "other" ? "generic" : secretFor.vendor}</code></div>
                <div>{secretFor.vendor === "hikvision" ? "In the terminal: Configuration, Network, Advanced, HTTP listening (event notification). Send access control events by HTTP POST to this URL." : "Send each punch by HTTP POST as JSON, for example {\"punches\":[{\"user\":\"101\",\"time\":\"2026-11-30 09:01:02\"}]}, or as a form with userid, date and time."}</div>
              </>
            )}
            <div><b>Secret</b>: <code className="break-all">{secret}</code></div>
          </dl>
        </Section>
      )}

      <Section flush title="Machines">
        {list.length ? (
          <Table head={[{ label: "Machine" }, { label: "Make" }, { label: "Last contact" }, { label: "Last punches" }, { label: "" }]}>
            {list.map((m) => {
              const seen = m.last_seen_at ? now - Date.parse(m.last_seen_at) : Infinity;
              return (
                <tr key={m.id}>
                  <td className={td}><div className="font-medium text-cx-text">{m.name}</div><div className="text-[12.5px] text-cx-muted">{[m.location, m.serial && `Serial ${m.serial}`, m.tz].filter(Boolean).join(" · ")}</div>
                    <div className="text-[12.5px] text-cx-muted">{[USE_LABEL(m), m.school_id ? campusName.get(m.school_id) ?? "Campus" : null].filter(Boolean).join(" · ")}</div>
                    {m.for_staff && campuses.length > 0 && (
                      <ActionForm action={setMachineUse} className="mt-1 flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={m.id} />
                        <select name="school" defaultValue={m.school_id ?? ""} aria-label="Campus" className={`${inputBase} text-[12.5px]`}><option value="">No campus</option>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                        <label className="flex items-center gap-1.5 text-[12.5px] text-cx-text-2"><input type="checkbox" name="students" value="1" defaultChecked={m.for_students} /> Students use it too</label>
                        <Submit className={btnQuiet} pending="Saving">Save</Submit></ActionForm>
                    )}
                    {m.ip_flag && <div className="mt-1 text-[12.5px] text-cx-warn">{m.ip_flag}{m.ip_flag_at ? ` (${fmtTime(m.ip_flag_at)})` : ""}. If this is not your network, switch the machine off and make a new secret.</div>}
                    <ActionForm action={setMachineAddresses} className="mt-1 flex items-center gap-2"><input type="hidden" name="id" value={m.id} /><input name="ips" defaultValue={(m.allowed_ips ?? []).join(", ")} placeholder="Allowed addresses (optional)" aria-label="Allowed addresses" className={`${inputBase} w-56 text-[12.5px]`} /><Submit className={btnQuiet} pending="Saving">Save</Submit></ActionForm></td>
                  <td className={td}>{MAKES.find((x) => x[0] === m.vendor)?.[1].split(" (")[0] ?? m.vendor}</td>
                  <td className={td}>{!m.active ? <Status tone="off">Switched off</Status> : seen < 15 * 60000 ? <Status tone="ok">Online</Status> : m.last_seen_at ? <Status tone="warn">{`Silent since ${fmtTime(m.last_seen_at)}`}</Status> : <Status tone="off">Never heard from</Status>}</td>
                  <td className={td}>{m.last_push_at ? `${m.last_rows} at ${fmtTime(m.last_push_at)}` : "None yet"}<div className="text-[12.5px] text-cx-muted">{m.total_rows} in all</div></td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    <div className="flex justify-end gap-2">
                      <ActionForm action={switchMachine}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="on" value={m.active ? "0" : "1"} /><Submit className={btnGhost} pending="Saving">{m.active ? "Switch off" : "Switch on"}</Submit></ActionForm>
                      <ActionForm action={renewSecret}><input type="hidden" name="id" value={m.id} /><Submit className={btnGhost} pending="Making">New secret</Submit></ActionForm>
                      <ActionForm action={removeMachine}><input type="hidden" name="id" value={m.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>
                    </div>
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No machine added yet. Add one below, then type the shown address into the machine.</Empty>}
      </Section>

      <Section title="Add a machine">
        <ActionForm action={addMachine} reset className="grid gap-3 px-5 pb-4 sm:grid-cols-2">
          <div><label className={labelCls}>Name</label><input name="name" required maxLength={80} className={inputCls} placeholder="Main gate" /></div>
          <div><label className={labelCls}>Make</label><select required name="vendor" className={inputCls}>{MAKES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div><label className={labelCls}>Serial number (needed for ZKTeco and similar)</label><input name="serial" maxLength={60} className={inputCls} placeholder="On the machine label, or Menu, System Info" /></div>
          <div><label className={labelCls}>Model</label><input name="model" maxLength={60} className={inputCls} /></div>
          <div><label className={labelCls}>Place</label><input name="location" maxLength={80} className={inputCls} /></div>
          <div><label className={labelCls}>Machine clock is in</label><input name="tz" defaultValue="Asia/Kolkata" className={inputCls} /></div>
          <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Adding">Add machine</Submit></div>
        </ActionForm>
      </Section>

      <Section flush title={`Punches on ${day === todayIST() ? "today" : day}`} desc="Staff punches as the machines sent them. Student punches are in Eternity Operations.">
        <form action="/attendance/machines" className="flex flex-wrap items-center gap-2 px-5 pb-3">
          <input type="date" name="d" defaultValue={day} aria-label="Day" className={inputBase} />
          <select name="dev" defaultValue={devFilter ?? ""} aria-label="Machine" className={inputBase}><option value="">Every machine</option>{list.filter((m) => m.for_staff).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
          <button className={btnGhost}>Show</button>
        </form>
        {punches.length ? (
          <Table head={[{ label: "Time" }, { label: "Machine" }, { label: "Way" }, { label: "Code" }, { label: "Employee" }]}>
            {punches.map((p, i) => (
              <tr key={i}>
                <td className={td}>{fmtTime(p.at)}</td>
                <td className={td}>{p.device}</td>
                <td className={td}>{p.direction === "in" ? "In" : p.direction === "out" ? "Out" : ""}</td>
                <td className={td}><code>{p.code}</code></td>
                <td className={td}>{p.employee ?? <span className="text-cx-muted">Not linked</span>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No punches.</Empty>}
      </Section>

      <Section flush title="Punches from unknown codes" desc="The machine sent these user codes, but no employee has that device code or employee number. Link each one and its punches are added to attendance.">
        {unknown.length ? (
          <Table head={[{ label: "Machine code" }, { label: "Punches", right: true }, { label: "Last punch" }, { label: "Machine" }, { label: "Link to employee" }]}>
            {unknown.map((u) => (
              <tr key={u.code}>
                <td className={td}><code>{u.code}</code></td>
                <td className={`${td} text-right`}>{u.punches}</td>
                <td className={td}>{fmtTime(u.last_at)}</td>
                <td className={td}>{u.device}</td>
                <td className={td}>
                  <ActionForm action={mapCode} className="flex items-center gap-2">
                    <input type="hidden" name="code" value={u.code} />
                    <select required name="employee" className={inputBase} defaultValue=""><option value="" disabled>Choose</option>{staff.map((p) => <option key={p.id} value={p.id}>{p.code} {p.full_name}</option>)}</select>
                    <Submit className={btnGhost} pending="Linking">Link</Submit>
                  </ActionForm>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No unknown codes.</Empty>}
      </Section>
    </div>
  );
}
