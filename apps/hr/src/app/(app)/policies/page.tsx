import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { STAFF_CATEGORIES } from "@/lib/people";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { confirmPolicy, savePolicy, setPolicy } from "./actions";

export const metadata = { title: "Policies" };

type Policy = { id: number; title: string; body: string | null; link_url: string | null; staff_category: string | null; status: "draft" | "published" | "withdrawn"; version: number; published_at: string | null };
type Progress = { policy_id: number; total: number; read: number; waiting: string[] };
const FOR = new Map<string, string>(STAFF_CATEGORIES);

function Text({ p }: { p: Policy }) {
  return (
    <>
      {p.body && <p className="whitespace-pre-line text-[13.5px] text-cx-text-2">{p.body}</p>}
      {p.link_url && <p className="mt-2 text-[13.5px]"><a href={p.link_url} target="_blank" rel="noopener noreferrer" className={linkCls}>Open the document</a></p>}
    </>
  );
}

function PolicyForm({ p }: { p?: Policy }) {
  const k = p ? String(p.id) : "new";
  return (
    <ActionForm action={savePolicy} className="space-y-3">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
        <div><label htmlFor={`pt-${k}`} className={labelCls}>Title</label><input id={`pt-${k}`} name="title" required maxLength={150} defaultValue={p?.title ?? ""} className={inputCls} /></div>
        <div><label htmlFor={`pc-${k}`} className={labelCls}>For</label>
          <select id={`pc-${k}`} name="category" defaultValue={p?.staff_category ?? ""} className={inputCls}><option value="">All staff</option>{STAFF_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      </div>
      <div><label htmlFor={`pb-${k}`} className={labelCls}>Text</label><textarea id={`pb-${k}`} name="body" rows={6} maxLength={20000} defaultValue={p?.body ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`pl-${k}`} className={labelCls}>Link to the document (if not written above)</label><input id={`pl-${k}`} name="link" type="url" maxLength={500} placeholder="https://" defaultValue={p?.link_url ?? ""} className={inputCls} /></div>
      <Submit className={p ? btnGhost : btnPrimary}>{p ? "Save changes" : "Save as draft"}</Submit>
    </ActionForm>
  );
}

export default async function Policies() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data: flag } = await db.rpc("can_edit_records", { p_org: ctx.org.id });
  const hr = flag === true;
  if (!hr && !ctx.employeeId) redirect("/home");

  const [{ data }, { data: acks }, { data: me }, progress] = await Promise.all([
    db.from("staff_policy").select("id, title, body, link_url, staff_category, status, version, published_at").eq("org_id", ctx.org.id).order("title").limit(200),
    ctx.employeeId ? db.from("staff_policy_ack").select("policy_id, version, acked_at").eq("employee_id", ctx.employeeId).limit(1000) : Promise.resolve({ data: [] }),
    ctx.employeeId ? db.from("employee").select("staff_category").eq("id", ctx.employeeId).maybeSingle() : Promise.resolve({ data: null }),
    hr ? db.rpc("policy_progress", { p_org: ctx.org.id }) : Promise.resolve({ data: [] }),
  ]);
  const all = (data ?? []) as Policy[];
  const mineAcks = new Map(((acks ?? []) as { policy_id: number; version: number; acked_at: string }[]).map((a) => [`${a.policy_id}:${a.version}`, a.acked_at]));
  const category = (me as { staff_category: string | null } | null)?.staff_category ?? null;
  const mine = ctx.employeeId ? all.filter((p) => p.status === "published" && (!p.staff_category || p.staff_category === category)) : [];
  const waiting = mine.filter((p) => !mineAcks.has(`${p.id}:${p.version}`));
  const done = mine.filter((p) => mineAcks.has(`${p.id}:${p.version}`));
  const prog = new Map(((progress.data ?? []) as Progress[]).map((x) => [x.policy_id, x]));

  return (
    <div className="max-w-[960px]">
      <PageHeader title="Policies" />
      <div className="space-y-4">
        {waiting.map((p) => (
          <Section key={p.id} title={p.title}>
            <Text p={p} />
            <ActionForm action={confirmPolicy} className="mt-4 flex flex-wrap items-center gap-3">
              <input type="hidden" name="id" value={p.id} /><input type="hidden" name="version" value={p.version} />
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="read" required className="h-4 w-4 rounded border-cx-line-strong" /> I have read this *</label>
              <Submit className={btnPrimary}>Confirm</Submit>
            </ActionForm>
          </Section>
        ))}
        {done.length > 0 && (
          <Section title="Read by you" flush>
            <ul className="space-y-2">
              {done.map((p) => (
                <li key={p.id} className="rounded-[4px] border border-cx-line bg-cx-card px-5 py-3">
                  <details>
                    <summary className="cursor-pointer text-[14px] font-medium text-cx-text">{p.title} <span className="font-normal text-cx-muted">confirmed {fmtDate(String(mineAcks.get(`${p.id}:${p.version}`)).slice(0, 10))}</span></summary>
                    <div className="mt-3"><Text p={p} /></div>
                  </details>
                </li>
              ))}
            </ul>
          </Section>
        )}
        {!hr && !mine.length && <Section><Empty>No policies to read yet.</Empty></Section>}

        {hr && (
          <>
            <Section title="All policies" flush>
              {all.length ? (
                <ul className="space-y-2">
                  {all.map((p) => {
                    const g = prog.get(p.id);
                    return (
                      <li key={p.id} className="rounded-[4px] border border-cx-line bg-cx-card px-5 py-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[14px] font-medium text-cx-text">{p.title} <span className="font-normal text-cx-muted">({p.staff_category ? FOR.get(p.staff_category) : "All staff"})</span></p>
                          <Status tone={p.status === "published" ? "ok" : p.status === "draft" ? "warn" : "off"}>
                            {p.status === "published" ? (g ? `${g.read} of ${g.total} have read` : "Published") : p.status === "draft" ? "Draft" : "Withdrawn"}
                          </Status>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-3">
                          {p.status !== "published" && (
                            <ActionForm action={setPolicy}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="status" value="published" /><Submit className={btnGhost} pending="Publishing">Publish</Submit></ActionForm>
                          )}
                          {p.status === "published" && (
                            <ActionForm action={setPolicy}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="status" value="withdrawn" /><Submit className={btnQuiet} pending="Withdrawing">Withdraw</Submit></ActionForm>
                          )}
                        </div>
                        {g && g.waiting.length > 0 && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-[13px] text-cx-link">Not read yet: {g.waiting.length}</summary>
                            <p className="mt-2 text-[13px] text-cx-text-2">{g.waiting.join(", ")}</p>
                          </details>
                        )}
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[13px] text-cx-link">Edit</summary>
                          <div className="mt-3">
                            {p.status === "published" && <p className="mb-3 text-[13px] text-cx-muted">If you change the text or link, everyone is asked to read it again.</p>}
                            <PolicyForm p={p} />
                          </div>
                        </details>
                      </li>
                    );
                  })}
                </ul>
              ) : <Empty>No policies yet. Write one below.</Empty>}
            </Section>
            <Section title="New policy"><PolicyForm /></Section>
          </>
        )}
      </div>
    </div>
  );
}
