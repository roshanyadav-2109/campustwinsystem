/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAdminClient } from "@/lib/supabase/admin";
import { can, getConsoleUser } from "@/lib/support";
import { ActForm } from "@/components/console/link-forms";
import { Section, btnGhost, btnPrimary, inputCls, labelCls } from "@/components/console/ui";
import { RechargeFields } from "@/components/console/gst";
import { rechargeAi, setAiFeature } from "@/app/console/link-actions";

const FEATURES: [string, string, string][] = [
  ["ai_calling", "AI calling", "Admissions"], ["call_summary", "Call summary", "Admissions"], ["call_first", "Who to call first", "Admissions"], ["ready_reply", "Ready replies", "Admissions"],
  ["voice_call", "Voice call", "CampusTwin"], ["lesson_plan", "Lesson plans and worksheets", "CampusTwin"], ["remarks", "Report card remarks", "CampusTwin"], ["complaints", "Complaint sorting", "Desk"], ["bills", "Bill reading", "Finance"],
];
const rupees = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

// The AI features of one account: what is switched on, and the balance it recharged. The institution sees every feature; the requests its main account sends (1167) wait here
// and close by themselves once the feature is switched on or the recharge is added.
export async function AiAccount({ account }: { account: string }) {
  const u = await getConsoleUser();
  if (!u) return null;
  const core = (createAdminClient() as any).schema("core");
  const [{ data: on, error }, { data: a }, { data: q }, { data: g }] = await Promise.all([
    core.from("ai_feature").select("feature, is_on").eq("account_id", account),
    core.from("ai_account").select("balance_paise, daily_free_tokens, paise_per_1000_tokens").eq("account_id", account).maybeSingle(),
    core.from("ai_ask").select("id, kind, feature, paise, gst_pct, gst_paise, by_name, at").eq("account_id", account).eq("status", "open").order("at"),
    core.from("gst_setting").select("is_on, pct").eq("kind", "wallet").maybeSingle(),
  ]);
  const asks = (q ?? []) as { id: number; kind: string; feature: string | null; paise: number | null; gst_pct: number; gst_paise: number; by_name: string | null; at: string }[];
  if (error) return null;
  // a waiting request is paid with the GST it was asked with
  const ask = asks.find((x) => x.kind === "recharge"), gstOn = ask ? Number(ask.gst_pct) > 0 : !!g?.is_on, gstPct = Number(ask?.gst_pct) || Number(g?.pct ?? 18);
  const live = new Set(((on ?? []) as { feature: string; is_on: boolean }[]).filter((x) => x.is_on).map((x) => x.feature));
  const balance = Number(a?.balance_paise ?? 0), rate = Number(a?.paise_per_1000_tokens ?? 50), free = Number(a?.daily_free_tokens ?? 20000);
  const change = can(u, "inst.manage"), money = can(u, "money.manage");
  return (
    <Section title="AI features" flush>
      {asks.length > 0 && (
        <ul aria-label="Requests" className="divide-y divide-cx-line border-b border-cx-line bg-amber-50">
          {asks.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-[13.5px]">
              <span className="font-medium text-cx-text">{x.kind === "recharge" ? `Wants to recharge ${rupees(x.paise ?? 0)}${x.gst_paise > 0 ? `, pays ${rupees((x.paise ?? 0) + x.gst_paise)} with GST` : ""}` : `Wants ${FEATURES.find(([k]) => k === x.feature)?.[1] ?? x.feature}`}</span>
              <span className="text-[12.5px] text-cx-text-2">{[x.by_name, new Date(x.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })].filter(Boolean).join(", ")}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_280px]">
        <ul className="divide-y divide-cx-line">
          {FEATURES.map(([k, name, product]) => (
            <li key={k} className="flex items-center justify-between gap-3 px-5 py-2.5">
              <span className="min-w-0 text-[13.5px]"><span className="block font-medium text-cx-text">{name}</span><span className="block text-[12.5px] text-cx-muted">{product}</span></span>
              <span className="flex shrink-0 items-center gap-3">
                <span className={`text-[13px] font-medium ${live.has(k) ? "text-emerald-700" : "text-cx-muted"}`}>{live.has(k) ? "On" : "Off"}</span>
                {change && <ActForm action={setAiFeature} submit={live.has(k) ? "Switch off" : "Switch on"} btn={btnGhost} className="flex items-center gap-2"><input type="hidden" name="account" value={account} /><input type="hidden" name="feature" value={k} /><input type="hidden" name="on" value={live.has(k) ? "0" : "1"} /></ActForm>}
              </span>
            </li>
          ))}
        </ul>
        <div className="border-t border-cx-line p-5 lg:border-l lg:border-t-0">
          <p className="text-[13px] text-cx-muted">Balance</p>
          <p className="text-[24px] font-semibold leading-8 tabular-nums text-cx-text">{rupees(balance)}</p>
          <p className="text-[13px] text-cx-muted">About {Math.floor((balance * 1000) / rate).toLocaleString("en-IN")} tokens</p>
          <p className="mb-5 text-[13px] text-cx-muted">{free.toLocaleString("en-IN")} free tokens a day</p>
          {money && (
            <ActForm action={rechargeAi} submit="Add recharge" btn={btnPrimary} className="space-y-3">
              <input type="hidden" name="account" value={account} />
              <RechargeFields key={`${ask?.id}-${ask?.paise}-${gstOn}-${gstPct}`} rupees={ask?.paise ? ask.paise / 100 : null} on={gstOn} pct={gstPct} />
              <div><label htmlFor="ai-ref" className={labelCls}>Payment reference</label><input id="ai-ref" name="ref" required maxLength={80} className={inputCls} /></div>
            </ActForm>
          )}
        </div>
      </div>
    </Section>
  );
}
