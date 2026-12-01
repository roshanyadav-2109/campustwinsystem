"use client";
import { useState, useTransition } from "react";
import { Input } from "@/components/ui/field";
import { RatingForm } from "@/components/accreditation/rating-form";
import { submitPublicSurvey } from "@/app/survey/[token]/actions";

export function PublicSurveyForm({ token, kind, items, scaleMax }: { token: string; kind: "alumni" | "employer"; items: { id: number; prompt: string }[]; scaleMax: number }) {
  const [name, setName] = useState(""); const [org, setOrg] = useState(""); const [website, setWebsite] = useState("");
  const [done, setDone] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (done) return <p role="status" className="text-[15px] font-medium text-ink-900">Thank you. Your answers are in.</p>;
  return (
    <>
      {err && <p role="alert" className="mb-3 font-medium text-down">{err}</p>}
      <RatingForm items={items} scaleMax={scaleMax} pending={pending}
        intro={kind === "employer"
          ? `For each outcome: how well do our graduates you employ show it? 1 is not at all, ${scaleMax} is fully. Skip any you can't judge.`
          : `For each outcome: how well did the programme prepare you for it? 1 is not at all, ${scaleMax} is fully. Skip any you can't judge.`}
        extra={<div className="grid gap-2 sm:grid-cols-2">
          <label>Your name (optional)<Input className="mt-1" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
          <label>{kind === "employer" ? "Company (optional)" : "Where you work or study (optional)"}<Input className="mt-1" value={org} maxLength={160} onChange={(e) => setOrg(e.target.value)} /></label>
          <label className="hidden" aria-hidden>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
        </div>}
        onSubmit={(ratings) => start(async () => { setErr(null); const r = await submitPublicSurvey(token, ratings, name, org, website); if (r.ok) setDone(true); else setErr(r.error); })} />
    </>
  );
}
