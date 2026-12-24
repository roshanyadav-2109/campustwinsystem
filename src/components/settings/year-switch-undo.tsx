"use client";
import { useState } from "react";
import { Field, Input } from "@/components/ui/field";
import { PanelButton, useClosePanel } from "@/components/student/record-list";
import { Notice, useAct } from "@/components/student/records";
import { undoYearSwitch } from "@/app/dashboard/promotion/actions";
import { PanelForm, SettingRow, SettingRows } from "./kit";

// CampusTwin Support: undo today's "Start the new year" (0802). The database allows it only the same day, only for support.
export function YearSwitchUndo({ switchId, label }: { switchId: number; label: string }) {
  const act = useAct();
  return (
    <SettingRows label="The new year">
      <SettingRow label={label} help="Undoing puts the old year back. Only possible today."><PanelButton kind="danger" label="Undo the new year"><UndoForm switchId={switchId} act={act} /></PanelButton></SettingRow>
      <Notice said={act.said} onClose={act.hush} />
    </SettingRows>
  );
}
function UndoForm({ switchId, act }: { switchId: number; act: ReturnType<typeof useAct> }) {
  const close = useClosePanel();
  const [reason, setReason] = useState("");
  return (
    <PanelForm act={act} save="Undo the new year" working="Undoing" ready={reason.trim().length >= 5} onSave={() => act.run(() => undoYearSwitch({ switchId, reason }), close, "Undone. The old year is current again.")}>
      <Field label="Why it is undone" htmlFor="ys-why"><Input id="ys-why" required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </PanelForm>
  );
}
