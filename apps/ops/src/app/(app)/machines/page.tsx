import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtTime } from "@/lib/format";
import { SectionTabs } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { MAKES, PLACES, WAYS, MACHINE_TABS, PUNCH_HOST, makeLabel, placeLabel, useLabel, machineState, type Machine } from "@/lib/machines";
import { addMachine, saveMachine, setMachineActive, renewMachineSecret } from "./actions";

export const metadata = { title: "Attendance machines" };
export const dynamic = "force-dynamic";

type Unit = { id: number; kind: string; name: string };

// Every attendance machine of this campus: the ones the office added for students, and HR's staff machines tied to this
// campus. One register (no machine is added twice); HR keeps the staff side and the secret of its own machines.
export default async function Machines({ searchParams }: { searchParams: Promise<{ m?: string; secret?: string; edit?: string; old?: string }> }) {
  const ctx = await getOpsCtx();
  if (!ctx.admin) redirect("/home");
  const sp = await searchParams;
  const ldb = loose(ctx.db);
  const [{ data: listData, error }, { data: unitData }, { data: setData }] = await Promise.all([
    ldb.rpc("ops_machine_list"),
    ldb.schema("ops").from("ops_unit").select("id, kind, name").eq("active", true).in("kind", ["gate", "hostel", "block", "library"]).order("name"),
    ldb.rpc("ops_machine_settings"),
  ]);
  const all = ((listData ?? []) as Machine[]);
  const list = sp.old === "1" ? all : all.filter((m) => !m.retired_at);
  const retired = all.length - all.filter((m) => !m.retired_at).length;
  const units = ((unitData ?? []) as Unit[]);
  const studentsOn = !!(setData as { students_on?: boolean } | null)?.students_on;
  const secretFor = sp.m ? all.find((m) => String(m.id) === sp.m) : undefined;
  const secret = sp.secret && /^[0-9a-f]{64}$/.test(sp.secret) ? sp.secret : "";
  const editing = sp.edit ? all.find((m) => String(m.id) === sp.edit) : undefined;

  return (
    <div className="max-w-[1080px]">
      <PageHeader title="Attendance machines" sub="Biometric, card and face machines at this campus. Students' fingerprints and faces stay on the machine; only the punch (machine, code, time, way) comes here." />
      <SectionTabs items={MACHINE_TABS} at="/machines" qs="" />
      {error && <p role="alert" className="mb-3 text-[13px] text-cx-bad">Could not load the machines. Try again.</p>}
      {!studentsOn && (
        <p className="mb-4 rounded-md border border-cx-line px-4 py-3 text-[13.5px] text-cx-text-2">
          Student attendance from machines is off for this campus. Add the machines, link the codes, then switch it on in <Link className={linkCls} href="/machines/settings">Settings</Link>.
        </p>
      )}

      {secret && secretFor && (
        <Section title={`Set up ${secretFor.name}`} desc="The secret is shown only now. Copy it before leaving this page.">
          <dl className="space-y-1.5 px-5 pb-4 text-[13.5px]">
            {secretFor.vendor === "zkteco" ? (
              <>
                <div>On the machine: Menu, Comm., Cloud Server Setting (ADMS).</div>
                <div><b>Server address</b>: <code>{PUNCH_HOST}</code> &nbsp; <b>Port</b>: <code>443</code> with HTTPS on (port <code>80</code> only if the machine has no HTTPS option).</div>
                <div>The machine is known by its serial number <code>{secretFor.serial}</code>. If the firmware takes a path in the address, use <code>{PUNCH_HOST}/api/punch/{secret}</code>.</div>
              </>
            ) : (
              <>
                <div><b>URL</b>: <code className="break-all">https://{PUNCH_HOST}/api/punch/{secret}/{secretFor.vendor === "other" ? "generic" : secretFor.vendor}</code></div>
                <div>{secretFor.vendor === "hikvision" ? "In the terminal: Configuration, Network, Advanced, HTTP listening. Send access control events by HTTP POST to this URL." : "Send each punch by HTTP POST as JSON, for example {\"punches\":[{\"user\":\"1001\",\"time\":\"2026-12-10 08:02:00\",\"direction\":\"in\"}]}."}</div>
              </>
            )}
            <div><b>Secret</b>: <code className="break-all">{secret}</code></div>
            <div className="text-cx-muted">Enrol each student on the machine with their admission number as the user ID (or link other IDs under Unmatched).</div>
          </dl>
        </Section>
      )}

      <Section flush title={`${list.length} machine${list.length === 1 ? "" : "s"}`} right={retired > 0 ? <Link className={linkCls} href={sp.old === "1" ? "/machines" : "/machines?old=1"}>{sp.old === "1" ? "Hide retired" : `Show retired (${retired})`}</Link> : undefined}>
        {list.length ? (
          <Table head={[{ label: "Machine" }, { label: "Place" }, { label: "Used by" }, { label: "Status" }, { label: "Today", right: true }, { label: "" }]}>
            {list.map((m) => {
              const s = machineState(m);
              return (
                <tr key={m.id}>
                  <td className={td}><div className="font-medium text-cx-text">{m.name}</div>
                    <div className="text-[12.5px] text-cx-muted">{[makeLabel(m.vendor), m.serial && `Serial ${m.serial}`].filter(Boolean).join(" · ")}</div></td>
                  <td className={td}>{placeLabel(m.place_kind)}{m.unit ? <div className="text-[12.5px] text-cx-muted">{m.unit}</div> : null}</td>
                  <td className={td}>{useLabel(m)}{m.for_staff && <div className="text-[12.5px] text-cx-muted">Staff side in HR</div>}</td>
                  <td className={td}><Status tone={s.tone}>{s.text}</Status>{m.last_seen_at && !m.retired_at && <div className="text-[12.5px] text-cx-muted">Last seen {fmtTime(m.last_seen_at)}</div>}</td>
                  <td className={`${td} text-right`}>
                    {ctx.itOnly ? <span>{m.students_today} student{m.students_today === 1 ? "" : "s"}</span> : <Link className={linkCls} href={`/machines/punches?dev=${m.id}`}>{m.students_today} student{m.students_today === 1 ? "" : "s"}</Link>}
                    {m.for_staff && <div className="text-[12.5px] text-cx-muted">{m.staff_today} staff</div>}
                    {m.unmatched > 0 && <div><Link className="text-[12.5px] text-cx-warn hover:underline" href={`/machines/unmatched?dev=${m.id}`}>{m.unmatched} unmatched</Link></div>}
                  </td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    <div className="flex justify-end gap-2">
                      <Link className={btnGhost} href={`/machines?edit=${m.id}`}>Change</Link>
                      {!m.for_staff && (
                        <>
                          {!m.retired_at && <ActionForm action={renewMachineSecret}><input type="hidden" name="id" value={m.id} /><Submit className={btnGhost} pending="Making">New secret</Submit></ActionForm>}
                          <ActionForm action={setMachineActive}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="on" value={m.retired_at || !m.active ? "1" : "0"} /><Submit className={btnQuiet} pending="Saving">{m.retired_at || !m.active ? "Bring back" : "Retire"}</Submit></ActionForm>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No machine at this campus yet. Add one below. Staff machines added in Eternity HR show here once HR ties them to this campus.</Empty>}
      </Section>

      {editing && (
        <Section title={`Change ${editing.name}`} desc={editing.for_staff ? "HR uses this machine for staff. Here you set the place and whether students punch on it too." : undefined}>
          <ActionForm action={saveMachine} className="grid gap-3 px-5 pb-4 sm:grid-cols-2">
            <input type="hidden" name="id" value={editing.id} />
            <div><label className={labelCls} htmlFor="e-name">Name</label><input id="e-name" name="name" required maxLength={80} defaultValue={editing.name} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="e-place">Kind of place</label><select id="e-place" name="place" required defaultValue={editing.place_kind} className={inputCls}>{PLACES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="e-unit">Gate, hostel or library</label><select id="e-unit" name="unit" defaultValue={editing.unit_id ?? ""} className={inputCls}><option value="">None</option>{units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.kind})</option>)}</select></div>
            <div><label className={labelCls} htmlFor="e-mode">Which way a punch counts</label><select id="e-mode" name="mode" required defaultValue={editing.direction_mode} className={inputCls}>{WAYS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="e-tz">Machine clock is in</label><input id="e-tz" name="tz" required defaultValue={editing.tz} className={inputCls} /></div>
            <label className="flex items-center gap-2 self-end pb-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="students" value="1" defaultChecked={editing.for_students} /> Students punch on it</label>
            <div className="flex gap-2 sm:col-span-2"><Submit className={btnPrimary} pending="Saving">Save</Submit><Link className={btnGhost} href="/machines">Close</Link></div>
          </ActionForm>
        </Section>
      )}

      <Section title="Add a student machine" desc="For a machine staff also use, ask HR to add it in Eternity HR and tick this campus and students; it then shows here.">
        <ActionForm action={addMachine} reset className="grid gap-3 px-5 pb-4 sm:grid-cols-2">
          <div><label className={labelCls} htmlFor="a-name">Name</label><input id="a-name" name="name" required maxLength={80} className={inputCls} placeholder="Main gate 1" /></div>
          <div><label className={labelCls} htmlFor="a-vendor">Make</label><select id="a-vendor" name="vendor" required className={inputCls}>{MAKES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div><label className={labelCls} htmlFor="a-serial">Serial number (needed for eSSL / ZKTeco)</label><input id="a-serial" name="serial" maxLength={60} className={inputCls} placeholder="Menu, System Info" /></div>
          <div><label className={labelCls} htmlFor="a-model">Model</label><input id="a-model" name="model" maxLength={60} className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="a-place">Kind of place</label><select id="a-place" name="place" required defaultValue="entry" className={inputCls}>{PLACES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div><label className={labelCls} htmlFor="a-unit">Gate, hostel or library</label><select id="a-unit" name="unit" defaultValue="" className={inputCls}><option value="">None</option>{units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.kind})</option>)}</select></div>
          <div><label className={labelCls} htmlFor="a-mode">Which way a punch counts</label><select id="a-mode" name="mode" required defaultValue="auto" className={inputCls}>{WAYS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div><label className={labelCls} htmlFor="a-tz">Machine clock is in</label><input id="a-tz" name="tz" required defaultValue="Asia/Kolkata" className={inputCls} /></div>
          <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Adding">Add machine</Submit></div>
        </ActionForm>
        {units.length === 0 && <p className="px-5 pb-4 text-[12.5px] text-cx-muted">No gate, hostel or library units yet: add them under <Link className={linkCls} href="/units">Units</Link> first.</p>}
      </Section>
    </div>
  );
}
