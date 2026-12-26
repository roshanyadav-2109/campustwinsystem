import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { KIND_LABEL, ROLE_LABEL } from "@/lib/statute";
import { Section, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveCommittee, addCommitteeMember, removeCommitteeMember } from "./actions";

export const metadata = { title: "Committees" };
export const dynamic = "force-dynamic";

type C = { id: number; name: string; kind: string; quorum: number; term_from: string | null; term_to: string | null; public_listed: boolean; show_process: boolean; confidential: boolean; contact_email: string | null; contact_phone: string | null; address: string | null };
type M = { id: number; committee_id: number; user_id: string | null; name: string; role: string; show_public: boolean };

export default async function Page() {
  const { db, org } = await requireAdmin();
  const l = loose(db);
  const [{ data: cs }, { data: ms }, { data: people }] = await Promise.all([
    l.from("committee").select("*").eq("org_id", org.id).eq("active", true).order("name"),
    l.from("committee_member").select("id, committee_id, user_id, name, role, show_public").eq("org_id", org.id).eq("active", true).order("role"),
    l.rpc("committee_people", { p_org: org.id }),
  ]);
  const ppl = (people ?? []) as { user_id: string; email: string }[];
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-[13.5px] text-cx-text-2">Members read every case sent to their committee, including confidential ones. You cannot add yourself; another desk admin does it, and every change is logged. A member who signs in needs a role first under People and roles (committee member or ombudsperson).</p>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {((cs ?? []) as C[]).map((c) => (
          <Section key={c.id} title={c.name} desc={`${KIND_LABEL[c.kind]}, quorum ${c.quorum}`}>
            <ul className="mb-3 space-y-1 text-[13.5px] text-cx-text-2">
              {((ms ?? []) as M[]).filter((m) => m.committee_id === c.id).map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2"><span>{m.name}, {ROLE_LABEL[m.role]}{m.user_id ? "" : ", no sign-in"}{m.show_public ? ", public" : ""}</span>
                  <ActionForm action={removeCommitteeMember}><input type="hidden" name="id" value={m.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm></li>
              ))}
            </ul>
            <ActionForm action={addCommitteeMember} reset className="grid gap-2 border-t border-cx-line pt-3 sm:grid-cols-2">
              <input type="hidden" name="committee" value={c.id} />
              <div><label className={labelCls} htmlFor={`u${c.id}`}>Person with a sign-in</label>
                <select id={`u${c.id}`} name="user" className={inputCls}><option value="">External (no sign-in)</option>{ppl.map((p) => <option key={p.user_id} value={p.user_id}>{p.email}</option>)}</select></div>
              <div><label className={labelCls} htmlFor={`r${c.id}`}>Role</label><select required id={`r${c.id}`} name="role" className={inputCls}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div><label className={labelCls} htmlFor={`n${c.id}`}>Name</label><input required id={`n${c.id}`} name="name" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor={`e${c.id}`}>Email</label><input id={`e${c.id}`} name="email" type="email" className={inputCls} /></div>
              <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="show_public" className="h-4 w-4 accent-cx-text" />Show on the public page</label>
              <div><Submit className={btnGhost}>Add member</Submit></div>
            </ActionForm>
            <details className="mt-3 border-t border-cx-line pt-3"><summary className="cursor-pointer text-[13px] text-cx-link">Committee details and public page</summary>
              <CommitteeForm c={c} /></details>
          </Section>
        ))}
        <Section title="New committee"><CommitteeForm /></Section>
      </div>
    </div>
  );
}

function CommitteeForm({ c }: { c?: C }) {
  const k = c?.id ?? "new";
  return (
    <ActionForm action={saveCommittee} reset={!c} className="mt-2 grid gap-2 sm:grid-cols-2">
      {c && <input type="hidden" name="id" value={c.id} />}
      <div><label className={labelCls} htmlFor={`cn${k}`}>Name</label><input id={`cn${k}`} name="name" required maxLength={150} defaultValue={c?.name ?? ""} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor={`ck${k}`}>Type</label><select id={`ck${k}`} name="kind" defaultValue={c?.kind ?? "sgrc"} className={inputCls}>{Object.entries(KIND_LABEL).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
      <div><label className={labelCls} htmlFor={`cq${k}`}>Quorum</label><input id={`cq${k}`} name="quorum" type="number" required min={1} max={25} defaultValue={c?.quorum ?? 3} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor={`cm${k}`}>Contact email</label><input id={`cm${k}`} name="contact_email" defaultValue={c?.contact_email ?? ""} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor={`cf${k}`}>Term from</label><input id={`cf${k}`} name="term_from" type="date" defaultValue={c?.term_from ?? ""} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor={`ct${k}`}>Term to</label><input id={`ct${k}`} name="term_to" type="date" defaultValue={c?.term_to ?? ""} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor={`cp${k}`}>Contact phone</label><input id={`cp${k}`} name="contact_phone" defaultValue={c?.contact_phone ?? ""} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor={`ca${k}`}>Address</label><input id={`ca${k}`} name="address" defaultValue={c?.address ?? ""} className={inputCls} /></div>
      <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="public_listed" defaultChecked={c?.public_listed} className="h-4 w-4 accent-cx-text" />Show on the public committees page</label>
      <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="show_process" defaultChecked={c?.show_process ?? true} className="h-4 w-4 accent-cx-text" />Show the complaint process and timelines</label>
      <label className="flex items-center gap-2 text-[13px] text-cx-text-2 sm:col-span-2"><input type="checkbox" name="confidential" defaultChecked={c?.confidential || ["icc", "anti_ragging", "sc_st_cell"].includes(c?.kind ?? "")} className="h-4 w-4 accent-cx-text" />Only members see its meetings</label>
      <div className="sm:col-span-2"><Submit className={c ? btnGhost : btnPrimary}>{c ? "Save committee" : "Add committee"}</Submit></div>
    </ActionForm>
  );
}
