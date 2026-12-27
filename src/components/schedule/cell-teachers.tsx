// The teachers of one lesson, in its details panel.
import { StaffName } from "@/ui/student-name";
import type { Named } from "./shared";

export const CellTeachers = ({ list }: { list: Named[] }) => <>{list.map((t) => <span key={t.id} className="block py-0.5"><StaffName id={t.id} name={t.name} size={24} /></span>)}</>;
