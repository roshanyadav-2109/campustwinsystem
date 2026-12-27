import { SOON_MODULES, type SoonModule } from "@/core/routes";
import { resetModules, setModuleState } from "@/app/console/actions";
import { Section, btnGhost } from "@/components/console/ui";

// Which features an institution has (owner, 27 Dec 2026: set from the console, each institution different).
// On: works. Coming soon: closed, but its menu line stays and says it is coming (they do this on another platform today).
// Off: not shown to anyone.
const FEATURES: { key: SoonModule; label: string; desc: string }[] = [
  { key: "fees", label: "Fees", desc: "Fee bills, online payment and receipts" },
  { key: "library", label: "Library", desc: "Catalogue, issues and returns" },
  { key: "homework", label: "Homework", desc: "Assignments and submissions" },
  { key: "hr", label: "Staff leave", desc: "Staff leave requests and approvals" },
  { key: "transport", label: "Transport", desc: "Routes, buses and live tracking" },
];
const STATES = [["on", "On"], ["soon", "Coming soon"], ["off", "Off"]] as const;

export function FeatureSwitches({ id, kind, modules, overrides, locked = false }: {
  id: number; kind: "school" | "university"; modules: Record<string, boolean>; overrides: Record<string, boolean>;
  /** a campus follows its university */
  locked?: boolean;
}) {
  return (
    <Section title="Features" desc={locked ? "This campus follows its university. Change them on the university." : "What this institution can use. Coming soon keeps the menu line and opens a coming soon page."} flush
      right={!locked && Object.keys(overrides).length ? (
        <form action={resetModules}><input type="hidden" name="id" value={id} /><input type="hidden" name="kind" value={kind} /><button className={btnGhost}>Reset to plan</button></form>
      ) : undefined}>
      <ul className="divide-y divide-cx-line">
        {FEATURES.map((f) => {
          const now = modules[f.key] ? "on" : f.key in SOON_MODULES && modules[`soon_${f.key}`] ? "soon" : "off";
          return (
            <li key={f.key}>
              <form action={setModuleState} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <input type="hidden" name="id" value={id} /><input type="hidden" name="key" value={f.key} /><input type="hidden" name="kind" value={kind} />
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-cx-text">{f.label}</p>
                  <p className="text-[12px] text-cx-muted">{f.desc}</p>
                </div>
                <div role="group" aria-label={f.label} className="flex shrink-0 rounded-md border border-cx-line p-0.5">
                  {STATES.map(([v, label]) => (
                    <button key={v} name="state" value={v} disabled={locked} aria-pressed={now === v}
                      className={`h-7 rounded px-2.5 text-[12.5px] disabled:cursor-not-allowed ${now === v ? "bg-cx-text font-medium text-white" : "text-cx-text-2 enabled:hover:bg-black/5"}`}>{label}</button>
                  ))}
                </div>
              </form>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
