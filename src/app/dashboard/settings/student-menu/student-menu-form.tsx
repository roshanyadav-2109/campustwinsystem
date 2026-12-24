"use client";
// The two pages a school may also show to its students. Ticks with Save: the Twin's demonstration works this form (#sm-leave, student-menu-save).
import { Checkbox } from "@/ui/kit";
import { Notice, useAct } from "@/components/student/records";
import { SaveBar, useDraft } from "@/components/settings/kit";
import { saveStudentMenu } from "./actions";

export function StudentMenuForm({ fees, leave, feesModule }: { fees: boolean; leave: boolean; feesModule: boolean }) {
  const act = useAct();
  const draft = useDraft({ fees, leave });
  const v = draft.value;
  return (
    <div className="lg:max-w-[620px]">
      <fieldset className="kc-sec rounded-[8px] bg-[#f4f4f4] px-5 py-3">
        <legend className="sr-only">Students also see</legend>
        <Checkbox id="sm-fees" className="flex w-full" label="Fees" help={feesModule ? "What is to be paid, and the receipts." : "Fees are not turned on for this school."} checked={v.fees} disabled={!feesModule} onChange={(e) => draft.set({ ...v, fees: e.target.checked })} />
        <Checkbox id="sm-leave" className="flex w-full" label="Leave" help="Students can ask for leave themselves." checked={v.leave} onChange={(e) => draft.set({ ...v, leave: e.target.checked })} />
      </fieldset>
      <p className="mt-4">Parents always see both.</p>
      <SaveBar changed={draft.changed} act={act} twin="student-menu-save" onUndo={draft.undo} onSave={() => act.run(() => saveStudentMenu(v.fees, v.leave), draft.keep, "Saved. Students see it on their next page.")} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}
