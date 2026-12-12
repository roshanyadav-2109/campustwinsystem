"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { checkWebAddress, chooseWebAddress, removeWebAddress, saveWebAddress, type WebAddressView } from "./actions";

const STATUS: Record<string, { text: string; tone: string }> = {
  waiting: { text: "Waiting for DNS", tone: "text-ink-700" },
  checking: { text: "Checking. The certificate is on its way.", tone: "text-ink-700" },
  live: { text: "Live", tone: "text-up" },
  failed: { text: "Problem", tone: "text-down" },
};

// The institution's own web address (0901): add it, the DNS record to give IT, where it stands, and which address to use.
export function WebAddressCard({ view, target }: { view: WebAddressView; target: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(!view.host);
  const [useOwn, setUseOwn] = useState(view.host?.use_own ?? false);
  const [send, setSend] = useState(view.host?.send_ours ?? false);
  const h = view.host;
  const [last, setLast] = useState<Date | null>(h?.checked_at ? new Date(h.checked_at) : null);
  const waiting = !!h && !editing && view.me_main && (h.status === "waiting" || h.status === "checking");
  const busy = useRef(false);
  // While waiting for DNS, check again by itself every 30 s (never sooner), only while the page is visible.
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(async () => {
      if (document.hidden || busy.current) return;
      busy.current = true;
      try { await checkWebAddress(); setLast(new Date()); router.refresh(); } finally { busy.current = false; }
    }, 30000);
    return () => clearInterval(id);
  }, [waiting, router]);
  const edit = view.me_main && view.allowed && !pending;
  const run = (fn: () => Promise<{ ok: true; text?: string } | { ok: false; error: string }>, after?: () => void) => {
    setMsg(null);
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? (r.text ? { ok: true, text: r.text } : null) : { ok: false, text: r.error });
      if (r.ok) { after?.(); router.refresh(); }
    });
  };

  if (!view.allowed) {
    return (
      <Card><CardBody className="pt-5 text-[14px] text-ink-700">
        Own addresses are for colleges and universities. Ask CampusTwin to switch it on for your school.
      </CardBody></Card>
    );
  }

  return (
    <div className="space-y-5">
      {!view.me_main && (
        <p className="text-[13px] text-ink-700">Only the main admin{view.main_admin ? `, ${view.main_admin},` : ""} can change the web address.</p>
      )}

      <Card>
        <CardHeader title="Your address" />
        <CardBody className="space-y-4 pt-3">
          {h && !editing ? (
            <div className="space-y-1 text-[14px]">
              <div className="font-medium text-ink-900">{h.hostname}</div>
              <div className={STATUS[h.status]?.tone}>{STATUS[h.status]?.text}</div>
              {h.status === "failed" && h.error && <div className="text-[12.5px] text-ink-500">{h.error}</div>}
              {h.status !== "live" && h.error === "not_ready" && (
                <div className="text-[12.5px] text-ink-500">Our side is still being set up. It is checked again each time you open this page.</div>
              )}
            </div>
          ) : (
            <form className="max-w-md space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => saveWebAddress(name), () => setEditing(false)); }}>
              <Field label={<>Address <span className="text-cx-bad">*</span></>} htmlFor="wa-host" hint="A subdomain of your institution's own domain.">
                <Input id="wa-host" required value={name} disabled={!edit} placeholder="erp.youruni.ac.in" onChange={(e) => setName(e.target.value)} />
              </Field>
              {view.me_main && (
                <div className="flex gap-2">
                  <Button type="submit" disabled={!edit || !name.trim()}>{pending ? "Saving" : "Save"}</Button>
                  {h && <Button type="button" variant="subtle" onClick={() => setEditing(false)}>Cancel</Button>}
                </div>
              )}
            </form>
          )}
          {h && !editing && view.me_main && (
            <div className="flex flex-wrap gap-2">
              {h.status !== "live" && <Button variant="subtle" disabled={pending} onClick={() => run(checkWebAddress, () => setLast(new Date()))}>{pending ? "Checking" : "Refresh"}</Button>}
              {last && h.status !== "live" && <span className="self-center text-[12.5px] text-ink-500">Last checked {last.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>}
              <Button variant="subtle" disabled={pending} onClick={() => { setName(h.hostname); setEditing(true); }}>Change</Button>
              <Button variant="ghost" disabled={pending} onClick={() => { if (confirm(`Remove ${h.hostname}? People will use ${view.ours}.`)) run(removeWebAddress); }}>Remove</Button>
            </div>
          )}
        </CardBody>
      </Card>

      {h && h.status !== "live" && (
        <Card>
          <CardHeader title="DNS record for your IT team" />
          <CardBody className="space-y-2 pt-3 text-[14px]">
            <table className="w-full max-w-2xl text-left">
              <thead className="text-[12.5px] text-ink-500"><tr><th className="py-1 pr-4 font-medium">Type</th><th className="py-1 pr-4 font-medium">Name</th><th className="py-1 font-medium">Points to</th></tr></thead>
              <tbody className="font-mono text-[13px] text-ink-900"><tr><td className="py-1 pr-4">CNAME</td><td className="py-1 pr-4 break-all">{h.hostname}</td><td className="py-1 break-all">{target}</td></tr></tbody>
            </table>
            <p className="text-[12.5px] text-ink-500">DNS only (not proxied). It can take up to an hour. The certificate is made for you.</p>
          </CardBody>
        </Card>
      )}

      {h && (
        <Card>
          <CardHeader title="Which address to use" />
          <CardBody className="space-y-2 pt-3">
            <label className="flex items-start gap-2 text-[14px] text-ink-900">
              <input type="radio" name="wa-use" className="mt-1" checked={!useOwn} disabled={!edit} onChange={() => { setUseOwn(false); setSend(false); }} />
              <span><span className="font-medium">Use our address</span><span className="block text-[12.5px] text-ink-500">{view.ours}</span></span>
            </label>
            <label className="flex items-start gap-2 text-[14px] text-ink-900">
              <input type="radio" name="wa-use" className="mt-1" checked={useOwn} disabled={!edit} onChange={() => setUseOwn(true)} />
              <span>
                <span className="font-medium">Use your own address</span>
                <span className="block text-[12.5px] text-ink-500">{h.hostname}. Links and emails use it. Our address keeps working.</span>
              </span>
            </label>
            {view.product === "campustwin" && useOwn && (
              <label className="ml-6 flex items-start gap-2 text-[14px] text-ink-900">
                <input type="checkbox" className="mt-1" checked={send} disabled={!edit} onChange={(e) => setSend(e.target.checked)} />
                <span>Send visitors of our address to yours</span>
              </label>
            )}
            {h.use_own && !h.in_use && <p className="text-[12.5px] text-ink-700">Waiting for your address to go live. People use ours until then.</p>}
            {view.me_main && (
              <Button disabled={!edit || (useOwn === h.use_own && send === h.send_ours)} onClick={() => run(() => chooseWebAddress(useOwn, send))}>
                {pending ? "Saving" : "Save"}
              </Button>
            )}
          </CardBody>
        </Card>
      )}

      {msg && <p className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`} role="status">{msg.text}</p>}
    </div>
  );
}
