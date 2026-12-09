import { redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { CommitteeUpload } from "@/components/committee-upload";
import { saveCommittee, saveOfficeBearer, removeOfficeBearer, saveMeeting, deleteMeeting } from "../../engage-actions";

export const metadata = { title: "Manage committee" };

type C = { id: number; name: string; chapter_id: number | null; description: string | null; is_public: boolean; slug: string | null };
type M = { id: number; committee_id: number; member_id: number | null; person_name: string | null; role: string; role_title: string | null; term_start: string; term_end: string | null; show_public: boolean; election_id: number | null };
type R = { id: number; committee_id: number; kind: string; held_on: string; title: string; resolution_no: string | null; file_key: string | null; is_public: boolean };
export const ROLE: Record<string, string> = { president: "President", vice_president: "Vice president", secretary: "Secretary", joint_secretary: "Joint secretary", treasurer: "Treasurer", member: "Member", patron: "Patron", other: "Other" };

export default async function OfficeCommittee() {
  const ctx = await requireSetUp();
  if (!ctx.isOfficeAdmin && !ctx.hasAny(["chapter_admin"])) redirect("/home");
  const { db, org, isOfficeAdmin } = ctx;
  const l = loose(db);
  const [{ data: cs }, { data: ms }, { data: rs }, { data: chapters }] = await Promise.all([
    l.from("committee").select("id, name, chapter_id, description, is_public, slug").eq("org_id", org.id).order("name"),
    l.from("committee_member").select("id, committee_id, member_id, person_name, role, role_title, term_start, term_end, show_public, election_id").eq("org_id", org.id).order("term_start", { ascending: false }).limit(500),
    l.from("committee_meeting").select("id, committee_id, kind, held_on, title, resolution_no, file_key, is_public").eq("org_id", org.id).order("held_on", { ascending: false }).limit(300),
    l.from("chapter").select("id, name").eq("org_id", org.id).eq("status", "active").order("name"),
  ]);
  const committees = (cs ?? []) as C[], members = (ms ?? []) as M[], records = (rs ?? []) as R[];
  const ids = [...new Set(members.map((m) => m.member_id).filter((x): x is number => !!x))];
  const names = new Map<number, string>();
  if (ids.length) { const { data } = await l.from("member").select("id, full_name").in("id", ids); for (const m of (data ?? []) as { id: number; full_name: string }[]) names.set(m.id, m.full_name); }
  const today = new Date().toISOString().slice(0, 10);
  const current = (m: M) => m.term_start <= today && (!m.term_end || m.term_end >= today);

  return (
    <div className="space-y-4">
      <PageHeader title="Manage committee" sub="Office-bearers with their terms, minutes and resolutions, and the public Our committee page. Winners of a closed election are added from the election page." />
      {committees.map((c) => (
        <Section key={c.id} title={c.name} desc={c.is_public && c.slug ? `Public page: /c/${c.slug}` : "Not public"} flush>
          <div className="divide-y divide-cx-line">
            {members.filter((m) => m.committee_id === c.id).map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-[14px]">
                <span className="text-cx-text">{m.member_id ? names.get(m.member_id) : m.person_name} <span className="text-cx-muted">· {m.role_title ?? ROLE[m.role]}</span>{m.election_id ? <span className="text-cx-faint"> · elected</span> : null}
                  <span className="text-cx-faint"> · {fmtDate(m.term_start)} to {m.term_end ? fmtDate(m.term_end) : "no end"}</span></span>
                <span className="flex items-center gap-3"><Status tone={current(m) ? "ok" : "off"}>{current(m) ? "current" : "past"}</Status>{!m.show_public && <span className="text-[12px] text-cx-faint">hidden on public page</span>}
                  <ActionForm action={removeOfficeBearer}><input type="hidden" name="id" value={m.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm></span>
              </div>
            ))}
          </div>
          <div className="border-t border-cx-line p-5">
            <p className="mb-2 text-[13px] font-medium text-cx-text">Add an office-bearer</p>
            <ActionForm action={saveOfficeBearer} reset className="grid gap-3 md:grid-cols-6">
              <input type="hidden" name="committee" value={c.id} />
              <div><label className={labelCls} htmlFor={`am${c.id}`}>Alumnus number (or a name) <span className="text-cx-bad" aria-hidden="true">*</span></label><input id={`am${c.id}`} name="member" inputMode="numeric" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor={`an${c.id}`}>or a name <span className="text-cx-bad" aria-hidden="true">*</span></label><input id={`an${c.id}`} name="name" maxLength={150} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor={`ar${c.id}`}>Role</label><select id={`ar${c.id}`} name="role" className={inputCls}>{Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div><label className={labelCls} htmlFor={`as${c.id}`}>Term starts</label><input id={`as${c.id}`} name="start" type="date" defaultValue={today} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor={`ae${c.id}`}>Term ends</label><input id={`ae${c.id}`} name="end" type="date" className={inputCls} /></div>
              <div className="flex items-end gap-3"><label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" name="show" defaultChecked /> Public</label><Submit className={btnPrimary}>Add</Submit></div>
            </ActionForm>
          </div>
          <div className="border-t border-cx-line p-5">
            <p className="mb-2 text-[13px] font-medium text-cx-text">Minutes and resolutions</p>
            <ul className="mb-3 space-y-1.5">
              {records.filter((r) => r.committee_id === c.id).map((r) => (
                <li key={r.id} className="flex items-center justify-between text-[13.5px] text-cx-text-2">
                  <span>{fmtDate(r.held_on)} · {r.kind === "agm" ? "AGM" : r.kind === "resolution" ? "Resolution" : "Meeting"}{r.resolution_no ? ` ${r.resolution_no}` : ""}: {r.title}{r.is_public ? " (public)" : ""}
                    {r.file_key && <a href={`/api/committee-files?id=${r.id}`} className={`${linkCls} ml-2`}>Document</a>}</span>
                  <ActionForm action={deleteMeeting}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm>
                </li>
              ))}
              {!records.some((r) => r.committee_id === c.id) && <li className="text-[13px] text-cx-muted">None yet.</li>}
            </ul>
            <ActionForm action={saveMeeting} reset className="grid gap-3 md:grid-cols-4">
              <input type="hidden" name="committee" value={c.id} />
              <div><label className={labelCls} htmlFor={`mk${c.id}`}>Type</label><select id={`mk${c.id}`} name="kind" className={inputCls}><option value="meeting">Meeting</option><option value="agm">Annual general meeting</option><option value="resolution">Resolution</option></select></div>
              <div><label className={labelCls} htmlFor={`mh${c.id}`}>Date</label><input id={`mh${c.id}`} name="held_on" type="date" required defaultValue={today} className={inputCls} /></div>
              <div className="md:col-span-2"><label className={labelCls} htmlFor={`mt${c.id}`}>Title</label><input id={`mt${c.id}`} name="title" required maxLength={160} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor={`mr${c.id}`}>Resolution number</label><input id={`mr${c.id}`} name="resolution_no" maxLength={40} className={inputCls} /></div>
              <div className="md:col-span-3"><label className={labelCls} htmlFor={`mm${c.id}`}>Minutes or text</label><textarea id={`mm${c.id}`} name="minutes" rows={3} maxLength={20000} className={inputCls} /></div>
              <div className="md:col-span-3"><CommitteeUpload committee={c.id} /></div>
              <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" name="public" /> Show on the public page</label>
              <div><Submit className={btnPrimary}>Save record</Submit></div>
            </ActionForm>
          </div>
          <div className="border-t border-cx-line p-5">
            <ActionForm action={saveCommittee} className="grid gap-3 md:grid-cols-4">
              <input type="hidden" name="id" value={c.id} /><input type="hidden" name="name" value={c.name} />
              <div className="md:col-span-2"><label className={labelCls} htmlFor={`cd${c.id}`}>About this committee (public page)</label><input id={`cd${c.id}`} name="description" maxLength={1000} defaultValue={c.description ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor={`cs${c.id}`}>Page address (letters, numbers, dashes)</label><input id={`cs${c.id}`} name="slug" defaultValue={c.slug ?? ""} className={inputCls} /></div>
              <div className="flex items-end gap-3"><label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" name="public" defaultChecked={c.is_public} /> Public page</label><Submit className={btnPrimary}>Save</Submit></div>
            </ActionForm>
          </div>
        </Section>
      ))}
      <Section title="New committee">
        <ActionForm action={saveCommittee} reset className="grid gap-3 md:grid-cols-3">
          <div><label className={labelCls} htmlFor="nn">Name</label><input id="nn" name="name" required maxLength={120} placeholder="Alumni Association Committee" className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="nc">For a chapter (optional)</label><select id="nc" name="chapter_id" className={inputCls}><option value="">The association</option>{((chapters ?? []) as { id: number; name: string }[]).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div className="flex items-end"><Submit className={btnPrimary}>Create</Submit></div>
        </ActionForm>
        {!isOfficeAdmin && <p className="mt-2 text-[12.5px] text-cx-muted">Chapter admins can create committees for their own chapters only.</p>}
      </Section>
      {!committees.length && <Empty>No committee yet. Create one above, or finish an election: the winners create it.</Empty>}
    </div>
  );
}
