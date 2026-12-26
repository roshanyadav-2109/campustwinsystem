/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { ActionForm, Submit } from "@/components/action-form";
import { Empty, PageHeader, Section, Table, btnGhost, btnPrimary, inputBase, labelCls, td, linkCls } from "@/components/ui";
import { requireDesk, fleet } from "@/lib/transport/data";
import { allotRider, removeRider, answerBusRequest } from "../actions";
import { fmtDate } from "@/lib/format";
import { Btn } from "../_ui/forms";

export const metadata = { title: "Riders" };
type SP = Promise<Record<string, string | string[] | undefined>>;
const PAGE = 50;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

// Pupils on the bus this year, for my routes. Names come through ops_transport_riders (0317), so a route desk needs no
// wide read of the pupil list; allotting searches pupils through ops_transport_student_search.
export default async function RidersPage({ searchParams }: { searchParams: SP }) {
  const t = await requireDesk();
  const sp = await searchParams;
  const route = Number(one(sp.route)) || null;
  const q = one(sp.q).trim().slice(0, 60);
  const find = one(sp.find).trim().slice(0, 60);
  const page = Math.max(0, Number(one(sp.page)) || 0);
  const f = await fleet(t);
  const r = route ? f.routes.find((x) => x.id === route) ?? null : null;
  const writeR = !!r && t.writeGroups.some((g) => g.id === r.ops_unit_id);
  const [{ data: rows, error }, { data: stops }, { data: found }, { data: asked }] = await Promise.all([
    t.ldb.rpc("ops_transport_riders", { p_route: route, p_q: q || null, p_limit: PAGE, p_offset: page * PAGE }),
    r ? t.ldb.schema("ops").from("route_stop").select("id, seq, name").eq("route_id", r.id).order("seq") : Promise.resolve({ data: [] }),
    writeR && find.length >= 2 ? t.ldb.rpc("ops_transport_student_search", { p_q: find }) : Promise.resolve({ data: [] }),
    t.ldb.rpc("ops_transport_requests"),
  ]);
  const requests = (asked ?? []) as any[];
  const list = (rows ?? []) as any[];
  const total = Number(list[0]?.total ?? 0);
  const href = (p: Record<string, string | number | null>) => {
    const u = new URLSearchParams();
    const all = { route, q: q || null, page: null as number | null, ...p };
    for (const [k, v] of Object.entries(all)) if (v !== null && v !== "" && v !== 0) u.set(k, String(v));
    return `/transport/riders${u.size ? "?" + u : ""}`;
  };
  const stopOpts = ((stops ?? []) as any[]).map((s) => <option key={s.id} value={s.id}>{s.seq}. {s.name}</option>);

  return (
    <div>
      <PageHeader title="Riders" sub={`${total} rider${total === 1 ? "" : "s"}${r ? ` on ${r.code} ${r.name}` : ""} this year`} />
      <form className="mb-4 flex flex-wrap items-end gap-2" action="/transport/riders">
        <div><label className={labelCls} htmlFor="route">Route</label>
          <select id="route" name="route" defaultValue={route ?? ""} className={inputBase + " w-56"}>
            <option value="">All my routes</option>
            {f.routes.map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}
          </select></div>
        <div><label className={labelCls} htmlFor="q">Name or admission no.</label><input id="q" name="q" defaultValue={q} className={inputBase + " w-56"} /></div>
        <button className={btnGhost}>Show</button>
      </form>

      {requests.length > 0 && (
        <div className="mb-4">
          <Section title="Asked for the bus" flush>
            <Table head={[{ label: "Student" }, { label: "Route" }, { label: "Boards at" }, { label: "Gets off at" }, { label: "Asked on" }, { label: "" }]}>
              {requests.map((q) => (
                <tr key={q.id}>
                  <td className={td}><span className="text-cx-text">{q.student_name}</span> <span className="text-cx-muted">{q.admission_no}</span></td>
                  <td className={td}>{q.route}</td>
                  <td className={td}>{q.pickup}</td>
                  <td className={td}>{q.dropping}</td>
                  <td className={td}>{fmtDate(q.asked_on)}</td>
                  <td className={td}>
                    {q.status !== "pending" ? <span className="text-cx-muted">{q.status === "accepted" ? "Accepted" : `Declined: ${q.reason ?? ""}`}</span> : q.can_decide && (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <ActionForm action={answerBusRequest}><input type="hidden" name="id" value={q.id} /><input type="hidden" name="step" value="accept" /><Submit className={btnPrimary} pending="Saving">Accept</Submit></ActionForm>
                        <ActionForm action={answerBusRequest} className="flex items-center gap-1.5"><input type="hidden" name="id" value={q.id} /><input type="hidden" name="step" value="decline" />
                          <input name="note" required maxLength={300} placeholder="Why not" aria-label="Why not" className={`${inputBase} w-36`} /><Submit className={btnGhost} pending="Saving">Decline</Submit></ActionForm>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          </Section>
        </div>
      )}
      <Section title="On the bus" flush>
        {error ? <Empty>The riders could not be loaded.</Empty> : list.length === 0 ? <Empty>No riders match.</Empty> : (
          <Table head={[{ label: "Pupil" }, { label: "Class" }, { label: "Route" }, { label: "Boards at" }, { label: "Gets off at" }, { label: "Pass" }, { label: "" }]}>
            {list.map((x) => {
              const w = t.writeGroups.some((g) => g.id === f.routes.find((rr) => rr.id === x.route_id)?.ops_unit_id);
              return (
                <tr key={x.id}>
                  <td className={td}><span className="text-cx-text">{x.student_name}</span> <span className="text-cx-muted">{x.admission_no}</span></td>
                  <td className={td}>{x.class_label}</td>
                  <td className={td}>{x.route_code}</td>
                  <td className={td}>{x.pickup_name}</td>
                  <td className={td}>{x.drop_name}</td>
                  <td className={td}>{x.pass_code ? (x.pass_status === "active" ? x.pass_code : <span className="text-cx-faint">withdrawn</span>) : ""}</td>
                  <td className={td}>{w && <Btn action={removeRider} fields={{ id: x.id }} label="Take off" quiet confirm={`Take ${x.student_name} off the bus?`} />}</td>
                </tr>
              );
            })}
          </Table>
        )}
        {total > PAGE && (
          <div className="flex items-center justify-between border-t border-cx-line px-5 py-2.5 text-[13px] text-cx-muted">
            <span>{page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total}</span>
            <span className="flex gap-3">
              {page > 0 && <Link href={href({ page: page - 1 })} className={linkCls}>Previous</Link>}
              {(page + 1) * PAGE < total && <Link href={href({ page: page + 1 })} className={linkCls}>Next</Link>}
            </span>
          </div>
        )}
      </Section>

      <div className="mt-4">
        <Section title="Put a pupil on a bus" desc={writeR ? "A pupil already on another bus is moved to this route." : "Choose one of your routes above first."}>
          {writeR && (
            <>
              <form className="mb-3 flex flex-wrap items-end gap-2" action="/transport/riders">
                <input type="hidden" name="route" value={route ?? ""} />
                <div><label className={labelCls} htmlFor="find">Find a pupil</label><input id="find" name="find" defaultValue={find} placeholder="Name or admission no." className={inputBase + " w-64"} /></div>
                <button className={btnGhost}>Search</button>
              </form>
              {find.length >= 2 && ((found ?? []) as any[]).length === 0 && <p className="text-[13px] text-cx-muted">No pupil enrolled this year matches.</p>}
              <ul className="divide-y divide-cx-line">
                {((found ?? []) as any[]).map((p) => (
                  <li key={p.student_id} className="py-2.5">
                    <ActionForm action={allotRider} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="student_id" value={p.student_id} /><input type="hidden" name="route_id" value={r!.id} />
                      <p className="min-w-48 flex-1 text-[13.5px]"><span className="text-cx-text">{p.student_name}</span> <span className="text-cx-muted">{p.admission_no} · {p.class_label}{p.route_code ? ` · now on ${p.route_code}` : ""}</span></p>
                      <div><label className={labelCls}>Boards at</label><select required name="pickup" className={inputBase + " w-48"}>{stopOpts}</select></div>
                      <div><label className={labelCls}>Gets off at</label><select name="drop" defaultValue="" className={inputBase + " w-48"}><option value="">Same as boarding</option>{stopOpts}</select></div>
                      <Submit className={btnPrimary}>{p.route_code ? "Move here" : "Add"}</Submit>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Section>
      </div>
    </div>
  );
}
