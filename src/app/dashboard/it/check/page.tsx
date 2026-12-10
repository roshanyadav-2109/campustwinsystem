import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { getItContext } from "@/lib/it";
import { Card, CardBody } from "@/components/ui/card";
import { Checker, type CheckKind } from "@/components/it/checker";
import { subjectsHere } from "@/app/dashboard/it/actions";

// "Why can't they see it" (0971): pick a person and a thing; see each state and reason, never the values.
export default async function ItCheckPage() {
  const denied = await guardTab("/dashboard/it/check");
  if (denied) return denied;
  if (!(await getItContext())) return null;
  const [{ data }, subjects] = await Promise.all([(await createClient()).rpc("it_check_kinds" as never), subjectsHere()]);
  return (
    <Card>
      <CardBody>
        <Checker kinds={((data ?? []) as unknown as CheckKind[])} subjects={subjects} />
      </CardBody>
    </Card>
  );
}
