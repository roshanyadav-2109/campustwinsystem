import { fmtDate } from "@/lib/format";
import { STAGE_NAME } from "@/lib/leads";
import { btnGhost, btnPrimary, Empty } from "@/components/ui";
import { StageChip } from "@/components/dash/marks";
import { Panel } from "@/components/panel";
import { PhoneGroup, PhoneRow, PhoneStrip } from "@/phone/list";
import { PhoneFrame } from "@/phone/public/frame";
import { AddStudent } from "@/app/partner/[code]/forms";
import { partnerSignOut } from "@/app/partner/[code]/actions";
import type { Me } from "@/app/partner/[code]/view";

const rs = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;

/** The partner portal on a phone. */
export function PhonePartner({ code, name, me }: { code: string; name: string; me: Me }) {
  return (
    <PhoneFrame name={name} title="Partner portal" signOut={<form action={partnerSignOut}><input type="hidden" name="code" value={code} /><button className={btnGhost}>Sign out</button></form>}>
      <PhoneStrip items={[{ label: "Students", value: me.students.length, colour: "#3b63ea", href: "#students" }, { label: "Admitted", value: me.students.filter((s) => s.stage === "admitted").length, colour: "#16a765", href: "#students" }, { label: "Earned (₹)", value: Number(me.earned), colour: "#6d3be8", href: "#students" }]} />
      <Panel button="Add a student" title="Add a student" className={`${btnPrimary} !h-11 w-full !text-[15px]`}><AddStudent code={code} programmes={me.programmes} /></Panel>
      <div id="students">
        {me.students.length ? (
          <PhoneGroup title="Your students" count={me.students.length}>
            {me.students.map((s) => <PhoneRow key={s.lead_no} name={s.name} small={<span>{s.programme ?? `Added ${fmtDate(s.added.slice(0, 10))}`}</span>} end={<><StageChip stage={s.stage}>{STAGE_NAME[s.stage] ?? s.stage}</StageChip>{s.commission != null && <span className="font-semibold tabular-nums text-[#0f7f50]">{rs(s.commission)}</span>}</>} />)}
          </PhoneGroup>
        ) : <Empty>No students yet.</Empty>}
      </div>
      <p className="text-center text-[13px] text-cx-muted">{me.commission_kind === "flat" ? rs(me.commission_value) : `${me.commission_value}% of the seat fee`} for each student {me.commission_on === "admitted" ? "admitted" : "who applies"}, paid by the institution</p>
    </PhoneFrame>
  );
}
