import Link from "next/link";
import { getCtx } from "@/lib/context";
import { fmtTime } from "@/lib/format";
import { PageHeader, Section, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { confirmScan } from "../time-actions";

export const metadata = { title: "Check in" };

// Where a gate QR code lands. Opening this page records nothing: the person
// presses the button (a POST), which is the only thing that writes a punch.
export default async function Scan({ searchParams }: { searchParams: Promise<{ o?: string; p?: string; c?: string }> }) {
  const { db, org, employeeId } = await getCtx();
  const q = await searchParams;
  const valid = q.o && q.p && q.c && /^\d+$/.test(q.p) && /^[0-9a-f]{20}$/.test(q.c);
  const wrongOrg = valid && q.o !== org.id;

  let today: { check_in: string | null; check_out: string | null } | null = null;
  if (employeeId) {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const { data } = await db.from("attendance").select("check_in, check_out").eq("employee_id", employeeId).eq("day", day).maybeSingle();
    today = data;
  }

  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="Check in or out" />
      <Section>
        {!valid ? (
          <p className="text-[14px] text-cx-text-2">This is not a gate code. Scan the code shown at your gate.</p>
        ) : !employeeId ? (
          <p className="text-[14px] text-cx-text-2">You are not set up as an employee here, so you cannot check in. Ask HR.</p>
        ) : wrongOrg ? (
          <p className="text-[14px] text-cx-text-2">This code belongs to another organisation. Use the organisation switcher at the top, then scan again.</p>
        ) : (
          <div className="space-y-4">
            <p className="text-[14px] text-cx-text-2">
              {today?.check_in
                ? <>You checked in at <b className="font-semibold text-cx-text">{fmtTime(today.check_in)}</b>{today.check_out && <>, and out at <b className="font-semibold text-cx-text">{fmtTime(today.check_out)}</b></>}. Press the button to record another punch.</>
                : "You have not checked in today."}
            </p>
            <ActionForm action={confirmScan}>
              <input type="hidden" name="o" value={q.o} />
              <input type="hidden" name="p" value={q.p} />
              <input type="hidden" name="c" value={q.c} />
              <Submit className={`${btnPrimary} h-10 w-full text-[14px]`} pending="Recording">{today?.check_in ? "Check out" : "Check in"}</Submit>
            </ActionForm>
          </div>
        )}
        <p className="mt-4 text-[13px]"><Link href="/attendance" className="text-cx-link hover:underline">Back to attendance</Link></p>
      </Section>
    </div>
  );
}
