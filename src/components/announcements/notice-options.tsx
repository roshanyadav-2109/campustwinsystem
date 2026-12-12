"use client";
import type { NoticeChoices } from "@/lib/notice-types";
import { Input, Select, Textarea } from "@/components/ui/field";

// The sender's extras for a notice: a label, reactions, comments (off unless ticked) and an optional poll.
// "colleges": parents of colleges and universities take no part, so the hint says students only.
export function NoticeOptions({ value, onChange, colleges }: { value: NoticeChoices; onChange: (v: NoticeChoices) => void; colleges?: boolean }) {
  const set = (p: Partial<NoticeChoices>) => onChange({ ...value, ...p });
  const lines = value.options.split("\n").map((x) => x.trim()).filter(Boolean).length;
  return (
    <fieldset className="space-y-2 rounded-sm border border-hair px-2.5 py-2 text-[13px]">
      <legend className="px-1 text-[12px] font-semibold text-ink-900">Extras (optional)</legend>
      <label className="flex items-center gap-2">
        <span className="w-14 text-ink-700">Label</span>
        <Select className="h-8 flex-1 text-[13px]" aria-label="Label" value={value.label} onChange={(e) => set({ label: e.target.value as NoticeChoices["label"] })}>
          <option value="">None</option>
          <option value="urgent">Urgent (pinned on top)</option>
          <option value="important">Important</option>
        </Select>
      </label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={value.reactions} onChange={(e) => set({ reactions: e.target.checked })} /> Allow reactions (like, got it)</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={value.comments} onChange={(e) => set({ comments: e.target.checked })} /> Allow comments (you can hide them)</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={value.poll} onChange={(e) => set({ poll: e.target.checked })} /> Add a poll</label>
      {value.poll && (
        <div className="space-y-2 border-l-2 border-hair pl-3">
          <label className="block">
            <span className="text-ink-700">Choices, one per line (2 to 8) <span className="text-down">*</span></span>
            <Textarea rows={4} className="mt-1 text-[13px]" aria-label="Poll choices" value={value.options} onChange={(e) => set({ options: e.target.value })} placeholder={"Yes\nNo"} />
          </label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={value.multiple} onChange={(e) => set({ multiple: e.target.checked })} /> More than one answer allowed</label>
          <label className="flex items-center gap-2">
            <span className="text-ink-700">Results show</span>
            <Select className="h-8 text-[13px]" aria-label="When results show" value={value.results} onChange={(e) => set({ results: e.target.value as NoticeChoices["results"] })}>
              <option value="after_vote">After a person votes</option>
              <option value="after_close">After the poll closes</option>
            </Select>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-ink-700">Closes on</span>
            <Input type="date" className="h-8 w-40 text-[13px]" aria-label="Poll closes on" value={value.closesOn} onChange={(e) => set({ closesOn: e.target.value })} />
            <span className="text-[12px] text-ink-500">optional</span>
          </label>
          {lines > 0 && lines < 2 && <p className="text-[12px] text-down">Add at least 2 choices.</p>}
        </div>
      )}
      <p className="text-[12px] text-ink-500">{colleges ? "Students" : "Students and parents"} take part. You always see the poll counts and who has read the notice.</p>
    </fieldset>
  );
}
