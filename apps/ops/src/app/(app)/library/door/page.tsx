/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { libScope, LIB_TABS } from "@/lib/library/data";
import { UnitSwitch, SectionTabs } from "@/lib/library/ui";
import { ActBtn } from "@/lib/library/buttons";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnGhost, btnPrimary, inputBase } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { fmtTime, todayIST } from "@/lib/format";
import { doorGuest, doorOut } from "../actions";
import { DoorClient } from "./door-client";

export const metadata = { title: "Entry and exit" };

export default async function LibraryDoor({ searchParams }: { searchParams: Promise<{ u?: string; d?: string }> }) {
  const sp = await searchParams;
  const s = await libScope(sp);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? "") ? sp.d! : todayIST();
  const { data } = s.branch ? await s.ldb.rpc("ops_lib_visits", { p_branch: s.branch.id, p_day: day }) : { data: [] };
  const rows = (data ?? []) as any[];
  const inside = rows.filter((r) => !r.out_at).length;
  return (
    <>
      <PageHeader title="Entry and exit" sub="Who came into the library and when they left. A scan at the door signs a member in; the next scan signs them out." />
      <UnitSwitch units={s.branches} current={s.branch?.id ?? null} base="/library/door" label="Branch" />
      <SectionTabs items={LIB_TABS} at="/library/door" qs={s.qs} />
      {s.branch && s.canAct && day === todayIST() && (
        <div className="mb-4 grid gap-4 lg:grid-cols-[2fr_1fr]">
          <Section><DoorClient key={s.branch.id} branch={s.branch.id} /></Section>
          <Section title="Guest">
            <ActionForm action={doorGuest} reset className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="branch" value={s.branch.id} />
              <div className="min-w-0 flex-1"><label className={labelCls} htmlFor="guest">Name</label><input required id="guest" name="guest" maxLength={80} className={inputCls} /></div>
              <Submit className={btnPrimary}>Sign in</Submit>
            </ActionForm>
          </Section>
        </div>
      )}
      <Section flush title={`${rows.length} visit${rows.length === 1 ? "" : "s"}, ${inside} inside`}
        right={<form action="/library/door" className="flex items-center gap-1.5"><input type="hidden" name="u" value={s.branch?.id ?? ""} />
          <input type="date" name="d" defaultValue={day} aria-label="Day" className={inputBase} /><button className={btnGhost}>Show</button>
          {day !== todayIST() && <Link href={`/library/door${s.qs}`} className={btnGhost}>Today</Link>}</form>}>
        {!rows.length ? <Empty>No one signed in on this day.</Empty> : (
          <Table head={[{ label: "Who" }, { label: "In" }, { label: "Out" }, { label: "" }]}>
            {rows.map((v) => (
              <tr key={v.id}>
                <td className={td}><span className="font-medium text-cx-text">{v.name}</span> <span className="text-[12.5px] text-cx-muted">{v.detail}</span></td>
                <td className={td}>{fmtTime(v.in_at)}</td>
                <td className={td}>{v.out_at ? fmtTime(v.out_at) : <span className="text-cx-muted">inside</span>}</td>
                <td className={`${td} text-right`}>{s.canAct && !v.out_at && <ActBtn action={doorOut} fields={{ visit: v.id }} label="Sign out" />}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </>
  );
}
