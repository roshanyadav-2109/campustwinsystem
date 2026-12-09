import Link from "next/link";
import { requireGivingOffice } from "@/lib/giving-access";
import { loose } from "@/lib/loose";
import { fmtDate, inr, inrShort, FUND_LABEL } from "@/lib/format";
import { PageHeader, Section, Empty, Status, btnGhost, btnPrimary, btnQuiet, inputCls, labelCls, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { deleteRow, saveCampaignFull, saveTeam, saveTier, toggleCampaignActive } from "../../giving/actions";

export const metadata = { title: "Campaigns" };

type Camp = { id: number; title: string; description: string | null; story: string | null; goal: number | null; fund_type: string; eligible_80g: boolean; active: boolean; slug: string | null; is_public: boolean;
  show_wall: boolean; deadline: string | null; matching_note: string | null; min_amount: number; suggested_amounts: number[]; issuing_entity_id: number | null };

export default async function Campaigns({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { db, org, isFinance } = await requireGivingOffice();
  const sp = await searchParams;
  const l = loose(db);
  const [{ data: camps }, { data: entities }, { data: teams }, { data: tiers }, { data: raised }] = await Promise.all([
    l.from("campaign").select("*").eq("org_id", org.id).order("active", { ascending: false }).order("created_at", { ascending: false }),
    l.from("issuing_entity").select("id, name, is_default").eq("org_id", org.id).order("name"),
    l.from("fund_team").select("id, campaign_id, label, goal, batch_year").eq("org_id", org.id).order("label"),
    l.from("donor_tier").select("id, campaign_id, name, min_total").eq("org_id", org.id).order("min_total"),
    l.from("donation").select("campaign_id, amount").eq("org_id", org.id).eq("status", "recorded").eq("is_test", false).limit(50000),
  ]);
  const list = (camps ?? []) as Camp[];
  const sum = new Map<number, number>();
  for (const d of (raised ?? []) as { campaign_id: number; amount: number }[]) sum.set(d.campaign_id, (sum.get(d.campaign_id) ?? 0) + Number(d.amount));
  const selected = sp.c === "new" ? null : list.find((c) => String(c.id) === sp.c) ?? null;
  const editing = sp.c === "new" || !!selected;
  const ents = (entities ?? []) as { id: number; name: string; is_default: boolean }[];
  const tm = ((teams ?? []) as { id: number; campaign_id: number; label: string; goal: number | null; batch_year: number | null }[]).filter((t) => t.campaign_id === selected?.id);
  const tr = ((tiers ?? []) as { id: number; campaign_id: number | null; name: string; min_total: number }[]).filter((t) => t.campaign_id === null || t.campaign_id === selected?.id);

  return (
    <div>
      <PageHeader title="Campaigns" sub="Public giving pages, goals, teams and donor recognition">
        <Link href="/office/campaigns?c=new" className={btnPrimary}>New campaign</Link>
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_460px]">
        <Section flush>
          {list.length ? (
            <ul className="divide-y divide-cx-line">
              {list.map((c) => {
                const got = sum.get(c.id) ?? 0;
                return (
                  <li key={c.id} className={`px-5 py-3.5 ${c.active ? "" : "opacity-60"}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <Link href={`/office/campaigns?c=${c.id}`} className={`text-[15px] ${linkCls}`}>{c.title}</Link>
                      <span className="flex items-center gap-3">
                        <Status tone={c.is_public && c.active ? "ok" : "off"}>{c.is_public ? "Public page" : "Not public"}</Status>
                        <ActionForm action={toggleCampaignActive}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="active" value={c.active ? "0" : "1"} /><Submit className={btnQuiet}>{c.active ? "Close" : "Reopen"}</Submit></ActionForm>
                      </span>
                    </div>
                    <p className="text-[12.5px] text-cx-muted">{FUND_LABEL[c.fund_type]} fund{c.eligible_80g ? ", 80G" : ""}{c.deadline ? `, until ${fmtDate(c.deadline)}` : ""} · {inr(got)} raised{c.goal ? ` of ${inrShort(c.goal)}` : ""}{c.slug && c.is_public ? <> · <Link href={`/give/${c.slug}`} className={linkCls}>/give/{c.slug}</Link></> : null}</p>
                  </li>
                );
              })}
            </ul>
          ) : <Empty>No campaigns yet.</Empty>}
        </Section>

        {editing ? (
          <div className="space-y-4">
            <Section title={selected ? "Edit campaign" : "New campaign"}>
              <ActionForm action={saveCampaignFull} reset={!selected} className="space-y-3">
                {selected && <input type="hidden" name="id" value={selected.id} />}
                <div><label htmlFor="title" className={labelCls}>Title</label><input id="title" name="title" required maxLength={160} defaultValue={selected?.title} className={inputCls} /></div>
                <div><label htmlFor="story" className={labelCls}>Story (shown on the public page)</label><textarea id="story" name="story" rows={4} maxLength={8000} defaultValue={selected?.story ?? selected?.description ?? ""} className={inputCls} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label htmlFor="goal" className={labelCls}>Goal (₹)</label><input id="goal" name="goal" inputMode="decimal" defaultValue={selected?.goal ?? ""} className={inputCls} /></div>
                  <div><label htmlFor="deadline" className={labelCls}>Ends on</label><input id="deadline" name="deadline" type="date" defaultValue={selected?.deadline ?? ""} className={inputCls} /></div>
                  <div><label htmlFor="fund_type" className={labelCls}>Kind of fund</label><select id="fund_type" name="fund_type" defaultValue={selected?.fund_type ?? "specific"} className={inputCls}><option value="specific">Specific purpose</option><option value="corpus">Corpus (endowment)</option><option value="general">General</option></select></div>
                  <div><label htmlFor="min_amount" className={labelCls}>Smallest gift (₹)</label><input id="min_amount" name="min_amount" required inputMode="decimal" defaultValue={selected?.min_amount ?? 100} className={inputCls} /></div>
                </div>
                <div><label htmlFor="suggested" className={labelCls}>Suggested amounts (₹, comma separated)</label><input id="suggested" name="suggested" defaultValue={(selected?.suggested_amounts ?? [500, 1000, 5000]).join(", ")} className={inputCls} /></div>
                <div><label htmlFor="slug" className={labelCls}>Public page address</label><div className="flex items-center gap-1 text-[13px] text-cx-muted">/give/<input required id="slug" name="slug" defaultValue={selected?.slug ?? ""} placeholder="library-wing" className={inputCls} /></div></div>
                <div><label htmlFor="matching_note" className={labelCls}>Matching gift note (optional)</label><input id="matching_note" name="matching_note" maxLength={300} defaultValue={selected?.matching_note ?? ""} placeholder="Every rupee is matched by the 1995 batch up to ₹5 lakh" className={inputCls} /></div>
                <div>
                  <label htmlFor="issuing_entity_id" className={labelCls}>Receipts are issued by</label>
                  <select id="issuing_entity_id" name="issuing_entity_id" defaultValue={selected?.issuing_entity_id ?? ""} className={inputCls}><option value="">Default issuer</option>{ents.map((e) => <option key={e.id} value={e.id}>{e.name}{e.is_default ? " (default)" : ""}</option>)}</select>
                  {!ents.length && <p className="mt-1 text-[12px] text-cx-muted">Set up who signs receipts under <Link href="/office/gateway" className={linkCls}>Payments</Link>.</p>}
                </div>
                <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="eligible_80g" defaultChecked={selected?.eligible_80g ?? true} className="h-4 w-4 accent-cx-text" /> Gifts qualify for 80G</label>
                <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="is_public" defaultChecked={selected?.is_public ?? false} className="h-4 w-4 accent-cx-text" /> Show a public page anyone can give from</label>
                <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="show_wall" defaultChecked={selected?.show_wall ?? true} className="h-4 w-4 accent-cx-text" /> Show the donor wall (only donors who agreed)</label>
                <div className="flex gap-2"><Submit className={btnPrimary} pending="Saving">Save campaign</Submit><Link href="/office/campaigns" className={btnGhost}>Done</Link></div>
                {!isFinance && <p className="text-[12px] text-cx-faint">Office admins can edit campaigns. Receipt rules and money stay with the finance role.</p>}
              </ActionForm>
            </Section>
            {selected && (
              <>
                <Section title="Fundraising teams" desc="A batch or group that raises together; a leaderboard shows on the public page.">
                  <ul className="mb-3 divide-y divide-cx-line">
                    {tm.map((t) => <li key={t.id} className="flex items-center justify-between py-2 text-[13.5px]"><span>{t.label}{t.goal ? ` · goal ${inrShort(t.goal)}` : ""}</span><ActionForm action={deleteRow}><input type="hidden" name="table" value="fund_team" /><input type="hidden" name="id" value={t.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm></li>)}
                    {!tm.length && <li className="py-2 text-[13px] text-cx-muted">No teams.</li>}
                  </ul>
                  <ActionForm action={saveTeam} reset className="grid grid-cols-3 gap-2">
                    <input type="hidden" name="campaign_id" value={selected.id} />
                    <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Team name <input name="label" required maxLength={80} placeholder="Batch of 2005" aria-label="Team name" className={`${inputCls} col-span-3`} /></label>
                    <input name="batch_year" inputMode="numeric" placeholder="Batch year" aria-label="Batch year" className={inputCls} />
                    <input name="goal" inputMode="decimal" placeholder="Goal ₹" aria-label="Goal" className={inputCls} />
                    <Submit className={btnGhost}>Add team</Submit>
                  </ActionForm>
                </Section>
                <Section title="Recognition tiers" desc="A donor's tier is the highest one their total reaches. Tiers without a campaign apply to all.">
                  <ul className="mb-3 divide-y divide-cx-line">
                    {tr.map((t) => <li key={t.id} className="flex items-center justify-between py-2 text-[13.5px]"><span>{t.name} from {inr(t.min_total)}{t.campaign_id === null ? " (all campaigns)" : ""}</span><ActionForm action={deleteRow}><input type="hidden" name="table" value="donor_tier" /><input type="hidden" name="id" value={t.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm></li>)}
                    {!tr.length && <li className="py-2 text-[13px] text-cx-muted">No tiers.</li>}
                  </ul>
                  <ActionForm action={saveTier} reset className="grid grid-cols-3 gap-2">
                    <input type="hidden" name="campaign_id" value={selected.id} />
                    <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Tier name <input name="name" required maxLength={60} placeholder="Patron" aria-label="Tier name" className={inputCls} /></label>
                    <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Total at which it starts <input name="min_total" required inputMode="decimal" placeholder="From ₹" aria-label="Total at which it starts" className={inputCls} /></label>
                    <Submit className={btnGhost}>Add tier</Submit>
                  </ActionForm>
                </Section>
              </>
            )}
          </div>
        ) : (
          <Section title="How campaigns work"><p className="text-[14px] leading-6 text-cx-text-2">Choose a campaign to edit it, or add a new one. A campaign with a public page can take gifts from anyone, with or without a login, straight into your own payment account. Teams and recognition tiers are added to a saved campaign.</p></Section>
        )}
      </div>
    </div>
  );
}
