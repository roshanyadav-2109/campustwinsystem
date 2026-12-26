import { guardTab, roleCanOpen } from "@/lib/access";
import { showPhone } from "@/lib/phone";
import { getSession } from "@/lib/session";
import { Btn, PageHead } from "@/ui/parts";
import { Facts, None } from "@/components/student/record-list";
import { createClient } from "@/lib/supabase/server";
import { DigitalIdCard, type FamilyCard } from "@/components/students/digital-id-card";
import { genderLabel } from "@/lib/gender";

const dmy = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : null);

// Parents and students: the digital ID card (shown on the phone at the gate) with the details the institution holds beside it,
// read-only. The card itself looks like the printed one.
export default async function IdCardPage() {
  const denied = await guardTab("/dashboard/id-card");
  if (denied) return denied;
  const [session, supabase] = await Promise.all([getSession(), createClient()]);
  const { data } = await supabase.rpc("my_family_cards" as never);
  const cards = ((data ?? []) as unknown as { student_id: number; card: FamilyCard }[]);
  const verifyBase = `https://verify${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/`;
  const details = !!session && roleCanOpen(session.navRole, "/dashboard/details", session.school.modules, session.school.edition, session.accessTypes);
  return (
    <div>
      <PageHead title="ID card">{details && cards.length > 0 && <Btn href="/dashboard/details">Something wrong? Correct it</Btn>}</PageHead>
      {cards.length === 0 && <None>No ID card yet.</None>}
      <div className="space-y-10">
        {cards.map(({ student_id, card }) => (
          <section key={student_id} aria-label={card.name}>
            {cards.length > 1 && <h2 className="t-h2 mb-3 text-ink-900">{card.name}</h2>}
            <div className="grid items-start gap-8 lg:grid-cols-[420px_minmax(0,560px)]">
              <DigitalIdCard c={card} verifyBase={verifyBase} />
              <section aria-label="Details"><Facts facts={[
                ["Admission number", card.admission_no], ["Class", card.class], ["Date of birth", dmy(card.dob)], ["Gender", genderLabel(card.gender) || null], ["Admitted on", dmy(card.profile?.admission_date)], ["Blood group", card.profile?.blood_group ?? "Not added"],
                ["House", card.profile?.house], ["Address", card.profile?.address || "Not added"], ["Emergency contact", [card.profile?.emergency_name, showPhone(card.profile?.emergency_phone)].filter(Boolean).join(", ") || "Not added"], ["Allergies", card.profile?.allergies],
                ["APAAR ID", card.identity?.apaar_id ?? "Not added"], ["PEN", card.identity?.pen], ["Aadhaar", card.identity?.aadhaar_last4 && `Ending ${card.identity.aadhaar_last4}`],
                ["Parents", card.guardians.length > 0 && card.guardians.map((g) => <span key={g.name} className="block">{[`${g.name}${g.relation ? ` (${g.relation})` : ""}`, showPhone(g.phone), g.email].filter(Boolean).join(", ")}</span>)],
              ]} /></section>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
