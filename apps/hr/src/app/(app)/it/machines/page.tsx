import { headers } from "next/headers";
import { requireIt } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtTime } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { itAddMachine, itRenameMachine, itRenewSecret, itSwitchMachine, itMachineAddresses, itMachineUse, itRemoveMachine, itMapCode } from "./actions";
import { nowMs } from "@/lib/clock";

export const metadata = { title: "Attendance machines" };
export const dynamic = "force-dynamic";

type Machine = { id: number; name: string; vendor: string; serial: string | null; model: string | null; location: string | null; tz: string; token_hint: string;
  active: boolean; last_seen_at: string | null; last_push_at: string | null; last_rows: number; total_rows: number;
  allowed_ips: string[] | null; ip_flag: string | null; ip_flag_at: string | null; school_id: number | null; for_staff: boolean; for_students: boolean };
type Unknown = { code: string; punches: number; last_at: string; device: string };

const MAKES: [string, string][] = [["zkteco", "ZKTeco / eSSL / Identix / other ZK machine (ADMS push)"], ["hikvision", "Hikvision access control"],
  ["cosec", "Matrix COSEC"], ["biostar", "Suprema BioStar"], ["realtime", "Realtime"], ["mantra", "Mantra"], ["other", "Other (send JSON)"]];

// The IT coordinator's attendance machines page (0974): the machines themselves, never who punched when. Unknown codes are linked
// to an employee picked by number and name only.
export default async function ItMachines({ searchParams }: { searchParams: Promise<{ secret?: string; m?: string }> }) {
  const ctx = await requireIt();
  const q = await searchParams;
  const host = (await headers()).get("host") ?? "";
  const lo = loose(ctx.db);
  const [mach, unk, people, camp] = await Promise.all([
    lo.rpc("it_machines", { p_org: ctx.org.id }),
    lo.rpc("punch_unknown_codes", { p_org: ctx.org.id }),
    lo.rpc("it_employee_codes", { p_org: ctx.org.id }),
    lo.rpc("punch_campuses", { p_org: ctx.org.id }),
  ]);
  const list = ((mach.data?.rows ?? []) as Machine[]);
  const unknown = ((unk.data ?? []) as Unknown[]);
  const staff = ((people.data?.rows ?? []) as { id: number; code: string; name: string }[]);
  const campuses = ((camp.data ?? []) as { id: number; name: string }[]);
  const campusName = new Map(campuses.map((c) => [c.id, c.name]));
  const now = nowMs();
  const secretFor = q.m ? list.find((m) => String(m.id) === q.m) : undefined;
  const secret = q.secret && /^[0-9a-f]{64}$/.test(q.secret) ? q.secret : "";
  const can = !ctx.readOnly;

  return (
    <div className="max-w-[1080px] space-y-4">
      <PageHeader title="Attendance machines" sub="Machines, their secrets and addresses. Punches and attendance stay with the HR office." />

      {secret && secretFor && (
        <Section title={`Settings for ${secretFor.name}`} desc="The secret is shown only now. Copy it before leaving this page.">
          <dl className="space-y-1.5 text-[13.5px]">
            {secretFor.vendor === "zkteco" ? (
              <>
                <div>On the machine: Menu, Comm., Cloud Server Setting (ADMS).</div>
                <div><b>Server address</b>: <code>{host}</code> &nbsp; <b>Server port</b>: <code>443</code> with HTTPS switched on.</div>
                <div>The machine is recognised by its serial number <code>{secretFor.serial}</code>. If your firmware accepts a path in the address, use <code>{host}/api/punch/{secret}</code> instead.</div>
              </>
            ) : (
              <div><b>URL</b>: <code className="break-all">https://{host}/api/punch/{secret}/{secretFor.vendor === "other" ? "generic" : secretFor.vendor}</code></div>
            )}
            <div><b>Secret</b>: <code className="break-all">{secret}</code></div>
          </dl>
        </Section>
      )}

      <Section flush title="Machines">
        {mach.error || mach.data?.error ? <Empty>The machines could not be read.</Empty> : list.length ? (
          <Table head={[{ label: "Machine" }, { label: "Last contact" }, { label: "Last punches" }, { label: "" }]}>
            {list.map((m) => {
              const seen = m.last_seen_at ? now - Date.parse(m.last_seen_at) : Infinity;
              return (
                <tr key={m.id}>
                  <td className={td}>
                    <div className="font-medium text-cx-text">{m.name}</div>
                    <div className="text-[12.5px] text-cx-muted">{[MAKES.find((x) => x[0] === m.vendor)?.[1].split(" (")[0] ?? m.vendor, m.location, m.serial && `Serial ${m.serial}`, m.tz, `secret ends ${m.token_hint}`].filter(Boolean).join(" · ")}</div>
                    <div className="text-[12.5px] text-cx-muted">{[m.for_staff && m.for_students ? "Staff and students" : m.for_students ? "Students only" : "Staff", m.school_id ? campusName.get(m.school_id) ?? "Campus" : null].filter(Boolean).join(" · ")}</div>
                    {can && (
                      <>
                        <ActionForm action={itRenameMachine} className="mt-1 flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={m.id} />
                          <input name="name" required maxLength={80} defaultValue={m.name} aria-label="Name" className={`${inputBase} w-40 text-[12.5px]`} />
                          <input name="location" maxLength={80} defaultValue={m.location ?? ""} aria-label="Place" placeholder="Place" className={`${inputBase} w-32 text-[12.5px]`} />
                          <Submit className={btnQuiet} pending="Saving">Rename</Submit></ActionForm>
                        {m.for_staff && campuses.length > 0 && (
                          <ActionForm action={itMachineUse} className="mt-1 flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={m.id} />
                            <select name="school" defaultValue={m.school_id ?? ""} aria-label="Campus" className={`${inputBase} text-[12.5px]`}><option value="">No campus</option>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                            <label className="flex items-center gap-1.5 text-[12.5px] text-cx-text-2"><input type="checkbox" name="students" value="1" defaultChecked={m.for_students} /> Students use it too</label>
                            <Submit className={btnQuiet} pending="Saving">Save</Submit></ActionForm>
                        )}
                        <ActionForm action={itMachineAddresses} className="mt-1 flex items-center gap-2"><input type="hidden" name="id" value={m.id} /><input name="ips" defaultValue={(m.allowed_ips ?? []).join(", ")} placeholder="Allowed addresses (optional)" aria-label="Allowed addresses" className={`${inputBase} w-56 text-[12.5px]`} /><Submit className={btnQuiet} pending="Saving">Save</Submit></ActionForm>
                      </>
                    )}
                    {m.ip_flag && <div className="mt-1 text-[12.5px] text-cx-warn">{m.ip_flag}{m.ip_flag_at ? ` (${fmtTime(m.ip_flag_at)})` : ""}. If this is not your network, switch the machine off and make a new secret.</div>}
                  </td>
                  <td className={td}>{!m.active ? <Status tone="off">Switched off</Status> : seen < 15 * 60000 ? <Status tone="ok">Online</Status> : m.last_seen_at ? <Status tone="warn">{`Silent since ${fmtTime(m.last_seen_at)}`}</Status> : <Status tone="off">Never heard from</Status>}</td>
                  <td className={td}>{m.last_push_at ? `${m.last_rows} at ${fmtTime(m.last_push_at)}` : "None yet"}<div className="text-[12.5px] text-cx-muted">{m.total_rows} in all</div></td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    {can && (
                      <div className="flex justify-end gap-2">
                        <ActionForm action={itSwitchMachine}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="on" value={m.active ? "0" : "1"} /><Submit className={btnGhost} pending="Saving">{m.active ? "Switch off" : "Switch on"}</Submit></ActionForm>
                        <ActionForm action={itRenewSecret}><input type="hidden" name="id" value={m.id} /><Submit className={btnGhost} pending="Making">New secret</Submit></ActionForm>
                        <ActionForm action={itRemoveMachine}><input type="hidden" name="id" value={m.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No machine added yet.</Empty>}
      </Section>

      {can && (
        <Section title="Add a machine">
          <ActionForm action={itAddMachine} reset className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor="m-name" className={labelCls}>Name</label><input id="m-name" name="name" required maxLength={80} className={inputCls} placeholder="Main gate" /></div>
            <div><label htmlFor="m-vendor" className={labelCls}>Make</label><select id="m-vendor" required name="vendor" className={inputCls}>{MAKES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div><label htmlFor="m-serial" className={labelCls}>Serial number (needed for ZKTeco and similar)</label><input id="m-serial" name="serial" maxLength={60} className={inputCls} /></div>
            <div><label htmlFor="m-model" className={labelCls}>Model</label><input id="m-model" name="model" maxLength={60} className={inputCls} /></div>
            <div><label htmlFor="m-loc" className={labelCls}>Place</label><input id="m-loc" name="location" maxLength={80} className={inputCls} /></div>
            <div><label htmlFor="m-tz" className={labelCls}>Machine clock is in</label><input id="m-tz" name="tz" required defaultValue="Asia/Kolkata" className={inputCls} /></div>
            <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Adding">Add machine</Submit></div>
          </ActionForm>
        </Section>
      )}

      <Section flush title="Unknown machine codes" desc="The machine sent these user codes, but no employee has that device code. Link each one to the right employee.">
        {unknown.length ? (
          <Table head={[{ label: "Machine code" }, { label: "Punches", right: true }, { label: "Machine" }, { label: "Link to employee" }]}>
            {unknown.map((u) => (
              <tr key={u.code}>
                <td className={td}><code>{u.code}</code></td>
                <td className={`${td} text-right`}>{u.punches}</td>
                <td className={td}>{u.device}</td>
                <td className={td}>
                  {can && (
                    <ActionForm action={itMapCode} className="flex items-center gap-2">
                      <input type="hidden" name="code" value={u.code} />
                      <select required name="employee" aria-label="Employee" className={inputBase} defaultValue=""><option value="" disabled>Choose</option>{staff.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</select>
                      <Submit className={btnGhost} pending="Linking">Link</Submit>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No unknown codes.</Empty>}
      </Section>
    </div>
  );
}
