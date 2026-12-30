/* eslint-disable @typescript-eslint/no-explicit-any */
import { requirePerm } from "@/lib/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { ConsoleTable, ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { JobForm, KeyCard, KeyForm, type JobRow, type KeyRow } from "@/components/console/ai-keys";

export const metadata = { title: "AI keys" };
const JOBS: [string, string][] = [["call_first", "Who to call first"], ["ready_reply", "Ready replies"], ["call_summary", "Call summary"], ["ai_calling", "AI calling"], ["voice_call", "Voice call"]];
const NAME: Record<string, string> = { ...Object.fromEntries(JOBS), test: "Test" };
const when = (d: string) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
type Run = { ref: string; at: string; feature: string; key_name: string | null; state: string; seconds: number; tokens_in: number | null; tokens_out: number | null; error: string | null };

// Every AI key of our company and what each one does (1173). Institutions never see this page; they pay from their balance.
export default async function AiKeys() {
  await requirePerm("settings");
  const core = (createAdminClient() as any).schema("core");
  const [{ data: ks, error }, { data: js }, { data: rs }] = await Promise.all([
    core.from("ai_key").select("id, name, kind, base_url, model, config, last4, test_ok, test_note, tested_at").order("id"),
    core.from("ai_job").select("feature, key_id, paise_per_minute, max_minutes"),
    core.from("ai_run").select("ref, at, feature, key_name, state, seconds, tokens_in, tokens_out, error").order("at", { ascending: false }).limit(20),
  ]);
  if (error) return <p role="alert" className="text-[13.5px] text-rose-700">The AI keys could not be opened.</p>;
  const jobs: JobRow[] = JOBS.map(([feature, name]) => ({ key_id: null, paise_per_minute: null, max_minutes: 5, ...((js ?? []) as JobRow[]).find((j) => j.feature === feature), feature, name }));
  const keys: KeyRow[] = ((ks ?? []) as any[]).map((k) => ({ ...k, tested: k.tested_at ? when(k.tested_at) : null, jobs: jobs.filter((j) => j.key_id === k.id).map((j) => j.name) }));
  return (
    <div className="space-y-4">
      <ZoneHeader title="AI keys" />
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Section title="Which key does what" flush><ul className="divide-y divide-cx-line">{jobs.map((j) => <JobForm key={j.feature} j={j} keys={keys} />)}</ul></Section>
          {keys.length > 0 && <Section title="Your keys" flush><ul className="divide-y divide-cx-line">{keys.map((k) => <KeyCard key={k.id} k={k} />)}</ul></Section>}
          <Section title="Last used" flush>
            <ConsoleTable<Run> bare rows={(rs ?? []) as Run[]} rowKey={(r) => r.ref} empty="Not used yet" columns={[
              { key: "job", label: "Job", render: (r) => NAME[r.feature] ?? r.feature }, { key: "key", label: "Key", render: (r) => r.key_name ?? "" },
              { key: "used", label: "Used", render: (r) => (r.seconds ? `${Math.ceil(r.seconds / 60)} min` : r.tokens_in != null ? `${((r.tokens_in ?? 0) + (r.tokens_out ?? 0)).toLocaleString("en-IN")} tokens` : "") },
              { key: "result", label: "Result", render: (r) => (r.state === "failed" ? <span className="text-rose-700">✕ {r.error ?? "Did not work"}</span> : r.state === "done" ? <span className="text-emerald-700">✓ Done</span> : "Going on") },
              { key: "when", label: "When", render: (r) => when(r.at) },
            ]} />
          </Section>
        </div>
        <div className="space-y-4">
          <Section title="Add a key"><KeyForm key={keys.length} /></Section>
          <Section title="Good to know">
            <ul className="space-y-2.5 text-[13.5px] leading-5 text-cx-text-2">
              <li>A saved key is locked away. Nobody can read it here again.</li>
              <li>Use a paid Google account. On the free one, Google may use what is sent and people may read it.</li>
              <li>Calls need this address in the Bolna agent&apos;s webhook box: <span className="break-all font-medium text-cx-text">https://admissions.campustwin.org/api/connectors/ai-call</span></li>
              {process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && <li className="text-rose-700">This is the demo and anyone can open it. Do not put your main key here.</li>}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
