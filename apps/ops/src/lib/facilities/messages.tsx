import { inputBase, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { messageBooking } from "@/app/(app)/facilities/actions";
import { fmtWhen } from "@/lib/facilities/labels";
import type { Loose } from "@/lib/loose";

export type Msg = { booking_id: number; id: number; name: string; mine: boolean; body: string; at: string };

/** The messages of these bookings (1138). The database answers only the two sides of a booking. */
export async function bookingMessages(db: Loose, ids: number[]): Promise<Map<number, Msg[]>> {
  const out = new Map<number, Msg[]>();
  if (!ids.length) return out;
  const { data } = await db.rpc("ops_booking_messages", { p_ids: ids });
  for (const m of (data ?? []) as Msg[]) out.set(m.booking_id, [...(out.get(m.booking_id) ?? []), m]);
  return out;
}

export function Messages({ id, list, open }: { id: number; list: Msg[]; open: boolean }) {
  if (!open && !list.length) return null;
  return (
    <details className="w-full text-[13px]">
      <summary className="cursor-pointer text-cx-link">{list.length ? `Messages (${list.length})` : "Write a message"}</summary>
      <ul className="mt-1.5 space-y-1.5">
        {list.map((m) => (
          <li key={m.id} className="text-cx-text-2"><span className="font-medium text-cx-text">{m.mine ? "You" : m.name}</span> <span className="text-[12px] text-cx-muted">{fmtWhen(m.at)}</span><span className="block whitespace-pre-line">{m.body}</span></li>
        ))}
      </ul>
      {open && (
        <ActionForm action={messageBooking} className="mt-2 flex flex-wrap items-center gap-2" reset>
          <input type="hidden" name="id" value={id} />
          <input name="body" required maxLength={600} aria-label="Message" placeholder="Short message" className={`${inputBase} w-72 max-w-full`} />
          <Submit className={btnGhost} pending="Sending">Send</Submit>
        </ActionForm>
      )}
    </details>
  );
}
