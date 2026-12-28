"use client";
// "Add to Google Calendar" or "Add to Outlook", by the account the person signs in with (src/lib/calendar-app.ts). It opens their own
// calendar with the event filled in; nothing is saved until they save it there.
import { createContext, useContext } from "react";
import { Icon } from "@/ui/icon";
import { btnClass } from "@/ui/parts";

/** live: a personal Microsoft account (outlook.com, hotmail.com), whose calendar has its own address */
export type CalendarApp = "google" | "outlook" | "live";
const App = createContext<CalendarApp | null>(null);
/** Set once by the page; null: not known, both are offered. */
export const CalendarAppProvider = ({ app, children }: { app: CalendarApp | null; children: React.ReactNode }) => <App.Provider value={app}>{children}</App.Provider>;

/** Days are yyyy-mm-dd and times hh:mm, in India time. Without a start it is a whole-day event, up to and with `to`. */
export type CalendarItem = { title: string; from: string; to?: string | null; starts?: string | null; ends?: string | null; place?: string | null };
const two = (n: number) => String(n).padStart(2, "0");
const after = (d: string) => { const n = new Date(`${d}T00:00:00Z`); n.setUTCDate(n.getUTCDate() + 1); return n.toISOString().slice(0, 10); };
function span(e: CalendarItem) {
  const last = e.to && e.to > e.from ? e.to : e.from;
  if (!e.starts) return { start: e.from, end: after(last), whole: true };
  const [h, m] = e.starts.split(":").map(Number), end = Math.min(h * 60 + m + 60, 1439); // no end given: an hour
  return { start: `${e.from}T${e.starts.slice(0, 5)}:00`, end: `${last}T${e.ends ? e.ends.slice(0, 5) : `${two(Math.floor(end / 60))}:${two(end % 60)}`}:00`, whole: false };
}
export function calendarLink(app: CalendarApp, e: CalendarItem): string {
  const { start, end, whole } = span(e), place: Record<string, string> = e.place ? { location: e.place } : {};
  // a space is written %20: Outlook would show a "+"
  const words = (o: Record<string, string>) => new URLSearchParams(o).toString().replace(/\+/g, "%20");
  if (app === "google") return `https://calendar.google.com/calendar/render?${words({ action: "TEMPLATE", text: e.title, dates: `${start}/${end}`.replace(/[-:]/g, ""), ctz: "Asia/Kolkata", ...place })}`;
  const at = (s: string) => (whole ? s : `${s}+05:30`);
  return `https://outlook.${app === "live" ? "live" : "office"}.com/calendar/0/deeplink/compose?${words({ path: "/calendar/action/compose", rru: "addevent", subject: e.title, startdt: at(start), enddt: at(end), allday: String(whole), ...place })}`;
}

export function AddToCalendar(e: CalendarItem) {
  const app = useContext(App);
  return (
    <div className="flex flex-wrap gap-2">
      {(app ? [app] : (["google", "outlook"] as const)).map((a) => (
        <a key={a} className={btnClass(32, "secondary", "")} href={calendarLink(a, e)} target="_blank" rel="noopener noreferrer"><Icon name="calendar-dots" size={18} />{a === "google" ? "Add to Google Calendar" : "Add to Outlook"}</a>
      ))}
    </div>
  );
}
