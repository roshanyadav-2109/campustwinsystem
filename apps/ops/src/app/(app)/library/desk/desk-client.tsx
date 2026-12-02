"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState, useTransition } from "react";
import { CameraScan } from "@/components/camera-scan";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";
import { findMembers, issueBook, memberState, renewLoan, returnByCode, returnLoan, scanCode, type Member, type MemberState } from "../actions";

// The issue and return desk. A barcode or RFID reader types into the focused box and presses Enter, so the same boxes
// work with a reader or by hand. Lend: scan the member card (or search), then scan each copy. Return: scan the copy.
const fmt = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export function DeskClient({ branch, canAct }: { branch: number; canAct: boolean }) {
  const [mode, setMode] = useState<"lend" | "return">("lend");
  const [member, setMember] = useState<MemberState | null>(null);
  const [memberLoans, setMemberLoans] = useState<any[]>([]);
  const [results, setResults] = useState<Member[]>([]);
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const memberRef = useRef<HTMLInputElement>(null);
  const copyRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  // back to the scan box once each save is done (boxes stay enabled, read-only while saving, so focus is not lost);
  // not after a camera read, where the phone keyboard would pop up
  const typed = useRef(true);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !pending && typed.current) ((mode === "lend" && !member) ? memberRef : copyRef).current?.focus();
    was.current = pending;
  }, [pending, mode, member]);

  const reload = async (m: MemberState) => {
    const again = await memberState(branch, m.kind, m.id);
    if (again.ok) { setMember(again.data.member); setMemberLoans(again.data.loans); }
  };
  // take back or renew one of the member's books from the member card, without leaving the lend screen
  const loanStep = (issue: number, act: "return" | "renew") => start(async () => {
    if (!member) return;
    const f = new FormData(); f.set("issue", String(issue));
    const r = act === "return" ? await returnLoan(null, f) : await renewLoan(null, f);
    if (r?.error) setMsg({ tone: "bad", text: r.error });
    else if (r?.ok) { setMsg({ tone: "ok", text: r.ok }); setLog((l) => [r.ok!, ...l].slice(0, 20)); }
    await reload(member);
  });

  const openMember = (kind: string, id: number) => start(async () => {
    const r = await memberState(branch, kind, id);
    if (!r.ok) { setMsg({ tone: "bad", text: r.error }); return; }
    setMember(r.data.member); setMemberLoans(r.data.loans); setResults([]); setMsg(null);
    setTimeout(() => copyRef.current?.focus(), 0);
  });

  const onMemberEnter = (raw: string) => start(async () => {
    const code = raw.trim(); if (!code) return;
    setMsg(null);
    const r = await scanCode(branch, code);
    if (r.ok && r.data.kind === "member") { openMember(r.data.member_kind, Number(r.data.id)); if (memberRef.current) memberRef.current.value = ""; return; }
    const list = await findMembers(code);
    if (!list.length) setMsg({ tone: "bad", text: "No student or staff member matches." });
    else if (list.length === 1) { openMember(list[0].kind, list[0].id); if (memberRef.current) memberRef.current.value = ""; }
    else setResults(list);
  });

  const onCopyEnter = (raw: string) => start(async () => {
    const code = raw.trim(); if (!code) return;
    if (mode === "return") {
      const r = await returnByCode(code);
      if (!r.ok) setMsg({ tone: "bad", text: r.error });
      else {
        const t = `${r.data.title}: back from ${r.data.member}` + (r.data.fine > 0 ? ` (${r.data.days_late} days late, fine ₹${r.data.fine})` : "") + (r.data.hold_ready ? ". Keep it aside: a reservation is ready." : "");
        setMsg({ tone: r.data.fine > 0 || r.data.hold_ready ? "bad" : "ok", text: t }); setLog((l) => [t, ...l].slice(0, 20));
      }
    } else if (member) {
      const r = await issueBook(branch, member.kind, member.id, code, noteRef.current?.value ?? "");
      if (!r.ok) {
        // a member card scanned here means the next member is at the counter: switch to them
        const who = await scanCode(branch, code);
        if (who.ok && who.data?.kind === "member") { openMember(who.data.member_kind, Number(who.data.id)); if (copyRef.current) copyRef.current.value = ""; return; }
        setMsg({ tone: "bad", text: r.error });
      } else {
        const t = `${r.data.title}: lent to ${member.name}, due ${fmt(r.data.due_on)}`;
        setMsg({ tone: "ok", text: t }); setLog((l) => [t, ...l].slice(0, 20));
        if (noteRef.current) noteRef.current.value = "";
        await reload(member);
      }
    }
    if (copyRef.current) copyRef.current.value = "";
  });

  const onMemberKey = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") { e.preventDefault(); if (!pending) { typed.current = true; onMemberEnter(e.currentTarget.value); } } };
  const onCopyKey = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") { e.preventDefault(); if (!pending) { typed.current = true; onCopyEnter(e.currentTarget.value); } } };
  const camMember = (c: string) => { typed.current = false; onMemberEnter(c); };
  const camCopy = (c: string) => { typed.current = false; onCopyEnter(c); };

  if (!canAct) return <p className="text-[13.5px] text-cx-text-2">You can look at this branch, but only its staff lend and take back books.</p>;
  const tab = (m: "lend" | "return", label: string) => (
    <button type="button" onClick={() => { setMode(m); setMsg(null); setTimeout(() => (m === "lend" && !member ? memberRef : copyRef).current?.focus(), 0); }}
      aria-pressed={mode === m} className={`rounded-md border px-3 py-1.5 text-[13.5px] ${mode === m ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text"}`}>{label}</button>
  );

  return (
    <div className="space-y-4">
      <div className="flex gap-2">{tab("lend", "Lend")}{tab("return", "Take back")}</div>
      {mode === "lend" && (
        <div className="space-y-3">
          {!member ? (
            <div className="max-w-md">
              <label className={labelCls} htmlFor="member">Member: scan the ID card, or type a name or admission number and press Enter</label>
              <input id="member" ref={memberRef} autoFocus autoComplete="off" readOnly={pending} aria-busy={pending} onKeyDown={onMemberKey} className={inputCls} />
              <CameraScan onCode={camMember} label="Scan the card with the camera" barcodes className="mt-2" />
              {results.length > 0 && (
                <ul className="mt-2 divide-y divide-cx-line rounded-md border border-cx-line">
                  {results.map((m) => (
                    <li key={m.kind + m.id}><button type="button" onClick={() => openMember(m.kind, m.id)} className="w-full px-3 py-2 text-left text-[13.5px] hover:bg-cx-raised">
                      <span className="font-medium text-cx-text">{m.name}</span> <span className="text-cx-muted">{m.detail}</span></button></li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="rounded-md border border-cx-line bg-cx-raised p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[15px] font-semibold text-cx-text">{member.name}</p>
                  <p className="text-[13px] text-cx-muted">{member.detail} · {member.open} of {member.limit} books out · loan {member.loan_days} days</p>
                  {member.overdue > 0 && <p className="mt-1 text-[13px] text-cx-bad">{member.overdue} overdue: take {member.overdue === 1 ? "it" : "them"} back before lending more.</p>}
                  {member.fines_due > 0 && <p className="mt-1 text-[13px] text-cx-bad">Fine not paid: ₹{member.fines_due}</p>}
                  {member.ready_holds.length > 0 && <p className="mt-1 text-[13px] text-cx-text">Reservation ready here: {member.ready_holds.join(", ")}</p>}
                </div>
                <button type="button" className={btnGhost} onClick={() => { setMember(null); setMemberLoans([]); setMsg(null); setTimeout(() => memberRef.current?.focus(), 0); }}>Next member</button>
              </div>
              {memberLoans.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-[13px] text-cx-text-2">
                  {memberLoans.map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="min-w-0 flex-1">{l.title} <span className="text-cx-muted">· due {fmt(l.due_on)}{l.branch_id !== branch ? ` · ${l.branch}` : ""}</span></span>
                      <button type="button" disabled={pending} onClick={() => loanStep(l.id, "return")} className="text-cx-link hover:underline disabled:opacity-50">Take back</button>
                      {!(Number(l.days_late) > 0) && <button type="button" disabled={pending} onClick={() => loanStep(l.id, "renew")} className="text-cx-muted hover:underline disabled:opacity-50">Renew</button>}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <div><label className={labelCls} htmlFor="copy">Scan the copy (or type the accession number)</label>
                  <input id="copy" ref={copyRef} autoComplete="off" readOnly={pending} aria-busy={pending} onKeyDown={onCopyKey} className={inputCls} />
                  <CameraScan onCode={camCopy} label="Camera" barcodes className="mt-1.5" /></div>
                <div><label className={labelCls} htmlFor="note">Note (optional)</label><input id="note" ref={noteRef} maxLength={300} className={inputCls} /></div>
                <div className="flex items-end"><button type="button" disabled={pending} className={btnPrimary} onClick={() => onCopyEnter(copyRef.current?.value ?? "")}>Lend</button></div>
              </div>
            </div>
          )}
        </div>
      )}
      {mode === "return" && (
        <div className="max-w-md">
          <label className={labelCls} htmlFor="ret">Scan the copy coming back</label>
          <input id="ret" ref={copyRef} autoFocus autoComplete="off" readOnly={pending} aria-busy={pending} onKeyDown={onCopyKey} className={inputCls} />
          <CameraScan onCode={camCopy} label="Scan with the camera" barcodes className="mt-2" />
          <p className="mt-1 text-[12.5px] text-cx-muted">Books without a barcode or tag are taken back from the member&apos;s loan under Loans and fines.</p>
        </div>
      )}
      {msg && <p role="status" className={`text-[14px] ${msg.tone === "bad" ? "text-cx-bad" : "text-cx-ok"}`}>{msg.text}</p>}
      {log.length > 0 && (
        <div><p className="mb-1 text-[12.5px] text-cx-muted">This session</p>
          <ul className="space-y-0.5 text-[13px] text-cx-text-2">{log.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
      )}
    </div>
  );
}
