import type { Database } from "@/lib/database.types";

export type EmployeeRow = Database["hr"]["Tables"]["employee"]["Row"];

// What every tab of an employee record is told about the viewer.
export type TabProps = {
  e: EmployeeRow;
  canEdit: boolean; // HR head or executive
  isSelf: boolean;  // looking at their own record
  orgId: string;
  base: string;     // where the record lives, for redirects after actions
};
