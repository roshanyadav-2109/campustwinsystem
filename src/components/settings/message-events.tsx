"use client";
// Messages and alerts: which message goes where (ticks, kept until Save; a message opens to change its words), the ways to send, and the
// last 50 that were sent. The app always gets every message.
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Choices, OpenButton, SidePanel, Sign } from "@/ui/kit";
import { Facts, None, Records, usePanelOpen } from "@/components/student/record-list";
import { Line, Notice, State, useAct } from "@/components/student/records";
import { saveEventChannels, saveTemplate, sendTestMessage, type Channel } from "@/app/dashboard/settings/messages/actions";
import { setNotifyGuardians } from "@/app/dashboard/settings/messages/parents-action";
import { LiveSwitch, PanelForm, SaveBar, SettingRow, SettingRows, SettingsHead, useDraft, Views } from "./kit";
import { MessageChannels, type ChannelState } from "./message-channels";

export type EventRow = { key: string; label: string; urgent: boolean; on: Record<Channel, boolean> };
export type TemplateRow = { event: string; channel: Channel | "inbox"; subject: string | null; body: string; externalId: string | null };
export type SentRow = { id: number; when: string; way: string; to: string; subject: string | null; status: string; word: string; error: string | null };
type Act = ReturnType<typeof useAct>;

const CH: { key: Channel; label: string }[] = [{ key: "sms", label: "SMS" }, { key: "whatsapp", label: "WhatsApp" }, { key: "email", label: "Email" }];

