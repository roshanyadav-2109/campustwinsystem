"use client";
// The institution's own web address (0901): add it, the record to give IT, where it stands, and which address people use.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Btn } from "@/ui/parts";
import { Field, Input } from "@/components/ui/field";
import { Checkbox, ConfirmDialog, Radio, StateButton } from "@/ui/kit";
import { Facts, None, PanelButton, useClosePanel } from "@/components/student/record-list";
import { Line, Notice, State, useAct } from "@/components/student/records";
import { CopyLine, FormGroup, PanelForm, Problem, SaveBar, useDraft, Whole } from "@/components/settings/kit";
import { checkWebAddress, chooseWebAddress, removeWebAddress, saveWebAddress, type WebAddressView } from "./actions";

type Act = ReturnType<typeof useAct>;
type Answer = { ok: true; text?: string } | { ok: false; error: string };
const say = (p: Promise<Answer>) => p.then((r) => (r.ok ? { ok: true, message: r.text } : r));

export function WebAddressCard({ view, target }: { view: WebAddressView; target: string }) {
  const router = useRouter();
  const act = useAct();
  const choice = useAct();
  const h = view.host;
  const [last, setLast] = useState<Date | null>(h?.checked_at ? new Date(h.checked_at) : null);
  const [removing, setRemoving] = useState(false);
  const draft = useDraft({ own: h?.use_own ?? false, send: h?.send_ours ?? false });
  const v = draft.value;
  const waiting = !!h && view.me_main && (h.status === "waiting" || h.status === "checking");
  const busy = useRef(false);
  // While waiting for IT, check again by itself every 30 s (never sooner), only while the page is visible.
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(async () => {
      if (document.hidden || busy.current) return;
      busy.current = true;
      try { await checkWebAddress(); setLast(new Date()); router.refresh(); } finally { busy.current = false; }
    }, 30000);
    return () => clearInterval(id);
  }, [waiting, router]);

  if (!view.allowed) return <None art="no-access">An address of your own is for colleges and universities. Ask CampusTwin to switch it on for your school.</None>;
  const edit = view.me_main && !act.pending && !choice.pending;
  return (
    <div>
      {!view.me_main && <Line>Only the main admin{view.main_admin ? `, ${view.main_admin},` : ""} can change the web address.</Line>}
      <FormGroup title="Your address">
        <Whole>
          {!h ? (view.me_main ? <AddressForm act={act} was="" /> : <p>People open CampusTwin at {view.ours}.</p>) : (
            <>
              <p className="break-all text-[17px] font-semibold text-ink-900">{h.hostname}</p>
              <div className="mt-2">{h.status === "live" ? <State kind="ok" word="Works" full /> : h.status === "failed" ? <State kind="act" word={h.error ?? "There is a problem"} /> : h.error === "not_ready" ? "Our side is still being set up. It is checked again each time you open this page." : h.status === "checking" ? "Found. Its safety certificate is on its way." : "Waiting for your IT team to add the record below."}</div>
              {view.me_main && (
                <div className="mt-5 flex flex-wrap items-center gap-2">
                  {h.status !== "live" && <StateButton state={act.pending ? "working" : "ready"} ready="Check now" working="Checking" done="Checked" onClick={() => act.run(() => say(checkWebAddress()), () => setLast(new Date()), "Checked")} />}
                  <PanelButton kind="secondary" label="Change"><AddressForm act={act} was={h.hostname} /></PanelButton>
                  <Btn kind="danger" disabled={act.pending} onClick={() => { act.setProblem(null); setRemoving(true); }}>Remove</Btn>
                </div>
              )}
              {last && h.status !== "live" && view.me_main && <p className="mt-3" suppressHydrationWarning>Last checked at {last.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</p>}
              {!removing && <Problem act={act} className="mt-3" />}
            </>
          )}
        </Whole>
      </FormGroup>
      {h && h.status !== "live" && (
        <FormGroup title="For your IT team">
          <Whole>
            <p className="mb-4">Ask them to add one CNAME record where your domain is managed. It can take up to an hour.</p>
            <div className="grid gap-4">
              <div><p className="kc-label mb-1.5 font-semibold">Name</p><CopyLine label="Name of the record" value={h.hostname} /></div>
              <div><p className="kc-label mb-1.5 font-semibold">Points to</p><CopyLine label="What the record points to" value={target} /></div>
            </div>
            <div className="mt-4"><PanelButton kind="quiet" label="More for IT"><Facts facts={[["Type", "CNAME"], ["Proxy", "Off, DNS only"], ["Certificate", "Made for you"]]} /></PanelButton></div>
          </Whole>
        </FormGroup>
      )}
      {h && (
        <FormGroup title="Which one people use">
          <Whole>
            <div role="radiogroup" aria-label="Which address people use">
              <Radio className="flex w-full" name="wa-use" label="Our address" help={view.ours} checked={!v.own} disabled={!edit} onChange={() => draft.set({ own: false, send: false })} />
              <Radio className="flex w-full" name="wa-use" label="Your own address" help={`${h.hostname}. Links and emails use it. Our address keeps working.`} checked={v.own} disabled={!edit} onChange={() => draft.set({ ...v, own: true })} />
            </div>
            {view.product === "campustwin" && v.own && <Checkbox className="ml-7 flex" label="Take people who open our address to yours" checked={v.send} disabled={!edit} onChange={(e) => draft.set({ ...v, send: e.target.checked })} />}
            {h.use_own && !h.in_use && <p className="mt-3">People use our address until yours works.</p>}
          </Whole>
        </FormGroup>
      )}
      {view.me_main && <SaveBar changed={draft.changed} act={choice} onUndo={draft.undo} onSave={() => choice.run(() => say(chooseWebAddress(v.own, v.send)), draft.keep, "Saved")} />}
      <ConfirmDialog open={removing && !!h} onClose={() => { act.setProblem(null); setRemoving(false); }} title={`Remove ${h?.hostname ?? ""}?`} confirm="Remove" busy={act.pending} error={act.problem}
        onConfirm={() => act.run(() => say(removeWebAddress()), () => setRemoving(false), "Removed")}>People will use {view.ours}.</ConfirmDialog>
      <Notice said={act.said ?? choice.said} onClose={() => { act.hush(); choice.hush(); }} />
    </div>
  );
}

function AddressForm({ act, was }: { act: Act; was: string }) {
  const close = useClosePanel();
  const [name, setName] = useState(was);
  return (
    <PanelForm act={act} save="Save" ready={!!name.trim()} onSave={() => act.run(() => say(saveWebAddress(name)), close, "Saved. Now give the record to your IT team.")}>
      <Field label="Address" htmlFor="wa-host" hint="A part in front of your institution's own domain."><Input id="wa-host" required value={name} placeholder="erp.youruni.ac.in" onChange={(e) => setName(e.target.value)} /></Field>
    </PanelForm>
  );
}
