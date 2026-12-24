"use client";
import { useI18n } from "@/i18n/provider";
import { fmtDate } from "@/i18n/format";
import type { AbsenceNotice } from "@/lib/data/absence";

// Staff: read-only list of section absences and their reasons.
export function AbsenceList({ notices }: { notices: AbsenceNotice[] }) {
  const { t, locale } = useI18n();
  if (!notices.length) return <p className="py-2 text-[14px] text-ink-900">{t("common.noData")}</p>;
  return (
    <ul className="space-y-2.5">
      {notices.map((n) => {
        const pending = n.status === "pending";
        return (
          <li key={n.id} className="rounded-md border border-hair bg-surface p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-ink-900">{n.studentName}</div>
                <div className="text-[12px] text-ink-900 tabular">{t("leave.absentOn", { date: fmtDate(locale, n.on_date) })}</div>
              </div>
              <span className={`shrink-0 text-[13px] ${pending ? "text-down" : "text-up"}`}>{pending ? t("leave.awaitingReason") : t("leave.explained")}</span>
            </div>
            {n.reason && <p className="mt-2 rounded-sm bg-surface px-2.5 py-1.5 text-[13px] text-ink-900">{n.reason}</p>}
          </li>
        );
      })}
    </ul>
  );
}
