"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { setClassProgramme } from "@/app/dashboard/settings/programmes/actions";

export type ClassYearRow = { id: number; name: string; programme_id: number | null; year_no: number | null };
export type ProgrammeOpt = { id: number; code: string; name: string; years: number };

function Row({ c, programmes, canEdit }: { c: ClassYearRow; programmes: ProgrammeOpt[]; canEdit: boolean }) {
  const [prog, setProg] = useState(c.programme_id ?? 0);
  const [year, setYear] = useState(c.year_no ?? 0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const years = programmes.find((p) => p.id === prog)?.years ?? 0;
  return (
    <tr className="border-t border-hair first:border-t-0">
      <td className="py-1.5 pr-3 font-medium">{c.name}</td>
      <td className="py-1.5 pr-3">
        <Select className="h-8 text-[13px]" aria-label={`Programme of ${c.name}`} disabled={!canEdit || pending} value={prog} onChange={(e) => { setProg(Number(e.target.value)); setYear(0); }}>
          <option value={0}>No programme</option>
          {programmes.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
        </Select>
      </td>
      <td className="py-1.5 pr-3">
        <Select className="h-8 text-[13px]" aria-label={`Year of ${c.name}`} disabled={!canEdit || pending || !prog} value={year} onChange={(e) => setYear(Number(e.target.value))}>
          <option value={0}>Year</option>
          {Array.from({ length: years }, (_, i) => i + 1).map((y) => <option key={y} value={y}>Year {y}</option>)}
        </Select>
      </td>
      <td className="py-1.5 text-right">
        {canEdit && <Button size="sm" disabled={pending || (prog === (c.programme_id ?? 0) && year === (c.year_no ?? 0))}
          onClick={() => start(async () => {
            const r = await setClassProgramme(c.id, prog || null, year || null);
            setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
            if (r.ok) router.refresh();
          })}>Save</Button>}
        {msg && <span role={msg.ok ? "status" : "alert"} className={`ml-2 text-[12px] font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</span>}
      </td>
    </tr>
  );
}

export function ClassYears({ classes, programmes, canEdit }: { classes: ClassYearRow[]; programmes: ProgrammeOpt[]; canEdit: boolean }) {
  return (
    <Card>
      <CardHeader title="Classes and programme years" />
      <CardBody>
        <p className="mb-2 text-[12px] text-ink-500">Say which programme and year each class stands for. Fees, results and graduation use this.</p>
        {classes.length === 0 ? <p className="text-[13px] text-ink-500">No classes yet.</p> : (
          <table className="w-full text-[13px]"><tbody>{classes.map((c) => <Row key={c.id} c={c} programmes={programmes} canEdit={canEdit} />)}</tbody></table>
        )}
      </CardBody>
    </Card>
  );
}
