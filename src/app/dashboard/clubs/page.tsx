import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { calendarApp } from "@/lib/calendar-app";
import { CalendarAppProvider } from "@/components/calendar/add-to-calendar";
import { createClient } from "@/lib/supabase/server";
import { numParam } from "@/lib/utils";
import { None } from "@/components/student/record-list";
import { Clubs } from "@/components/clubs/clubs";
import { ClubPage } from "@/components/clubs/club";
import type { Club, ClubList } from "@/components/clubs/types";
import { PageHead } from "@/ui/parts";

// Clubs (1147). What each person sees of a club is decided in the database.
export default async function ClubsPage({ searchParams }: { searchParams: Promise<{ club?: string; tab?: string }> }) {
  const denied = await guardTab("/dashboard/clubs");
  if (denied) return denied;
  const sp = await searchParams;
  const supabase = await createClient();
  const id = numParam(sp.club);
  if (id) {
    const { data } = await supabase.rpc("club_open" as never, { p_club: id } as never);
    const club = data as unknown as Club | null;
    if (!club) return <><PageHead title="Clubs" back={{ href: "/dashboard/clubs", label: "Clubs" }} /><None art="not-found">This club is not there, or it is not open to you.</None></>;
    const page = <ClubPage key={club.id} club={club} tab={sp.tab ?? "about"} />;
    if (sp.tab !== "meetings") return page;
    const session = await getSession();
    return <CalendarAppProvider app={session ? await calendarApp(session.schoolId).catch(() => null) : null}>{page}</CalendarAppProvider>;
  }
  const { data } = await supabase.rpc("club_list" as never);
  const clubs = data as unknown as ClubList | null;
  if (!clubs) return <><PageHead title="Clubs" /><None art="no-access">Clubs are for students, their teachers and the office.</None></>;
  return <Clubs list={clubs} />;
}
