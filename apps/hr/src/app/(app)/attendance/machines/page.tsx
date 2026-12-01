import { headers } from "next/headers";
import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtTime } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { TimeTabs, ATTENDANCE_TABS } from "@/components/time-nav";
import { ActionForm, Submit } from "@/components/action-form";
import { addMachine, renewSecret, switchMachine, removeMachine, mapCode, setMachineAddresses } from "./actions";

export const metadata = { title: "Attendance machines" };
export const dynamic = "force-dynamic";

type Search = { secret?: string; m?: string };
type Machine = { id: number; name: string; vendor: string; serial: string | null; model: string | null; location: string | null; tz: string; token_hint: string;
  active: boolean; last_seen_at: string | null; last_push_at: string | null; last_rows: number; total_rows: number;
  allowed_ips: string[] | null; ip_flag: string | null; ip_flag_at: string | null };

const MAKES: [string, string][] = [["zkteco", "ZKTeco / eSSL / Identix / other ZK machine (ADMS push)"], ["hikvision", "Hikvision access control"],
  ["cosec", "Matrix COSEC"], ["biostar", "Suprema BioStar"], ["realtime", "Realtime"], ["mantra", "Mantra"], ["other", "Other (send JSON)"]];

export default async function Machines({ searchParams }: { searchParams: Promise<Search> }) {
  const { db, org } = await requireAdmin();
  const q = await searchParams;
  const host = (await headers()).get("host") ?? "";
  const lo = loose(db);
  const [mach, unk, people] = await Promise.all([
    lo.from("punch_device").select("id, name, vendor, serial, model, location, tz, token_hint, active, last_seen_at, last_push_at, last_rows, total_rows, allowed_ips, ip_flag, ip_flag_at").eq("org_id", org.id).order("name"),
    lo.rpc("punch_unknown_codes", { p_org: org.id }),
    db.from("employee").select("id, code, full_name").eq("org_id", org.id).neq("status", "left").order("full_name").limit(1000),
  ]);
  const list = ((mach as { data: Machine[] | null }).data ?? []);
  const unknown = (unk.data ?? []) as { code: string; punches: number; first_at: string; last_at: string; device: string }[];
  const staff = people.data ?? [];
  const now = Date.now();
  const secretFor = q.m ? list.find((m) => String(m.id) === q.m) : undefined;
  const secret = q.secret && /^[0-9a-f]{64}$/.test(q.secret) ? q.secret : "";

  return (
    <div className="max-w-[980px] space-y-4">
      <PageHeader title="Attendance machines" sub="Punches from your fingerprint, face and card machines arrive here by themselves. File import still works as a fallback." />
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
          <div><label className={labelCls}>Make</label><select name="vendor" className={inputCls}>{MAKES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div><label className={labelCls}>Serial number (needed for ZKTeco and similar)</label><input name="serial" maxLength={60} className={inputCls} placeholder="On the machine label, or Menu, System Info" /></div>
          <div><label className={labelCls}>Model</label><input name="model" maxLength={60} className={inputCls} /></div>
          <div><label className={labelCls}>Place</label><input name="location" maxLength={80} className={inputCls} /></div>
          <div><label className={labelCls}>Machine clock is in</label><input name="tz" defaultValue="Asia/Kolkata" className={inputCls} /></div>
          <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Adding">Add machine</Submit></div>
        </ActionForm>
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
                    <select name="employee" className={inputBase} defaultValue=""><option value="" disabled>Choose</option>{staff.map((p) => <option key={p.id} value={p.id}>{p.code} {p.full_name}</option>)}</select>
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
