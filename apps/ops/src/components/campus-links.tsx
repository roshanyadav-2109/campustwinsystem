// Campus links (0881): the same screen in HR, Desk, Operations and Finance (copied as is into each app).
// One list per institution: each CampusTwin campus (university campuses one by one) and its HR, Desk, Alumni, Placement
// and Finance organisation. Links are picked from the institution's own organisations and saved by ID; names are never
// matched. A suggestion is shown under the list but is not selected: it counts only once someone picks it and saves.
// Saving a row sends only the lists that were changed. Only the institution's main admin decides (0882): everyone else's
// changes go to the main admin as proposals, who approves or rejects them here.
import { Section, Empty, inputCls, btnGhost, btnPrimary, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveCampusLinks, decideLinkRequest } from "@/lib/group-actions";

type Opt = { id: string; name: string };
type L = { saved: string | null; suggest: string | null; pending?: { id: number; target: string } | null };
type Req = { id: number; product: string; by: string | null; at: string; place: string | null; to: string | null };
type Campus = { id: number; name: string; university_id: number | null; links: Record<string, L> };
export type CampusLinksData = {
  main_admin?: boolean;
  requests?: Req[];
  universities?: { id: number; name: string }[];
  campuses: Campus[];
  choices?: Record<string, Opt[]>;
};

const PRODUCTS = [["hr", "HR"], ["desk", "Desk"], ["alumni", "Alumni"], ["placement", "Placement"], ["finance", "Finance"]] as const;

export function CampusLinks({ data, base }: { data: CampusLinksData | null; base: string }) {
  if (!data) return <Section><Empty>Only an admin can change campus links.</Empty></Section>;
  if (!data.campuses.length) return <Section><Empty>This institution has no CampusTwin campuses, so there is nothing to link.</Empty></Section>;
  const choices = data.choices ?? {};
  const shown = PRODUCTS.filter(([p]) => (choices[p] ?? []).length > 0);
  if (!shown.length) return <Section><Empty>This institution has no other Eternity products yet.</Empty></Section>;
  const cols = `minmax(160px,1.2fr) ${shown.map(() => "minmax(150px,1fr)").join(" ")} auto`;
  const unis = data.universities ?? [];
  const blocks: { title: string | null; rows: Campus[] }[] = [
    { title: unis.length ? "Campuses" : null, rows: data.campuses.filter((c) => c.university_id == null) },
    ...unis.map((u) => ({ title: u.name, rows: data.campuses.filter((c) => c.university_id === u.id) })),
  ].filter((b) => b.rows.length > 0);
  const nameOf = (p: string, id: string | null) => (choices[p] ?? []).find((o) => o.id === id)?.name ?? null;
  const open = data.campuses.reduce((n, c) => n + shown.filter(([p]) => !c.links[p]?.saved).length, 0);
  const main = !!data.main_admin;
  const reqs = data.requests ?? [];
  const label = (p: string) => PRODUCTS.find(([k]) => k === p)?.[1] ?? (p === "ops" ? "Operations" : p);

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-cx-muted">
        Which organisation of each product belongs to each campus. Requests, staff, graduates and postings follow these links.
        A campus that is not linked goes to the institution&apos;s first organisation of that product. Operations runs on the campus itself, so it needs no link.
        {open > 0 && ` ${open} not linked yet.`}
        {main ? " You are the main admin of the institution: your changes apply at once, and you approve the changes others propose."
              : " Only the main admin of the institution decides. Your changes are sent to them for approval."}
      </p>
      {reqs.length > 0 && (
        <Section flush title={`Waiting for approval (${reqs.length})`}>
          <ul className="divide-y divide-cx-line">
            {reqs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[13.5px]">
                <span className="text-cx-text">
                  {r.place}: {label(r.product)} {r.to ? <>to {r.to}</> : <>link removed</>}
                  <span className="block text-[12px] text-cx-muted">Proposed by {r.by ?? "someone"} on {new Date(r.at).toLocaleDateString("en-IN")}</span>
                </span>
                {main && (
                  <span className="flex items-center gap-2">
                    <ActionForm action={decideLinkRequest}>
                      <input type="hidden" name="request" value={r.id} /><input type="hidden" name="approve" value="1" /><input type="hidden" name="back" value={base} />
                      <Submit className={btnPrimary} pending="Saving">Approve</Submit>
                    </ActionForm>
                    <ActionForm action={decideLinkRequest}>
                      <input type="hidden" name="request" value={r.id} /><input type="hidden" name="approve" value="0" /><input type="hidden" name="back" value={base} />
                      <Submit className={btnQuiet} pending="...">Reject</Submit>
                    </ActionForm>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {blocks.map((b, i) => (
        <Section key={i} flush title={b.title ?? undefined}>
          <div className="relative overflow-x-auto">
            <div className="min-w-[700px]">
              <div className="grid gap-3 border-b border-cx-line px-5 py-2.5 text-[12.5px] font-medium text-cx-muted" style={{ gridTemplateColumns: cols }}>
                <span>Campus</span>{shown.map(([p, t]) => <span key={p}>{t}</span>)}<span />
              </div>
              {b.rows.map((c) => (
                <ActionForm key={c.id} action={saveCampusLinks} className="border-b border-cx-line px-5 py-3 last:border-b-0">
                  <div className="grid items-start gap-3" style={{ gridTemplateColumns: cols }}>
                    <input type="hidden" name="school" value={c.id} /><input type="hidden" name="back" value={base} />
                    <div className="pt-2 text-[13.5px] text-cx-text">{c.name}</div>
                    {shown.map(([p, t]) => {
                      const l = c.links[p] ?? { saved: null, suggest: null };
                      const sug = l.saved ? null : nameOf(p, l.suggest);
                      const wait = l.pending ? (l.pending.target ? nameOf(p, l.pending.target) ?? "another organisation" : "remove the link") : null;
                      return (
                        <div key={p}>
                          <input type="hidden" name={`o_${p}`} value={l.saved ?? ""} />
                          <label htmlFor={`cl-${c.id}-${p}`} className="sr-only">{t} for {c.name}</label>
                          <select id={`cl-${c.id}-${p}`} name={`t_${p}`} defaultValue={l.saved ?? ""} className={inputCls}>
                            <option value="">Not linked</option>
                            {(choices[p] ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}{o.id === l.suggest && !l.saved ? " (suggested)" : ""}</option>)}
                          </select>
                          <p className={`mt-1 text-[12px] ${l.saved ? "text-cx-muted" : "text-cx-warn"}`}>
                            {l.saved ? "Linked" : sug ? `Suggested: ${sug}. Pick it to ${main ? "confirm" : "propose"}.` : "Not linked yet"}
                          </p>
                          {wait && <p className="text-[12px] text-cx-warn">Waiting for approval: {wait}</p>}
                        </div>
                      );
                    })}
                    <div className="pt-0.5"><Submit className={btnGhost} pending="Saving">{main ? "Save" : "Propose"}</Submit></div>
                  </div>
                </ActionForm>
              ))}
            </div>
          </div>
        </Section>
      ))}
    </div>
  );
}
