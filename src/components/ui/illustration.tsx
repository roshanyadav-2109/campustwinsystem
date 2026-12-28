"use client";
/* eslint-disable @next/next/no-img-element -- fixed-size static illustrations */
import { cn } from "@/lib/utils";

export type ArtName =
  | "all-done"
  | "attendance-not-marked"
  | "coming-soon"
  | "error"
  | "holiday"
  | "homework-not-checked"
  | "hostel-empty"
  | "library-empty"
  | "marks-being-checked"
  | "network-bad"
  | "no-access"
  | "no-bills"
  | "no-books-out"
  | "no-bus-assigned"
  | "no-bus"
  | "no-certificates"
  | "no-classes-today"
  | "no-events"
  | "no-exams"
  | "no-forms"
  | "no-health-visits"
  | "no-homework"
  | "no-marks"
  | "no-messages"
  | "no-notices"
  | "no-notifications"
  | "no-payments"
  | "no-report-card"
  | "no-requests"
  | "no-results"
  | "no-school-year"
  | "no-staff"
  | "no-students"
  | "no-tickets"
  | "no-timetable"
  | "no-tokens"
  | "nobody-absent"
  | "not-found"
  | "not-set-up"
  | "nothing-due"
  | "nothing-yet"
  | "pick-student"
  | "results-not-published"
  | "session-expired"
  | "transport";

const aliases = {
  "no-sections": "no-students",
  "marks-office-only": "no-access",
  "no-next-year": "no-school-year",
  "no-promotions": "no-students",
  "coming-soon-transport": "transport",
  // one picture for everything about the bus (the owner's own, 28 Dec 2026)
  "no-bus": "transport",
  "no-bus-assigned": "transport",
  "loading": "nothing-yet",
  "maintenance": "coming-soon",
  "saved": "all-done",
} as const satisfies Record<string, ArtName>;
export type IllustrationName = ArtName | keyof typeof aliases;

// a picture much wider than high: width over height. It takes more room across, or it would look tiny.
const WIDE: Partial<Record<IllustrationName, number>> = { transport: 1688 / 630 };

/** A picture as large as its place allows (owner, 27 Dec 2026: they looked too small). The files carry no empty margin; `size`
 *  is the height, and a wide picture may take one and a half times that across. */
export function Illustration({ name, size = 220, className }: { name: IllustrationName; size?: number; className?: string }) {
  const art = name in aliases ? aliases[name as keyof typeof aliases] : name;
  const wide = WIDE[art], w = Math.round(size * (wide ? 2.45 : 1.5)), h = wide ? Math.round(w / wide) : size;
  return (
    <img
      src={`/art/v2/${art}@1x.webp`}
      srcSet={`/art/v2/${art}@1x.webp 1x, /art/v2/${art}.webp 2x`}
      onError={({ currentTarget }) => {
        const fallback = "/art/v2/nothing-yet@1x.webp";
        if (currentTarget.getAttribute("src") === fallback && !currentTarget.hasAttribute("srcset")) return;
        currentTarget.removeAttribute("srcset");
        currentTarget.src = fallback;
      }}
      loading="lazy"
      width={w}
      height={h}
      alt=""
      aria-hidden
      draggable={false}
      decoding="async"
      className={cn("select-none", className)}
      style={wide ? { width: w, height: "auto", aspectRatio: wide } : { width: w, height: h, objectFit: "contain" }}
    />
  );
}

