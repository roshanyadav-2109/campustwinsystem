"use client";
import { useEffect, useRef, useState } from "react";
import { ActionForm, Submit } from "@/components/action-form";
import { btnQuiet } from "@/components/ui";
import { sendFeedback } from "@/app/help/[code]/kb/actions";

// Suggested answers while someone types on the request form. Drop it next to the form:
//   <ArticleSuggest code={code} watch="subject" />
// "watch" is the id of the field to listen to (the subject or the details box). Articles open in a new tab so the form keeps
// what was typed; "This answered my question" counts a deflection (the person may still send the request).
export function ArticleSuggest({ code, watch }: { code: string; watch: string }) {
  const [items, setItems] = useState<{ slug: string; title: string }[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef("");
  useEffect(() => {
    const el = document.getElementById(watch) as HTMLInputElement | HTMLTextAreaElement | null;
    if (!el) return;
    const run = () => {
      const text = el.value.trim();
      if (text.length < 4 || text === last.current) return;
      last.current = text;
      fetch(`/help/${code}/kb/suggest?text=${encodeURIComponent(text.slice(0, 200))}`)
        .then((r) => (r.ok ? r.json() : []))
        .then((j) => setItems(Array.isArray(j) ? j : []))
        .catch(() => setItems([]));
    };
    const on = () => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(run, 600); };
    el.addEventListener("input", on);
    return () => { el.removeEventListener("input", on); if (timer.current) clearTimeout(timer.current); };
  }, [code, watch]);
  if (!items.length) return null;
  return (
    <div className="rounded-md border border-cx-line bg-cx-raised p-3" aria-live="polite">
      <p className="text-[12.5px] font-medium text-cx-text">These answers may help</p>
      <ul className="mt-1.5 space-y-1.5">
        {items.map((a) => (
          <li key={a.slug} className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
            <a href={`/help/${code}/kb/${a.slug}`} target="_blank" rel="noopener noreferrer" className="font-medium text-cx-link hover:underline">{a.title}</a>
            <ActionForm action={sendFeedback}>
              <input type="hidden" name="code" value={code} /><input type="hidden" name="slug" value={a.slug} /><input type="hidden" name="kind" value="deflected" />
              <Submit className={btnQuiet} pending="Sending">This answered my question</Submit>
            </ActionForm>
          </li>
        ))}
      </ul>
    </div>
  );
}
