"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { closeMine, restoreMine, type ClosureMine, type ExportTable } from "./actions";

const AREA: Record<string, string> = {
  students: "Students", staff: "Staff", fees: "Fees and receipts", results: "Results", attendance: "Attendance",
  finance: "Finance books", hr: "HR and payroll", other: "Everything else",
};
const ORDER = ["students", "staff", "fees", "results", "attendance", "finance", "hr", "other"];
const day = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

// For the account's main admin (0930): what is closed (restore, export) and closing a campus or the whole account.
export function ClosePanel({ mine, exports }: { mine: ClosureMine[]; exports: Record<number, ExportTable[]> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [target, setTarget] = useState<string>("");
  const [reason, setReason] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const run = (fn: () => Promise<{ ok: true; text: string } | { ok: false; error: string }>) => {
    setMsg(null);
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: r.text } : { ok: false, text: r.error });
      if (r.ok) { setReason(""); setConfirmText(""); router.refresh(); }
    });
  };

  return (
    <div className="space-y-5">
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[14px] ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
      {mine.map((a) => {
        const open = a.campuses.filter((c) => c.status === "active" || c.status === "suspended");
        // the choice: one campus, or the whole account (named after the account)
        const choice = target.startsWith(`${a.account_id}:`) ? target.slice(a.account_id.length + 1) : "";
        const kind: "campus" | "account" = choice === "account" ? "account" : "campus";
        const campus = a.campuses.find((c) => String(c.id) === choice);
        const name = kind === "account" ? a.account : campus?.name ?? "";
        const anySchool = a.campuses[0]?.id ?? 0;
        return (
          <div key={a.account_id} className="space-y-5">
            {a.closures.map((c) => (
              <Card key={c.id}>
                <CardHeader title={c.label} action={<span className="text-[14px] text-ink-700">{c.status_text}</span>} />
                <CardBody className="space-y-3 pt-2 text-[14px]">
                  <p className="text-ink-700">{c.kind === "account" ? "The whole account" : "One campus"} was closed on {day(c.closed_at)}. Reason: {c.reason}</p>
                  {c.status === "closed" && (
                    <>
                      <p className="text-ink-700">It can be restored until {day(c.archive_after)}. After that its records move to our archive; ask us if you need them back.</p>
                      <Button disabled={pending} onClick={() => { if (confirm(`Restore ${c.label}? Everyone can sign in again.`)) run(() => restoreMine(c.id)); }}>
                        {pending ? "Working" : "Restore"}
                      </Button>
                      <div>
                        <p className="font-medium text-ink-900">Download everything</p>
                        <ul className="mt-1 space-y-2">
                          {ORDER.filter((ar) => (exports[c.id] ?? []).some((t) => t.area === ar)).map((ar) => (
                            <li key={ar}>
                              <span className="text-ink-900">{AREA[ar]}</span>
                              <ul className="mt-0.5 space-y-0.5">
                                {(exports[c.id] ?? []).filter((t) => t.area === ar).map((t) => (
                                  <li key={t.tbl} className="flex flex-wrap gap-x-3 text-[13px] text-ink-700">
                                    <span className="min-w-[200px]">{t.tbl}</span>
                                    <span>{Number(t.rows).toLocaleString("en-IN")} rows</span>
                                    <a className="text-[#0b57d0] hover:underline" href={`/dashboard/settings/close-institution/export?closure=${c.id}&tbl=${encodeURIComponent(t.tbl)}&format=csv`}>CSV</a>
                                    <a className="text-[#0b57d0] hover:underline" href={`/dashboard/settings/close-institution/export?closure=${c.id}&tbl=${encodeURIComponent(t.tbl)}&format=json`}>JSON</a>
                                  </li>
                                ))}
                              </ul>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </>
                  )}
                </CardBody>
              </Card>
            ))}

            {a.account_status === "active" && (
              <Card>
                <CardHeader title={`Close ${a.account}`} />
                <CardBody className="space-y-4 pt-2">
                  <p className="text-[14px] text-ink-700">
                    For an institution that is leaving CampusTwin. Nobody can sign in to it any more and its records become read-only straight
                    away; you can still restore it and download everything for the grace period. Nothing is deleted.
                  </p>
                  <form className="max-w-md space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => closeMine(kind, kind === "campus" ? campus?.id ?? 0 : anySchool, reason, confirmText)); }}>
                    <Field label={<>What to close <span className="text-cx-bad">*</span></>} htmlFor={`cl-what-${a.account_id}`}>
                      <Select id={`cl-what-${a.account_id}`} required value={choice} onChange={(e) => { setTarget(`${a.account_id}:${e.target.value}`); setConfirmText(""); }}>
                        <option value="">Choose</option>
                        {open.map((c) => <option key={c.id} value={String(c.id)}>{c.name} (this campus only)</option>)}
                        <option value="account">The whole account: every campus and product</option>
                      </Select>
                    </Field>
                    <Field label={<>Reason <span className="text-cx-bad">*</span></>} htmlFor={`cl-why-${a.account_id}`}>
                      <Input id={`cl-why-${a.account_id}`} required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} />
                    </Field>
                    {name && (
                      <Field label={<>Type <b>{name}</b> to confirm <span className="text-cx-bad">*</span></>} htmlFor={`cl-ok-${a.account_id}`}>
                        <Input id={`cl-ok-${a.account_id}`} required autoComplete="off" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
                      </Field>
                    )}
                    <Button type="submit" variant="danger" disabled={pending || !name || confirmText.trim().toLowerCase() !== name.toLowerCase() || reason.trim().length < 3}>
                      {pending ? "Closing" : "Close"}
                    </Button>
                  </form>
                </CardBody>
              </Card>
            )}
          </div>
        );
      })}
    </div>
  );
}
