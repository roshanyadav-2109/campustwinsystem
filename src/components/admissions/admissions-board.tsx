"use client";
// Admissions desk (desktop). Visual language: docs/design/campustwin/visual-language.md
// First visit, no training: "New enquiry" is the one primary button, calls due today come first,
// and the stages read left to right as a pipeline that also filters the register.
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import Link from "@/components/ui/hover-link";
import { Icon } from "@/components/console/icons";
import { downloadXlsx } from "@/lib/xlsx";
import { useNavigate } from "@/components/nav-progress";
import { EnquiryForm } from "@/components/admissions/enquiry-form";
import { EnquiryDetail } from "@/components/admissions/enquiry-detail";
import { AdmCard, AdmHead, SaveLine, ChannelMark, Gauge } from "@/components/admissions/ct-parts";
import {
  CLOSED_STATUSES, SOURCES, SOURCE_LABEL, STATUS_LABEL, fmtDate, todayIso,
  type ClassRef, type Enquiry, type EnquiryStatus, type Followup, type SourceReportRow, type StaffRef,
} from "@/components/admissions/shared";

// The pipeline, left to right, and the ways an enquiry can end without a seat.
const FLOW: { s: EnquiryStatus; label: string }[] = [
  { s: "new", label: "New" }, { s: "contacted", label: "Contacted" }, { s: "visit_scheduled", label: "Visit" },
  { s: "applied", label: "Applied" }, { s: "offered", label: "Offered" }, { s: "accepted", label: "Accepted" },
  { s: "admitted", label: "Admitted" },
];
const SIDE: { s: EnquiryStatus; label: string }[] = [
  { s: "waitlisted", label: "Waiting list" }, { s: "declined", label: "Offer closed" }, { s: "not_interested", label: "Not interested" },
];

// Status as a word with a dot: green when it is done, faint when it has ended, ink otherwise.
export function StatusWord({ s }: { s: EnquiryStatus }) {
  const tone = s === "admitted" || s === "accepted" ? "ct-ok" : CLOSED_STATUSES.includes(s) ? "text-[var(--ct-faint)]" : "text-[var(--ct-text-2)]";
  return <span className={`ct-status ${tone}`}>{STATUS_LABEL[s]}</span>;
}

const num = (n: number) => n.toLocaleString("en-IN");
const shortDay = (iso: string) => fmtDate(iso).replace(/ \d{4}$/, "");

