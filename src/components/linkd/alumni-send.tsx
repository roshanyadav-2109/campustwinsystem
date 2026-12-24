"use client";
import { useEffect, useState, useTransition } from "react";
import { Btn, Fld, Input, Note } from "@/ui/parts";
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
  const problem = msg && !msg.ok ? msg.text : null;
  return (
    <section className="space-y-3 rounded-[8px] bg-panel p-4">
      <h3 className="font-semibold">Eternity Alumni</h3>
      {sent ? <p>Sent on {new Date(sent.at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}. {sent.answers} answer{sent.answers === 1 ? "" : "s"} so far.</p>
        : queued ? <p>On its way to Eternity Alumni.</p>
        : !open ? <p>Open the survey to send it to your verified alumni.</p> : <>
          <Fld label="Batch" htmlFor="al-b"><Input id="al-b" type="number" min={1950} max={2100} value={batch} onChange={(e) => setBatch(e.target.value)} placeholder="All batches" /></Fld>
          <Btn disabled={pending} onClick={() => start(async () => {
            const r = await sendToAlumni(survey, batch ? Number(batch) : null);
            setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
            if (r.ok) setState(await alumniLinkState());
          })}>{pending ? "Sending" : "Send to alumni members"}</Btn>
        </>}
      {problem ? <Note ok={false}>{problem}</Note> : msg && <Note ok>{msg.text}</Note>}
    </section>
  );
}
