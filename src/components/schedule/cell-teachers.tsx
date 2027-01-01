// The teachers of one lesson, each with the photo beside the name.
import { StaffName } from "@/ui/student-name";
import type { Named } from "./shared";

export const CellTeachers = ({ list, size = 24 }: { list: Named[]; size?: number }) => <>{list.map((t) => <span key={t.id} className="block py-0.5"><StaffName id={t.id} name={t.name} size={size} /></span>)}</>;