export function AdmissionsBoard({
  rows, total, counts, due, report, classes, staff, yearName, canEdit, detail,
}: {
  rows: Enquiry[];
  total: number;
  counts: Record<EnquiryStatus, number>;
  due: Enquiry[];
  report: SourceReportRow[];
  classes: ClassRef[];
  staff: StaffRef[];
  yearName: string;
  canEdit: boolean;
  detail: { enquiry: Enquiry; followups: Followup[] } | null;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // The drawer keeps showing the last enquiry while it slides out.
  const [shown, setShown] = useState(detail);
  if (detail && detail !== shown) setShown(detail);

  const status = params.get("status") ?? "";
  const classId = params.get("class") ?? "";
  const source = params.get("source") ?? "";
  const filtered = Boolean(status || classId || source || params.get("q"));

  function push(patch: Record<string, string>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, val] of Object.entries(patch)) { if (val) next.set(k, val); else next.delete(k); }
    const qs = next.toString();
    navigate(qs ? `${pathname}?${qs}` : pathname);
  }
  const open = (id: number) => push({ id: String(id) });
  const startAdding = () => { setNote(null); setAdding(true); };

  function exportExcel() {
    downloadXlsx(
      `Admission enquiries ${yearName}`,
      ["Child", "Date of birth", "Class sought", "Parent or guardian", "Phone", "Email", "Address", "Previous school", "Source", "Status", "Assigned to", "Next follow-up", "Received on"],
      rows.map((r) => [
        r.childName, r.dateOfBirth ? fmtDate(r.dateOfBirth) : "", r.className, r.guardianName, r.phone, r.email ?? "", r.address ?? "",
        r.previousSchool ?? "", SOURCE_LABEL[r.source], STATUS_LABEL[r.status], r.assignedName ?? "",
        r.nextFollowUp ? fmtDate(r.nextFollowUp) : "", fmtDate(r.createdAt),
      ]),
      "Enquiries",
    );
  }

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <AdmHead
        title="Admissions"
        sub={`Enquiries · ${yearName}`}
        actions={<>
          <Link href="/dashboard/admissions/selection" className="ct-btn">Seats and merit list</Link>
          <Link href="/dashboard/admissions/meritto" className="ct-btn">From Meritto</Link>
          {canEdit && <button type="button" onClick={startAdding} className="ct-btn ct-btn-primary"><Icon name="new" size={16} />New enquiry</button>}
        </>}
      />
      {note && <SaveLine m={{ ok: true, text: note }} />}

      <div className="grid gap-4 lg:grid-cols-12">
        <FollowUpsCard due={due} onOpen={open} className="lg:col-span-8" />
        <SourcesCard report={report} className="lg:col-span-4" />
      </div>

      {/* The register: stages as tabs (the pipeline), one row of filters, the list, then count and export. */}
      <section className="ct-card px-5 pb-3 pt-4">
        <div className="ct-card-head">
          <Icon name="enquiry" size={16} className="ct-ico" />
          <h2>Enquiries</h2>
        </div>
        <Pipeline total={total} counts={counts} status={status} onPick={(s) => push({ status: s })} />

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <form className="relative min-w-[240px] flex-1 sm:max-w-[340px]" role="search"
            onSubmit={(e) => { e.preventDefault(); push({ q: q.trim() }); }}>
            <Icon name="search" size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ct-muted)]" />
            <input className="ct-input w-full !pl-8" value={q} maxLength={80} placeholder="Child, parent or phone"
              aria-label="Search enquiries" onChange={(e) => setQ(e.target.value)} />
          </form>
          <select className="ct-select" aria-label="Class" value={classId} onChange={(e) => push({ class: e.target.value, q: q.trim() })}>
            <option value="">All classes</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="ct-select" aria-label="Source" value={source} onChange={(e) => push({ source: e.target.value, q: q.trim() })}>
            <option value="">All sources</option>
            {SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
          </select>
          {filtered && (
            <button type="button" className="ct-btn ct-btn-quiet" onClick={() => { setQ(""); push({ status: "", class: "", source: "", q: "" }); }}>
              Clear
            </button>
          )}
        </div>

        {rows.length === 0 ? (
          <div className="py-12 text-center">
            <div className="text-[15px] font-semibold">{filtered ? "No enquiries match" : "No enquiries yet"}</div>
            {filtered ? (
              <button type="button" className="ct-meta ct-link mt-1" onClick={() => { setQ(""); push({ status: "", class: "", source: "", q: "" }); }}>Clear the filters</button>
            ) : canEdit ? (
              <button type="button" className="ct-meta ct-link mt-1" onClick={startAdding}>Add the first enquiry</button>
            ) : (
              <div className="ct-meta mt-1">The office&apos;s enquiries show here.</div>
            )}
          </div>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="ct-table min-w-[980px]">
              <thead>
                <tr>
                  <th>Child</th>
                  <th>Parent</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th>Next call</th>
                  <th>With</th>
                  <th>Source</th>
                  <th>Received</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button type="button" onClick={() => open(r.id)} className="text-left font-medium hover:underline">{r.childName}</button>
                      <span className="ct-meta block">{r.className}</span>
                    </td>
                    <td className="text-[var(--ct-text-2)]">{r.guardianName}</td>
                    <td className="tabular-nums text-[var(--ct-text-2)]">{r.phone}</td>
                    <td><StatusWord s={r.status} /></td>
                    <td><NextCall r={r} /></td>
                    <td className="text-[var(--ct-text-2)]">{r.assignedName ?? <span className="text-[var(--ct-faint)]">—</span>}</td>
                    <td className="text-[var(--ct-text-2)]"><span className="inline-flex items-center gap-2"><ChannelMark channel={r.source} size={20} />{SOURCE_LABEL[r.source]}</span></td>
                    <td className="tabular-nums text-[var(--ct-text-2)]">{shortDay(r.createdAt)}</td>
                    <td className="whitespace-nowrap text-right">
                      <span className="ct-row-actions inline-flex">
                        <button type="button" onClick={() => open(r.id)} className="ct-btn ct-btn-quiet h-7 px-2.5" aria-label={`Open ${r.childName}`}>Open</button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-2 flex items-center justify-between gap-3 pt-1">
          <span className="ct-meta">{filtered ? `${num(rows.length)} of ${num(total)}` : `${num(total)} ${total === 1 ? "enquiry" : "enquiries"}`}</span>
          <button type="button" className="ct-btn ct-btn-quiet" onClick={exportExcel} disabled={rows.length === 0}>
            Excel
          </button>
        </div>
      </section>

      {canEdit && (
        <Dialog isOpen={adding} onOpenChange={(o) => { if (!o) setAdding(false); }} width={640} purpose="form">
          <Layout
            header={<DialogHeader title="New enquiry" subtitle="A walk-in, a call or a referral" onOpenChange={(o) => { if (!o) setAdding(false); }} />}
            content={
              <LayoutContent>
                {adding && (
                  <EnquiryForm
                    classes={classes}
                    staff={staff}
                    onCancel={() => setAdding(false)}
                    onDone={() => { setAdding(false); setNote("Enquiry added."); router.refresh(); }}
                  />
                )}
              </LayoutContent>
            }
          />
        </Dialog>
      )}

      {shown && (
        <Drawer isOpen={!!detail && !adding} onOpenChange={(o) => { if (!o) push({ id: "" }); }} width={600} label={`Enquiry: ${shown.enquiry.childName}`}>
          <Layout
            header={
              <DrawerHeader
                title={shown.enquiry.childName}
                subtitle={`${shown.enquiry.className} · ${STATUS_LABEL[shown.enquiry.status]}`}
                onOpenChange={(o) => { if (!o) push({ id: "" }); }}
              />
            }
            content={
              <LayoutContent>
                <EnquiryDetail
                  key={shown.enquiry.id}
                  enquiry={shown.enquiry}
                  followups={shown.followups}
                  staff={staff}
                  canEdit={canEdit}
                  onSaved={() => router.refresh()}
                />
              </LayoutContent>
            }
          />
        </Drawer>
      )}
    </div>
  );
}

// "Today" or "Since 2 Dec" with an amber dot when a call is due; the date otherwise; faint dash when none.
function NextCall({ r }: { r: Enquiry }) {
  if (!r.nextFollowUp) return <span className="text-[var(--ct-faint)]">—</span>;
  const today = todayIso();
  if (!CLOSED_STATUSES.includes(r.status) && r.nextFollowUp <= today) {
    return <span className="ct-needs !text-[13px]">{r.nextFollowUp === today ? "Today" : `Since ${shortDay(r.nextFollowUp)}`}</span>;
  }
  return <span className="tabular-nums text-[var(--ct-text-2)]">{shortDay(r.nextFollowUp)}</span>;
}

// ---------------------------------------------------------------- pipeline
function Pipeline({ total, counts, status, onPick }: {
  total: number; counts: Record<EnquiryStatus, number>; status: string; onPick: (s: string) => void;
}) {
  const Step = ({ s, label, n }: { s: string; label: string; n: number }) => (
    <button type="button" role="tab" aria-selected={status === s} onClick={() => onPick(status === s && s ? "" : s)}
      className="ct-tab flex shrink-0 items-baseline gap-1.5 !pb-2.5">
      <span>{label}</span>
      <span className={`tabular-nums text-[13px] ${n ? "font-semibold text-[var(--ct-text)]" : "font-normal text-[var(--ct-faint)]"}`}>{num(n)}</span>
    </button>
  );
  return (
    <div className="ct-tabs mt-3 items-center !gap-0 overflow-x-auto" role="tablist" aria-label="Enquiries by stage">
      <Step s="" label="All" n={total} />
      <span className="mx-3 h-4 w-px shrink-0 bg-[var(--ct-line-strong)]" aria-hidden />
      {FLOW.map((f, i) => (
        <span key={f.s} className="flex shrink-0 items-center">
          {i > 0 && <Icon name="chevron-right" size={14} className="mx-1.5 text-[var(--ct-faint)]" />}
          <Step s={f.s} label={f.label} n={counts[f.s]} />
        </span>
      ))}
      <span className="mx-3 h-4 w-px shrink-0 bg-[var(--ct-line-strong)]" aria-hidden />
      {SIDE.map((f, i) => (
        <span key={f.s} className={`flex shrink-0 items-center ${i ? "ml-5" : ""}`}><Step s={f.s} label={f.label} n={counts[f.s]} /></span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- calls due
// Due today first, then the ones that slipped (oldest first). Each row: who, the number to call, and Open.
function FollowUpsCard({ due, onOpen, className }: { due: Enquiry[]; onOpen: (id: number) => void; className: string }) {
  const [all, setAll] = useState(false);
  const today = todayIso();
  const list = [...due.filter((r) => r.nextFollowUp === today), ...due.filter((r) => r.nextFollowUp !== today)];
  const todayCount = list.filter((r) => r.nextFollowUp === today).length;
  const late = list.length - todayCount;
  const shown = all ? list : list.slice(0, 6);
  return (
    <AdmCard icon="pulse" title="Calls due" className={`flex flex-col ${className}`}
      right={list.length > 0 && <span className="ct-meta">{num(todayCount)} today{late ? ` · ${num(late)} from earlier` : ""}</span>}>
      {list.length === 0 ? (
        <div className="flex flex-1 items-center gap-3 pt-4">
          <span className="ct-clear is-check"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" aria-hidden><path d="M4.5 10.5L8.25 14.25L15.5 6.5" /></svg></span>
          <div>
            <div className="text-[15px] font-semibold">No calls due</div>
            <div className="ct-meta mt-0.5">Nothing to call back today.</div>
          </div>
        </div>
      ) : (
        <>
          <ul className="mt-3">
            {shown.map((r) => (
              <li key={r.id} className="flex items-center gap-3 border-b border-[var(--ct-line)] py-2 last:border-0">
                <button type="button" onClick={() => onOpen(r.id)} className="ct-row-link -mx-2 flex min-w-0 flex-1 items-center gap-3 px-2 py-1 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium">{r.childName}</span>
                    <span className="ct-meta block truncate">{r.className} · {r.guardianName}{r.assignedName ? ` · with ${r.assignedName}` : ""}</span>
                  </span>
                  <span className="ct-needs shrink-0">{r.nextFollowUp === today ? "Today" : `Since ${shortDay(r.nextFollowUp!)}`}</span>
                </button>
                <a href={`tel:${r.phone}`} className="ct-btn ct-btn-quiet h-8 shrink-0 px-2.5 tabular-nums" aria-label={`Call ${r.guardianName}, ${r.phone}`}>
                  {r.phone}
                </a>
                <button type="button" onClick={() => onOpen(r.id)} className="ct-btn h-8 shrink-0 px-3">Open</button>
              </li>
            ))}
          </ul>
          {list.length > 6 && (
            <button type="button" onClick={() => setAll(!all)} className="ct-meta ct-link mt-2 self-start">
              {all ? "Show fewer" : `Show all ${num(list.length)}`}
            </button>
          )}
        </>
      )}
    </AdmCard>
  );
}

// ---------------------------------------------------------------- where enquiries come from
// One figure (share admitted) and, per source, a track of admitted out of its enquiries.
function SourcesCard({ report, className }: { report: SourceReportRow[]; className: string }) {
  const used = report.filter((r) => r.total > 0);
  const total = report.reduce((n, r) => n + r.total, 0);
  const admitted = report.reduce((n, r) => n + r.admitted, 0);
  const pct = total ? Math.round((admitted / total) * 100) : 0;
  return (
    <AdmCard icon="admissions" title="Admitted by source" className={`flex flex-col ${className}`}>
      <div className="mt-4 flex items-end gap-3">
        <Gauge pct={pct} size={64} good={101} low={0} label={`${pct}% admitted`} />
        <span className={`ct-fig text-[28px]${pct ? " v-in" : " is-zero"}`}>{pct}%</span>
        <span className="ct-meta pb-0.5">{num(admitted)} of {num(total)} admitted</span>
      </div>
      {used.length === 0 ? (
        <div className="ct-meta mt-auto pt-4">Shows once enquiries come in.</div>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {used.map((r) => (
            <li key={r.source}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-[14px]"><ChannelMark channel={r.source} size={20} />{SOURCE_LABEL[r.source]}</span>
                <span className="text-[13px]"><span className="font-semibold text-[var(--ct-link)] tabular-nums">{num(r.admitted)}</span> <span className="ct-meta">of {num(r.total)}</span></span>
              </div>
              <div className={`ct-track mt-1.5${r.admitted === r.total ? " is-done" : ""}`}><i style={{ width: `${(r.admitted / r.total) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </AdmCard>
  );
}
