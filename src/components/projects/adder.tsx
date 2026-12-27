// Who added a project file, a student or a teacher, with their photo.
import { StaffName, StudentName } from "@/ui/student-name";
import type { Group } from "./types";

export function Adder({ f }: { f: Group["files"][number] }) {
  const name = f.by ?? "";
  return f.by_student ? <StudentName id={f.by_student} name={name} /> : <StaffName id={f.by_staff} name={name} />;
}
