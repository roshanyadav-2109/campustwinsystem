import { requireAdmin } from "@/lib/context";
import { BrandForm, CalendarForm, loadSettings } from "@/components/setup-forms";

export const metadata = { title: "Name, logo and year" };

export default async function Branding() {
  const ctx = await requireAdmin();
  const s = await loadSettings(ctx);
  const canEdit = ctx.isOwner || ctx.isHrHead;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <BrandForm s={s} canEdit={canEdit} />
      <CalendarForm s={s} canEdit={canEdit} />
    </div>
  );
}
