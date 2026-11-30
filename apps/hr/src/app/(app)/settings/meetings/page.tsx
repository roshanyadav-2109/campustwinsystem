import { requireOwnerOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { meetConfig } from "@/lib/meeting-config";
import { Section, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { disconnectCalendar } from "./actions";

export const metadata = { title: "Interview calendar" };

const MSG: Record<string, string> = {
  connected: "Connected. HR can now choose this for video interviews.", failed: "The connection did not finish. Try again.",
  norefresh: "The provider did not give lasting access. Try again and accept every question.", denied: "Only the owner or an HR Head can do this.",
  off: "This calendar is not switched on for this service yet.", bad: "Unknown provider.",
};
const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

// One connection per provider for the whole organisation: interview meetings are created on that account's calendar.
export default async function MeetingsSettings({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const ctx = await requireOwnerOrHead();
  const msg = MSG[(await searchParams).msg ?? ""];
  const { data } = await loose(ctx.db).from("meeting_conn").select("provider, account, connected_at").eq("org_id", ctx.org.id);
  const conns = new Map(((data ?? []) as { provider: string; account: string | null; connected_at: string }[]).map((c) => [c.provider, c]));
  const rows: { p: "google" | "microsoft"; name: string; what: string }[] = [
    { p: "google", name: "Google Meet", what: "Meetings are made on the connected Google account's calendar." },
    { p: "microsoft", name: "Microsoft Teams", what: "Meetings are made on the connected Microsoft 365 account's calendar." },
  ];
  return (
    <div>
      {msg && <p role="status" className="mb-4 rounded-md border border-cx-border px-3 py-2 text-[13px] text-cx-text-2">{msg}</p>}
      <Section title="Video links for interviews" desc="When HR schedules an interview they can have a Meet or Teams link made for them. Eternity HR only creates, moves and cancels the interview events it made; it does not read your calendar. Without a connection, HR can still paste their own Zoom, Jitsi or any other link.">
        <ul className="divide-y divide-cx-line">
          {rows.map(({ p, name, what }) => {
            const c = conns.get(p);
            const on = meetConfig(p) !== null;
            return (
              <li key={p} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div>
                  <p className="text-[14px] font-medium text-cx-text">{name}</p>
                  <p className="text-[12.5px] text-cx-muted">{c ? `Connected by ${c.account ?? "an administrator"} on ${when(c.connected_at)}.` : on ? what : "Not switched on for this service yet."}</p>
                </div>
                {c ? (
                  <ActionForm action={disconnectCalendar}><input type="hidden" name="provider" value={p} /><Submit className={btnQuiet} pending="Disconnecting">Disconnect and delete token</Submit></ActionForm>
                ) : on ? <a className={btnGhost} href={`/api/meetings/start?provider=${p}`}>Connect {name}</a> : null}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-[12.5px] text-cx-muted">Sign in with the account whose calendar should hold the interviews (a shared HR account is a good choice). Candidates and the panel are invited only if HR ticks that box when scheduling.</p>
      </Section>
    </div>
  );
}
