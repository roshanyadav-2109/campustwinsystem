// Group settings (0880, 0881): the same screen in HR, Desk, Operations and Finance (copied as is into each app).
// A trust group is a head office and its campuses. Here the head office's admins create the group, add and remove
// campuses and say who may see group figures. A member that is a campus takes its HR / Desk / Operations links from the
// institution's Campus links list (shown read only here); only a member that is no campus (a trust office) is linked
// here, by picking from a list. Names are never matched. Only the institution's main admin applies links; other admins'
// changes wait for approval on the Campus links screen (0882). Finance shows only the links part.
import Link from "next/link";
import { Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { newGroup, addCampus, removeCampus, saveLinks, giveAccess, removeAccess } from "@/lib/group-actions";

type Opt = { id: string | number; name: string };
type Link1 = { saved: string | number | null; from_campus?: boolean };
type Member = { org: string; name: string; label: string | null; head_office: boolean; campus?: string | null; links: { hr: Link1; desk: Link1; ops: Link1 }; pending?: Record<string, string> | null };
type Person = { user_id: string; email: string | null; role: string };
export type GroupSettingsData = {
  product: string; org_name: string; main_admin?: boolean;
  groups: { id: number; name: string; owner: string; manage: boolean }[];
  group: null | {
    id: number; name: string; owner_org: string; members: Member[];
    choices: { hr: Opt[]; desk: Opt[]; ops: Opt[] }; candidates: Opt[]; people: Person[];
  };
};

const PRODUCTS = [["hr", "HR"], ["desk", "Desk"], ["ops", "Operations campus"]] as const;

/** `base`: the page this screen lives on (its ?g= switches group). `campusHref`: the Campus links screen. `linksOnly`: Finance. */
export function GroupSettings({ data, base, campusHref, linksOnly = false }: { data: GroupSettingsData | null; base: string; campusHref: string; linksOnly?: boolean }) {
  if (!data) return <Section><Empty>Only an admin of the head office can change group settings.</Empty></Section>;
  const mine = data.groups.filter((g) => g.manage);
  const others = data.groups.filter((g) => !g.manage);
  const g = data.group;

  if (!g) {
    if (linksOnly) return null;
    return (
      <div className="space-y-4">
        <Section title="Create a group" desc={`${data.org_name} becomes the head office. You then add its campuses.`}>
          <ActionForm action={newGroup} reset className="max-w-md space-y-3">
            <input type="hidden" name="back" value={base} />
            <div><label htmlFor="gs-name" className={labelCls}>Group name</label><input id="gs-name" name="name" required maxLength={120} className={inputCls} /></div>
            <Submit className={btnPrimary} pending="Creating">Create group</Submit>
          </ActionForm>
        </Section>
        {others.length > 0 && (
          <Section title="Groups in this institution">
            <ul className="space-y-1 text-[13.5px]">
              {others.map((o) => <li key={o.id}><span className="text-cx-text">{o.name}</span> <span className="text-cx-muted">, head office {o.owner}</span></li>)}
            </ul>
            <p className="mt-3 text-[13px] text-cx-muted">Only that head office&apos;s admins can change these. To manage one from here, they link this organisation as the head office&apos;s {productName(data.product)} in their group settings.</p>
          </Section>
        )}
      </div>
    );
  }

  const shown = PRODUCTS.filter(([p]) => g.choices[p].length > 0);
  const cols = `minmax(160px,1.2fr) ${shown.map(() => "minmax(150px,1fr)").join(" ")} auto`;
  const unlinked = g.members.filter((m) => shown.some(([p]) => m.links[p].saved == null)).length;

  return (
    <div className="space-y-4">
      {mine.length > 1 && (
        <div className="flex flex-wrap gap-3 text-[13px]">
          {mine.map((x) => x.id === g.id
            ? <span key={x.id} className="font-medium text-cx-text">{x.name}</span>
            : <Link key={x.id} href={`${base}?g=${x.id}`} className={linkCls}>{x.name}</Link>)}
        </div>
      )}
      <Section flush title={linksOnly ? "Links to HR, Desk and Operations" : g.name}
        desc={unlinked ? `${unlinked} not fully linked yet. Campuses are linked in Campus links; a member that is no campus is linked here.` : "Every campus is linked."}>
        {shown.length === 0 ? <Empty>This institution has no HR, Desk or Operations yet.</Empty> : (
          <div className="overflow-x-auto">
            <div className="min-w-[640px]">
              <div className="grid gap-3 border-b border-cx-line px-5 py-2.5 text-[12.5px] font-medium text-cx-muted" style={{ gridTemplateColumns: cols }}>
                <span>Campus</span>{shown.map(([p, t]) => <span key={p}>{t}</span>)}<span />
              </div>
              {g.members.map((m) => {
                const own = shown.filter(([p]) => !m.links[p].from_campus);
                const nameOf = (p: "hr" | "desk" | "ops", id: string | number | null) => g.choices[p].find((o) => String(o.id) === String(id))?.name ?? null;
                return (
                <div key={m.org} className="flex items-start gap-2 border-b border-cx-line px-5 py-3 last:border-b-0">
                  <ActionForm action={saveLinks} className="flex-1">
                    <div className="grid items-start gap-3" style={{ gridTemplateColumns: cols }}>
                      <input type="hidden" name="group_id" value={g.id} /><input type="hidden" name="member" value={m.org} /><input type="hidden" name="back" value={base} />
                      <div className="pt-2 text-[13.5px] text-cx-text">
                        {m.label || m.name}
                        {m.head_office && <span className="ml-1.5 text-[12px] text-cx-muted">head office</span>}
                        {m.label && <div className="text-[12px] text-cx-muted">{m.name}</div>}
                      </div>
                      {shown.map(([p, t]) => {
                        const l = m.links[p];
                        if (l.from_campus) {
                          const n = nameOf(p, l.saved);
                          return (
                            <div key={p} className="pt-2 text-[13.5px]">
                              {n ? <span className="text-cx-text">{n}</span> : <span className="text-cx-warn">Not linked yet</span>}
                              <div className="text-[12px]"><Link href={campusHref} className={linkCls}>Change in Link campuses</Link></div>
                            </div>
                          );
                        }
                        return (
                          <div key={p}>
                            <input type="hidden" name="for" value={p} /><input type="hidden" name={`o_${p}`} value={l.saved == null ? "" : String(l.saved)} />
                            <label htmlFor={`gs-${m.org}-${p}`} className="sr-only">{t} for {m.label || m.name}</label>
                            <select id={`gs-${m.org}-${p}`} name={`t_${p}`} defaultValue={l.saved == null ? "" : String(l.saved)} className={inputCls}>
                              <option value="">Not linked</option>
                              {g.choices[p].map((o) => <option key={o.id} value={String(o.id)}>{o.name}</option>)}
                            </select>
                            <p className={`mt-1 text-[12px] ${l.saved != null ? "text-cx-muted" : "text-cx-warn"}`}>{l.saved != null ? "Linked" : "Not linked yet"}</p>
                            {m.pending?.[p] !== undefined && (
                              <p className="text-[12px] text-cx-warn">Waiting for approval: {m.pending[p] ? nameOf(p, m.pending[p]) ?? "another one" : "remove the link"}</p>
                            )}
                          </div>
                        );
                      })}
                      <div className="pt-0.5">{own.length > 0 && <Submit className={btnGhost} pending="Saving">{data.main_admin ? "Save" : "Propose"}</Submit>}</div>
                    </div>
                  </ActionForm>
                  {!linksOnly && !m.head_office && (
                    <ActionForm action={removeCampus}>
                      <input type="hidden" name="group_id" value={g.id} /><input type="hidden" name="member" value={m.org} /><input type="hidden" name="back" value={base} />
                      <Submit className={btnQuiet} pending="...">Remove</Submit>
                    </ActionForm>
                  )}
                </div>
                );
              })}
            </div>
          </div>
        )}
        {!linksOnly && (
          <div className="border-t border-cx-line px-5 py-4">
            {g.candidates.length ? (
              <ActionForm action={addCampus} reset className="grid max-w-2xl items-end gap-3 md:grid-cols-[1fr_200px_auto]">
                <input type="hidden" name="group_id" value={g.id} /><input type="hidden" name="back" value={base} />
                <div><label htmlFor="gs-member" className={labelCls}>Add a campus</label>
                  <select id="gs-member" name="member" required defaultValue="" className={inputCls}>
                    <option value="" disabled>Choose</option>
                    {g.candidates.map((o) => <option key={o.id} value={String(o.id)}>{o.name}</option>)}
                  </select></div>
                <div><label htmlFor="gs-label" className={labelCls}>Short name (optional)</label><input id="gs-label" name="label" maxLength={80} className={inputCls} /></div>
                <Submit className={btnPrimary} pending="Adding">Add</Submit>
              </ActionForm>
            ) : <p className="text-[13px] text-cx-muted">Every organisation of this institution is already in a group.</p>}
          </div>
        )}
      </Section>

      {!linksOnly && (
        <Section title="Who may see group figures" desc="Group heads and viewers see every campus's figures on the Group page, read only. They also need a role at one campus.">
          {g.people.length > 0 && (
            <ul className="mb-4 space-y-1.5 text-[13.5px]">
              {g.people.map((p) => (
                <li key={p.user_id} className="flex items-center justify-between gap-3">
                  <span className="text-cx-text">{p.email ?? "Unknown person"} <span className="text-cx-muted">, {p.role === "head" ? "group head" : "viewer"}</span></span>
                  <ActionForm action={removeAccess}>
                    <input type="hidden" name="group_id" value={g.id} /><input type="hidden" name="user_id" value={p.user_id} /><input type="hidden" name="back" value={base} />
                    <Submit className={btnQuiet} pending="...">Remove</Submit>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          <ActionForm action={giveAccess} reset className="grid max-w-2xl items-end gap-3 md:grid-cols-[1fr_200px_auto]">
            <input type="hidden" name="group_id" value={g.id} /><input type="hidden" name="back" value={base} />
            <div><label htmlFor="gs-email" className={labelCls}>Email</label><input id="gs-email" name="email" type="email" required className={inputCls} /></div>
            <div><label htmlFor="gs-role" className={labelCls}>Access</label>
              <select id="gs-role" name="role" required defaultValue="viewer" className={inputCls}>
                <option value="viewer">Viewer</option><option value="head">Group head</option>
              </select></div>
            <Submit className={btnPrimary} pending="Saving">Give access</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}

function productName(p: string) {
  return p === "hr" ? "HR" : p === "desk" ? "Desk" : p === "ops" ? "Operations campus" : "Finance";
}
