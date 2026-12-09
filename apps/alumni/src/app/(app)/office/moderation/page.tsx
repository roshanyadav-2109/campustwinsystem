import { redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, btnPrimary, btnGhost, btnQuiet, Status, Table, td } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { moderateItem, sanctionMember, liftSanction } from "../../engage-actions";

export const metadata = { title: "Moderation" };

type Item = { kind: string; id: string; ref?: string | null; title: string; detail: string | null; who: string | null; at: string };
const LABEL: Record<string, string> = { job: "Job", achievement: "Achievement", group_post: "Held group post", group_report: "Reported group post", photo: "Event photo", business: "Business listing", yearbook: "Yearbook entry", chat_report: "Reported private message" };

export default async function Moderation() {
  const ctx = await requireSetUp();
  if (!ctx.isOfficeAdmin && !ctx.hasAny(["moderator"])) redirect("/home");
  const { db, org } = ctx;
  const l = loose(db);
  const [{ data: q }, { data: sanctions }] = await Promise.all([
    l.rpc("moderation_queue", { p_org: org.id }),
    l.from("member_sanction").select("id, member_id, kind, reason, until, created_at").eq("org_id", org.id).is("lifted_at", null).order("created_at", { ascending: false }).limit(50),
  ]);
  const items = (q ?? []) as Item[];
  // reading a reported private message is logged, so ask only when there is one
  const { data: reports } = items.some((i) => i.kind === "chat_report") ? await l.rpc("chat_reports", { p_org: org.id }) : { data: [] };
  const reported = new Map(((reports ?? []) as { id: number; body: string; sender: string; sender_id: number }[]).map((r) => [String(r.id), r]));
  const names = new Map<number, string>();
  const ids = ((sanctions ?? []) as { member_id: number }[]).map((s) => s.member_id);
  if (ids.length) {
    const { data } = await l.from("member").select("id, full_name").in("id", ids);
    for (const m of (data ?? []) as { id: number; full_name: string }[]) names.set(m.id, m.full_name);
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Moderation" sub="Everything waiting for a decision, in one place. Every action is recorded in the audit trail." />
      <Section flush>
        {items.length ? (
          <ul className="divide-y divide-cx-line">
            {items.map((it) => {
              const rep = it.kind === "chat_report" ? reported.get(it.id) : null;
              return (
                <li key={`${it.kind}-${it.id}`} className="px-5 py-4">
                  <p className="text-[12px] font-medium text-cx-muted">{LABEL[it.kind] ?? it.kind} · {fmtWhen(it.at)}{it.who ? ` · ${it.who}` : ""}</p>
                  <p className="text-[15px] font-semibold text-cx-text">{it.title}</p>
                  {it.detail && <p className="text-[13.5px] text-cx-text-2">{it.detail}</p>}
                  {rep && <blockquote className="mt-1 border-l-2 border-cx-line pl-3 text-[13.5px] text-cx-text">&ldquo;{rep.body}&rdquo; <span className="text-cx-faint">from {rep.sender}</span></blockquote>}
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    {it.kind !== "chat_report" && (
                      <ActionForm action={moderateItem}><input type="hidden" name="kind" value={it.kind} /><input type="hidden" name="id" value={it.id} /><input type="hidden" name="ref" value={it.ref ?? ""} /><input type="hidden" name="decision" value="approve" /><Submit className={btnPrimary}>Approve</Submit></ActionForm>
                    )}
                    {it.kind === "chat_report" ? (
                      <>
                        {(["dismiss", "hide", "mute", "suspend"] as const).map((d) => (
                          <ActionForm key={d} action={moderateItem} className="flex items-end gap-2"><input type="hidden" name="kind" value="chat_report" /><input type="hidden" name="id" value={it.id} /><input type="hidden" name="decision" value={d} />
                            {d !== "dismiss" && d !== "hide" && <input name="reason" placeholder="Reason" className={inputCls} />}<Submit className={d === "dismiss" ? btnGhost : btnQuiet}>{d === "dismiss" ? "Dismiss" : d === "hide" ? "Hide message" : d === "mute" ? "Mute sender 7 days" : "Suspend sender"}</Submit></ActionForm>
                        ))}
                      </>
                    ) : (
                      <ActionForm action={moderateItem} className="flex items-end gap-2"><input type="hidden" name="kind" value={it.kind} /><input type="hidden" name="id" value={it.id} /><input type="hidden" name="ref" value={it.ref ?? ""} /><input type="hidden" name="decision" value="reject" />
                        <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" placeholder="Reason" required maxLength={300} className={inputCls} /></label><Submit className={btnGhost}>Decline or hide</Submit></ActionForm>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <Empty>Nothing is waiting.</Empty>}
      </Section>
      <Section title="Muted and suspended" desc="A suspended alumnus keeps their record but loses messaging and posting." flush>
        {(sanctions ?? []).length ? (
          <Table head={[{ label: "Alumnus" }, { label: "What" }, { label: "Why" }, { label: "Until" }, { label: "" }]}>
            {((sanctions ?? []) as { id: number; member_id: number; kind: string; reason: string; until: string | null }[]).map((s) => (
              <tr key={s.id}><td className={td}>{names.get(s.member_id) ?? `#${s.member_id}`}</td><td className={td}><Status tone="warn">{s.kind}</Status></td><td className={td}>{s.reason}</td><td className={td}>{s.until ? fmtWhen(s.until) : "until lifted"}</td>
                <td className={td}><ActionForm action={liftSanction}><input type="hidden" name="id" value={s.id} /><Submit className={btnQuiet}>Lift</Submit></ActionForm></td></tr>
            ))}
          </Table>
        ) : <Empty>No one is muted or suspended.</Empty>}
        <div className="border-t border-cx-line p-5">
          <ActionForm action={sanctionMember} reset className="flex flex-wrap items-end gap-2">
            <div><label htmlFor="sm" className="mb-1 block text-[12.5px] text-cx-text-2">Alumnus number</label><input id="sm" name="member" required inputMode="numeric" className={`${inputCls} w-28`} /></div>
            <div><label htmlFor="sk" className="mb-1 block text-[12.5px] text-cx-text-2">Action</label><select id="sk" name="kind" className={inputCls}><option value="mute">Mute (no posting or messages)</option><option value="suspend">Suspend community access</option></select></div>
            <div><label htmlFor="sd" className="mb-1 block text-[12.5px] text-cx-text-2">Days (blank = until lifted)</label><input id="sd" name="days" inputMode="numeric" className={`${inputCls} w-28`} /></div>
            <div><label htmlFor="sr" className="mb-1 block text-[12.5px] text-cx-text-2">Reason</label><input id="sr" name="reason" required maxLength={300} className={inputCls} /></div>
            <Submit className={btnPrimary}>Apply</Submit>
          </ActionForm>
          <p className="mt-2 text-[12px] text-cx-muted">The alumnus number is shown on the alumnus&apos;s record under Alumni records.</p>
        </div>
      </Section>
    </div>
  );
}
