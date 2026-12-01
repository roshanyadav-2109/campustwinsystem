"use client";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { alumniLinkState, sendToAlumni, type AlumniLink } from "@/app/dashboard/accreditation/linkd-actions";

// LINK-D (0592): an open alumni survey can be sent to the institution's Eternity Alumni members. Their answers stay
// anonymous and arrive here as "from Eternity Alumni", counting in PO attainment like any other answer.
export function AlumniSend({ survey, open }: { survey: number; open: boolean }) {
  const [state, setState] = useState<AlumniLink>(null);
  const [batch, setBatch] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => { start(async () => setState(await alumniLinkState())); }, [survey]);
  if (!state?.on) return null;
  const sent = state.sent[String(survey)];
  const queued = state.pending.includes(survey);
  return (
    <div className="space-y-2 border-t border-hair pt-3">
      <p className="font-medium">Eternity Alumni</p>
      {sent ? <p className="text-ink-700">Sent to your alumni on {new Date(sent.at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}: {sent.answers} answer{sent.answers === 1 ? "" : "s"} from Eternity Alumni so far.</p>
        : queued ? <p className="text-ink-700">On its way to Eternity Alumni.</p>
        : !open ? <p className="text-ink-500">Open the survey to send it to your verified alumni in Eternity Alumni.</p> : (
          <div className="flex flex-wrap items-end gap-2">
            <label className="block w-40">Batch (optional)<Input className="mt-1" type="number" min={1950} max={2100} value={batch} onChange={(e) => setBatch(e.target.value)} placeholder="All batches" /></label>
            <Button size="sm" variant="subtle" disabled={pending} onClick={() => start(async () => {
              const r = await sendToAlumni(survey, batch ? Number(batch) : null);
              setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
              if (r.ok) setState(await alumniLinkState());
            })}>Send to alumni members</Button>
          </div>
        )}
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-up" : "text-down"}>{msg.text}</p>}
    </div>
  );
}
