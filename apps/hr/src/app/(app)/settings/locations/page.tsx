import { requireAdmin } from "@/lib/context";
import { LocationsBox, loadSettings } from "@/components/setup-forms";

export const metadata = { title: "Locations" };

export default async function Locations() {
  const ctx = await requireAdmin();
  const s = await loadSettings(ctx);
  return (
    <div className="max-w-[720px]">
      <LocationsBox ctx={ctx} defaultState={s.default_state} />
    </div>
  );
}