export function MessagesPage({ channels, events, templates, sent, canEdit, parents }: {
  channels: ChannelState[]; events: EventRow[]; templates: TemplateRow[]; sent: SentRow[]; canEdit: boolean; /** colleges and universities: whether parents are told as well; null: does not apply */ parents: boolean | null;
}) {
  const act = useAct();
  const live = Object.fromEntries(channels.map((c) => [c.channel, c.provider !== "off"])) as Record<Channel, boolean>;
  const list = { id: "sent", label: "Sent", body: <Sent rows={sent} /> };
  return (
    <div>
      <SettingsHead title="Messages and alerts" actions={canEdit && <Btn icon="paper-plane-tilt" disabled={act.pending} onClick={() => act.run(() => sendTestMessage(), undefined, "Sent")}>Send me a test message</Btn>} />
      {!canEdit && <Line>Only the office can change these settings.</Line>}
      <Views label="Messages and alerts" items={canEdit ? [
        { id: "where", label: "What goes where", body: <Where act={act} events={events} templates={templates} live={live} parents={parents} /> },
        { id: "ways", label: "Ways to send", body: <MessageChannels channels={channels} act={act} /> }, list,
      ] : [list]} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function Where({ act, events, templates, live, parents }: { act: Act; events: EventRow[]; templates: TemplateRow[]; live: Record<Channel, boolean>; parents: boolean | null }) {
  const ticks = useAct();
  const draft = useDraft(events);
  const [open, setOpen] = usePanelOpen<string>(null);
  const rows = draft.value, now = events.find((e) => e.key === open);
  const flip = (key: string, c: Channel) => { ticks.setProblem(null); draft.set((r) => r.map((e) => (e.key === key ? { ...e, on: { ...e.on, [c]: !e.on[c] } } : e))); };
  const n = rows.reduce((t, e, i) => t + CH.filter((c) => e.on[c.key] !== draft.base[i]?.on[c.key]).length, 0);
  return (
    <>
      {parents !== null && (
        <SettingRows label="Students and parents">
          <SettingRow label="Keep parents informed too" help="Notices, results and decisions always go to the students themselves.">
            <LiveSwitch checked={parents} label="Keep parents informed too" save={async (on) => { const r = await setNotifyGuardians(on); return r.startsWith("Could not save") ? { ok: false, error: r } : { ok: true }; }}
              askOff={{ title: "Stop telling parents?", text: "Parents no longer get notices, results and decisions. Students still do.", confirm: "Turn off" }} />
          </SettingRow>
        </SettingRows>
      )}
      {events.length === 0 ? <None art="no-messages">No messages yet.</None> : (
        <div className="overflow-x-auto">
          <table className="kc-table w-full text-left" aria-label="Which message goes where">
            <thead><tr><th scope="col" style={{ width: "40%" }}>Message</th><th scope="col" className="text-center">In the app</th>{CH.map((c) => <th key={c.key} scope="col" className="text-center">{c.label}{!live[c.key] && <small className="block font-normal">off now</small>}</th>)}<th className="kc-go"><span className="sr-only">Change the words</span></th></tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.key} data-row onClick={(x) => { if (!(x.target as HTMLElement).closest("button, input, label")) { act.setProblem(null); setOpen(e.key); } }}>
                  <th scope="row">{e.label}{e.urgent && <small className="block font-normal">At any hour</small>}</th>
                  <td className="text-center"><Sign kind="ok" label="Always" /></td>
                  {CH.map((c) => <td key={c.key} className="text-center"><input type="checkbox" aria-label={`${e.label} by ${c.label}`} checked={e.on[c.key]} onChange={() => flip(e.key, c.key)} /></td>)}
                  <td className="kc-go"><OpenButton label={`The words of ${e.label}`} open={open === e.key} onClick={() => { act.setProblem(null); setOpen(e.key); }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-4">SMS and WhatsApp wait until 7 am if they fall between 9 pm and 7 am, except for messages sent at any hour.</p>
      <SaveBar changed={draft.changed} act={ticks} words={`${n} ${n === 1 ? "change" : "changes"} not saved`} onUndo={draft.undo}
        onSave={() => ticks.run(() => saveEventChannels(rows.flatMap((e) => CH.map((c) => ({ event: e.key, channel: c.key, enabled: e.on[c.key] })))), draft.keep, "Saved")} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.label ?? ""}>{now && <Words key={now.key} event={now.key} templates={templates} act={act} />}</SidePanel>
      <Notice said={ticks.said} onClose={ticks.hush} />
    </>
  );
}

// The institution's own wording per message and channel. SMS in India must match the template registered on DLT, with its template id.
function Words({ event, templates, act }: { event: string; templates: TemplateRow[]; act: Act }) {
  const [channel, setChannel] = useState<Channel | "inbox">("sms");
  return (
    <div className="space-y-5">
      <p>Leave the words empty to use the usual ones.</p>
      <Choices label="Where" value={channel} onChange={([v]) => { act.setProblem(null); setChannel(v as Channel | "inbox"); }} options={[...CH.map((c) => ({ value: c.key, label: c.label })), { value: "inbox", label: "In the app" }]} />
      <WordsForm key={channel} event={event} channel={channel} saved={templates.find((t) => t.event === event && t.channel === channel)} act={act} />
    </div>
  );
}
function WordsForm({ event, channel, saved, act }: { event: string; channel: Channel | "inbox"; saved?: TemplateRow; act: Act }) {
  const [f, setF] = useState({ subject: saved?.subject ?? "", body: saved?.body ?? "", externalId: saved?.externalId ?? "" });
  return (
    <PanelForm act={act} save="Save the words" onSave={() => act.run(() => saveTemplate({ event, channel, ...f }), undefined, "Saved")}>
      {(channel === "email" || channel === "inbox") && <Field label={channel === "email" ? "Subject" : "Title"} htmlFor="w-subject"><Input id="w-subject" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>}
      <Field label="Words" htmlFor="w-body" hint="{student}, {school}, {date} and {amount} are filled in for each person."><Textarea id="w-body" rows={5} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
      {(channel === "sms" || channel === "whatsapp") && <Field label={channel === "sms" ? "DLT template ID" : "Name of the approved WhatsApp text"} htmlFor="w-ext" hint={channel === "sms" ? "The words must be exactly those registered on DLT. Phone companies stop an SMS that differs." : "The approved text that matches these words."}><Input id="w-ext" value={f.externalId} onChange={(e) => setF({ ...f, externalId: e.target.value })} /></Field>}
    </PanelForm>
  );
}

function Sent({ rows }: { rows: SentRow[] }) {
  const state = (r: SentRow, full?: boolean) => <State kind={r.status === "sent" ? "ok" : r.status === "failed" ? "act" : "word"} word={r.word} full={full} />;
  return (
    <Records label="The last 50 messages" none="Nothing sent yet."
      filters={[
        { key: "way", label: "Way", options: [{ value: "", label: "All" }, ...CH.map((c) => ({ value: c.label, label: c.label }))] },
        { key: "status", label: "Status", options: [{ value: "", label: "All" }, ...[...new Map(rows.map((r) => [r.status, r.word]))].map(([value, label]) => ({ value, label }))] },
      ]}
      columns={[{ label: "Message", width: "38%" }, { label: "When" }, { label: "Way" }, { label: "To", wide: true }, { label: "Status" }]}
      rows={rows.map((r) => ({ id: r.id, name: r.subject ?? "Message", tags: { way: r.way.split(",")[0], status: r.status }, cells: [r.subject ?? "Message", r.when, r.way, r.to, state(r)],
        body: <Facts facts={[["When", r.when], ["Way", r.way], ["To", r.to], ["Status", state(r, true)], ["What went wrong", r.error]]} /> }))} />
  );
}
