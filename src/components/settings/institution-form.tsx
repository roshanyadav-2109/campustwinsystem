"use client";
// The institution's own details, printed on certificates and receipts. Three groups; Save stands at the foot while something is changed.
import { useId } from "react";
import { PhoneInput } from "@/ui/phone-input";
import { Field, Input, Select } from "@/components/ui/field";
import { FactsRow } from "@/ui/kit";
import { Notice, useAct } from "@/components/student/records";
import { saveInstitutionDetails, type InstitutionDetails } from "@/app/dashboard/settings/institution/actions";
import { FormGroup, SaveBar, useDraft, Whole } from "./kit";

const BOARDS = ["CBSE", "CISCE (ICSE / ISC)", "State board", "IB", "Cambridge (CAIE)", "NIOS", "University", "Other"];

export function InstitutionForm({ initial, name, higherEd }: { initial: InstitutionDetails; name: string; higherEd: boolean }) {
  const uid = useId();
  const act = useAct();
  const draft = useDraft(initial);
  const f = draft.value;
  const field = (k: keyof InstitutionDetails, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <Field label={label} htmlFor={`${uid}-${k}`} hint={hint}><Input id={`${uid}-${k}`} value={f[k]} onChange={(e) => draft.set({ ...f, [k]: e.target.value })} {...props} /></Field>
  );
  return (
    <div>
      <FactsRow facts={[["Name", name], ["To change the name, logo or colours", "Ask CampusTwin support"]]} className="lg:max-w-[760px]" />
      <FormGroup title="Contact">
        <Whole>{field("address", "Full address", { maxLength: 300 })}</Whole>
        <Field label="Phone" htmlFor={`${uid}-phone`}><PhoneInput id={`${uid}-phone`} value={f.phone} onChange={(phone) => draft.set({ ...f, phone })} /></Field>
        {field("email", "Email", { type: "email", maxLength: 120 })}
        {field("website", "Website", { maxLength: 120, placeholder: "www.example.edu.in" })}
      </FormGroup>
      <FormGroup title={higherEd ? "Affiliation" : "Board"}>
        <Field label={higherEd ? "Affiliated to" : "Board"} htmlFor={`${uid}-board`}>
          <Select id={`${uid}-board`} value={BOARDS.includes(f.affiliation_board) || !f.affiliation_board ? f.affiliation_board : "Other"} onChange={(e) => draft.set({ ...f, affiliation_board: e.target.value })}>
            <option value="">Not set</option>{BOARDS.map((b) => <option key={b}>{b}</option>)}
          </Select>
        </Field>
        {field("affiliation_no", "Affiliation number", { maxLength: 40 })}
        {field("board_school_code", higherEd ? "College code" : "School code from the board", { maxLength: 20 })}
        {!higherEd && field("udise_code", "UDISE+ code", { inputMode: "numeric", maxLength: 13 }, "11 digits")}
      </FormGroup>
      <FormGroup title="Who signs certificates">
        {field("signatory_name", "Name", { maxLength: 80 })}
        {field("signatory_title", "Post", { maxLength: 60, placeholder: "Principal" })}
      </FormGroup>
      <SaveBar changed={draft.changed} act={act} onUndo={draft.undo} onSave={() => act.run(() => saveInstitutionDetails(f), draft.keep, "Saved")} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}
