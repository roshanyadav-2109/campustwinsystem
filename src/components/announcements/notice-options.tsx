"use client";
import type { NoticeChoices } from "@/lib/notice-types";
import { Fld, Input, Select, Textarea } from "@/ui/parts";
import { Checkbox, Choices } from "@/ui/kit";

// The sender's extras for a notice: a label, reactions, comments (off unless ticked) and an optional poll.
// "colleges": parents of colleges and universities take no part, so the hint says students only.
export function NoticeOptions({ value, onChange, colleges }: { value: NoticeChoices; onChange: (v: NoticeChoices) => void; colleges?: boolean }) {
  const set = (p: Partial<NoticeChoices>) => onChange({ ...value, ...p });
  const lines = value.options.split("\n").map((x) => x.trim()).filter(Boolean).length;
  const who = colleges ? "Students" : "Students and parents";
  return (
    <div className="space-y-5">
      <Fld label="Label" hint={value.label === "urgent" ? "Stays on top of the list" : undefined}><Choices label="Label" value={value.label} onChange={([label]) => set({ label: (label ?? "") as NoticeChoices["label"] })} options={[{ value: "", label: "None" }, { value: "important", label: "Important" }, { value: "urgent", label: "Urgent" }]} /></Fld>
      <div className="space-y-3">
        <Checkbox label={`${who} can react`} help="Like, or got it" checked={value.reactions} onChange={(e) => set({ reactions: e.target.checked })} />
        <Checkbox label={`${who} can comment`} help="You can hide a comment" checked={value.comments} onChange={(e) => set({ comments: e.target.checked })} />
        <Checkbox label="Add a poll" help="People pick from your choices" checked={value.poll} onChange={(e) => set({ poll: e.target.checked })} />
      </div>
      {value.poll && (
        <div className="space-y-4 rounded-[8px] bg-panel p-4">
          <Fld label="Poll choices" hint="One on each line, 2 to 8" htmlFor="no-o" error={lines > 0 && lines < 2 ? "Add at least 2 choices." : undefined}><Textarea required id="no-o" rows={4} value={value.options} onChange={(e) => set({ options: e.target.value })} placeholder={"Yes\nNo"} /></Fld>
          <Checkbox label="More than one answer allowed" checked={value.multiple} onChange={(e) => set({ multiple: e.target.checked })} />
          <Fld label="Results show" htmlFor="no-r"><Select id="no-r" value={value.results} onChange={(e) => set({ results: e.target.value as NoticeChoices["results"] })}><option value="after_vote">After a person votes</option><option value="after_close">After the poll closes</option></Select></Fld>
          <Fld label="Closes on" htmlFor="no-c"><Input type="date" id="no-c" value={value.closesOn} onChange={(e) => set({ closesOn: e.target.value })} /></Fld>
        </div>
      )}
    </div>
  );
}
