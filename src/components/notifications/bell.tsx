"use client";
// The bell at the top right. Notifications open in the side panel over whatever page the person is on (owner, 28 Dec 2026:
// "in side panel, not screen"). Old links to /dashboard/notifications arrive as ?notifications=1 and open the same panel.
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { SidePanel } from "@/ui/kit";
import { Empty } from "@/ui/parts";
import { ShellIcon } from "@/ui/shell-icons";
import { PrefsPanel } from "@/components/notifications/prefs-panel";
import { createClient } from "@/lib/supabase/client";
import { inbox, type Inbox, type Note } from "@/app/dashboard/notifications/actions";

const ist = (d: string | number, o: Intl.DateTimeFormatOptions) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...o });
const dayOf = (d: string | number) => ist(d, { day: "numeric", month: "long", year: "numeric" });

const never = () => () => { /* never changes */ };

export function Bell({ unread, onRead }: { unread: number; onRead: () => void }) {
  const router = useRouter(), path = usePathname(), asked = useSearchParams().get("notifications") === "1";
  const [pressed, setPressed] = useState(false);
  const [box, setBox] = useState<Inbox | "failed" | null>(null);
  const [how, setHow] = useState(false);
  // the server draws no panel: one asked for by the address opens right after the first paint
  const here = useSyncExternalStore(never, () => true, () => false);
  const open = here && (pressed || asked);
  useEffect(() => {
    if (!open) return;
    let on = true;
    inbox().then((x) => {
      if (!on) return;
      setBox(x ?? "failed");
      // seen once the list is on screen; the new ones stay marked until the panel is closed
      const ids = (x?.notes ?? []).filter((r) => r.isNew).map((r) => r.id);
      if (ids.length) void createClient().rpc("mark_notifications_read" as never, { p_ids: ids } as never).then(({ error }) => { if (!error) onRead(); });
    }, () => { if (on) setBox("failed"); });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once each time the panel opens
  }, [open]);
  const close = () => { setPressed(false); setHow(false); setBox(null); if (asked) router.replace(path, { scroll: false }); };
  const list = box && box !== "failed" ? box : null;
  const days = new Map<string, Note[]>();
  for (const r of list?.notes ?? []) { const k = dayOf(r.at); days.set(k, [...(days.get(k) ?? []), r]); }
  const today = list ? dayOf(list.now) : "", yesterday = list ? dayOf(list.now - 86_400_000) : "";
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} title="Notifications" onClick={() => (open ? close() : setPressed(true))}
        className="sh-ib relative flex h-9 w-9 items-center justify-center rounded-[var(--ct-r)] text-[var(--ct-text-2)] hover:bg-[var(--ct-paper)] hover:text-[var(--ct-text)]">
        <ShellIcon name="bell" size={20} />
        {unread > 0 && <span className="sh-dot absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--ct-crimson)] ring-2 ring-white" aria-hidden />}
      </button>
      {open && createPortal(
        <SidePanel open title={how ? "How I am told" : "Notifications"} onClose={close}
          foot={how ? <button type="button" className="kc-btn kc-btn-subtle kc-btn-md" onClick={() => setHow(false)}>Back to notifications</button>
            : list && list.prefs.length > 0 ? <button type="button" className="kc-btn kc-btn-subtle kc-btn-md" onClick={() => setHow(true)}>How I am told</button> : undefined}>
          {how && list ? <PrefsPanel prefs={list.prefs} /> : !box ? <p role="status" className="py-10 text-center">Opening</p>
            : box === "failed" ? <p role="alert" className="py-10 text-center">Your notifications could not be loaded. Close this and try again.</p>
              : !box.notes.length ? <Empty art="no-notifications" title="No notifications yet" className="py-10" />
                : [...days].map(([day, notes]) => (
                  <section key={day} className="note-day" aria-label={day}>
                    <h3>{day === today ? "Today" : day === yesterday ? "Yesterday" : day}</h3>
                    <ul>{notes.map((r) => <li key={r.id} data-new={r.isNew ? "" : undefined}><NoteItem r={r} onOpen={close} /></li>)}</ul>
                  </section>
                ))}
        </SidePanel>, document.getElementById("main") ?? document.body)}
    </>
  );
}

function NoteItem({ r, onOpen }: { r: Note; onOpen: () => void }) {
  const inside = (
    <>
      <span className="note-top"><b>{r.title}</b><time dateTime={r.at}>{ist(r.at, { hour: "numeric", minute: "2-digit" })}</time></span>
      {r.isNew && <span className="sr-only">New</span>}
      {r.body && <span className="note-body">{r.body}</span>}
    </>
  );
  return !r.to ? <div className="note">{inside}</div> : r.to.external ? <a className="note" href={r.to.href}>{inside}</a> : <Link className="note" href={r.to.href} onClick={onOpen}>{inside}</Link>;
}
