// Twin investor demo (demo builds only): the Twin Agent's scripted tasks. SAME FILE in CampusTwin and every Eternity app
// (src/components/twin-demo/); edit one, copy to all. Each task is a list of steps the step-runner (agent.ts) performs on the
// real pages of the DEMO database, so the targets must exist there: data-twin attributes, element ids, or visible text.

export type TwinCtx = {
  product: "campustwin" | "finance" | "hr" | "alumni" | "placement";
  role: string;
  edition?: "school" | "college" | "university";
  who?: string;
  place?: string;
  /** a real AI is behind it here: any request, any page */
  real?: boolean;
};

/** text: what it says, several ways with | between them */
export type Target = { twin?: string; sel?: string; text?: string; within?: string };
export type When = { exists?: Target; missing?: Target; path?: string };
export type Step =
  | { do: "go"; path: string; say?: string; when?: When }
  | { do: "wait"; for: Target; say?: string; when?: When; ms?: number }
  | { do: "click"; target: Target; say?: string; when?: When }
  | { do: "type"; target: Target; text: string; /** press Enter after it, for a search */ enter?: boolean; say?: string; when?: When }
  | { do: "choose"; target: Target; value: string; say?: string; when?: When }
  | { do: "check"; target: Target; on: boolean; say?: string; when?: When }
  | { do: "attach"; target: Target; file: string; name: string; mime: string; rewrite?: "sections" | "codes"; say?: string; when?: When }
  | { do: "look"; target: Target; say?: string; when?: When }
  /** a tab or link on the open page that says it better than the page itself ("unpaid fees" on Fees); nothing better: it stays */
  | { do: "dig"; words: string[]; than: number; say?: string; when?: When }
  /** reads the open page: its headings and first figures become the lines it says, and {{found}} in `done` */
  | { do: "read"; max: number; say?: string; when?: When }
  /** the last press is the person's: the button is marked and the page is theirs */
  | { do: "hand"; target: Target; say: string; when?: When }
  | { do: "say"; say: string; when?: When }
  | { do: "pause"; ms: number; say?: string; when?: When };

export type Scenario = { id: string; title: string; spoken: string; steps: Step[]; done: string };

const higher = (c: TwinCtx) => c.edition === "college" || c.edition === "university";

export function agentScenario(c: TwinCtx): Scenario | null {
  if (c.product === "campustwin" && (c.role === "office" || c.role === "support")) {
    const he = higher(c);
    const settingSay = he ? "and set the minimum attendance to 75 percent" : "and let students apply for leave themselves";
    return {
      id: "ct-office",
      title: "Adding the new students",
      spoken: `Add the 30 new students from this admission sheet, give them roll numbers, ${settingSay}.`,
      steps: [
        { do: "go", path: "/dashboard/settings/import", say: "Opening Settings, Data import" },
        { do: "wait", for: { twin: "import-kind" } },
        { do: "choose", target: { twin: "import-kind" }, value: "students", say: "Choosing Students as what to import" },
        { do: "attach", target: { twin: "import-file" }, file: "/demo-files/new-admissions.csv", name: "New admissions 2027.csv", mime: "text/csv", rewrite: "sections", say: "Attaching New admissions 2027.csv" },
        { do: "wait", for: { twin: "import-run" }, ms: 20000, say: "Checking all 30 rows: names, sections, roll numbers, parent phones" },
        { do: "look", target: { twin: "import-preview" }, say: "30 rows are good. Nothing is saved yet" },
        { do: "click", target: { twin: "import-run" }, say: "Importing the students with their roll numbers" },
        { do: "wait", for: { twin: "import-done" }, ms: 30000, say: "Waiting for the import to finish" },
        { do: "look", target: { twin: "import-done" }, say: "Students added. Running the same file again makes no duplicates" },
        ...(he ? [
          { do: "go", path: "/dashboard/settings/attendance-rules", say: "Opening Settings, Attendance lock and holds" } as Step,
          { do: "type", target: { twin: "att-minimum" }, text: "75", say: "Setting the minimum attendance to 75%" } as Step,
          { do: "click", target: { twin: "att-save" }, say: "Saving the rule" } as Step,
          { do: "wait", for: { sel: "main [role=status]" }, ms: 8000 } as Step,
        ] : [
          { do: "go", path: "/dashboard/settings/student-menu", say: "Opening Settings, Student menu" } as Step,
          { do: "check", target: { sel: "#sm-leave" }, on: true, say: "Letting students apply for leave themselves" } as Step,
          { do: "click", target: { twin: "student-menu-save" }, say: "Saving the student menu", when: { exists: { twin: "student-menu-save" } } } as Step,
          { do: "wait", for: { sel: "main [role=status]" }, ms: 8000 } as Step,
        ]),
        { do: "go", path: "/dashboard/students", say: "Opening the student list to show the new admissions" },
      ],
      done: "Done. 30 students added with roll numbers, and the setting is saved.",
    };
  }
  if (c.product === "finance") {
    return {
      id: "fin-bank",
      title: "Matching the bank statement",
      spoken: "Import the November bank statement and match it to the books.",
      steps: [
        { do: "go", path: "/bank", say: "Opening Bank accounts" },
        { do: "wait", for: { sel: "main h1" } },
        { do: "type", target: { sel: "#b-label" }, text: "Main current account", say: "No bank account yet: adding the main current account", when: { missing: { sel: "main a[href^='/bank/import']" } } },
        { do: "type", target: { sel: "#b-bank" }, text: "HDFC Bank", when: { missing: { sel: "main a[href^='/bank/import']" } } },
        { do: "type", target: { sel: "#b-no" }, text: "50200012345678", when: { missing: { sel: "main a[href^='/bank/import']" } } },
        { do: "type", target: { sel: "#b-ifsc" }, text: "HDFC0001234", when: { missing: { sel: "main a[href^='/bank/import']" } } },
        { do: "click", target: { text: "Add bank account", within: "main button[type=submit]" }, say: "Saving the bank account", when: { missing: { sel: "main a[href^='/bank/import']" } } },
        { do: "wait", for: { sel: "main a[href^='/bank/import']" }, ms: 12000 },
        { do: "go", path: "/bank/import", say: "Opening Import statement" },
        { do: "attach", target: { sel: "#file" }, file: "/demo-files/november-statement.csv", name: "HDFC statement Nov 2026.csv", mime: "text/csv", say: "Attaching the November statement" },
        { do: "wait", for: { twin: "bank-import-run" }, ms: 15000, say: "Reading the columns: date, narration, debit, credit, balance" },
        { do: "look", target: { sel: "main table" }, say: "Preview looks right" },
        { do: "click", target: { twin: "bank-import-run" }, say: "Importing the lines and matching them to the books" },
        { do: "wait", for: { text: "new lines", within: "[role=status]" }, ms: 30000 },
        { do: "go", path: "/bank/match", say: "Opening Match to show what is left" },
      ],
      done: "Done. The statement is in and matched where the books agree; the rest wait in Match.",
    };
  }
  if (c.product === "hr" && (c.role === "admin" || c.role === "owner")) {
    return {
      id: "hr-payroll",
      title: "Attendance and salary",
      spoken: "Take this month's punch file from the gate machine, update attendance, and run payroll for November.",
      steps: [
        { do: "go", path: "/attendance/import", say: "Opening Import punches" },
        { do: "attach", target: { sel: "#pf" }, file: "/demo-files/november-punches.csv", name: "Gate machine Nov 2026.csv", mime: "text/csv", rewrite: "codes", say: "Attaching the punch file from the gate machine" },
        { do: "wait", for: { twin: "punch-run" }, ms: 15000, say: "Matching employee codes and punch times" },
        { do: "type", target: { sel: "#c-label" }, text: "Main gate machine, November", say: "Naming the import" },
        { do: "click", target: { twin: "punch-run" }, say: "Importing the punches and working out each day" },
        { do: "wait", for: { text: "Done.", within: "[role=status]" }, ms: 90000 },
        { do: "go", path: "/payroll", say: "Opening Salary" },
        { do: "type", target: { sel: "#run-start" }, text: "2026-11-01", when: { exists: { sel: "#run-start" } } },
        { do: "click", target: { text: "Start run", within: "main button[type=submit]" }, say: "Starting the November run", when: { exists: { sel: "#run-month" } } },
        { do: "pause", ms: 6000 },
        { do: "click", target: { text: "Open", within: "main a" }, say: "Opening the November run", when: { path: "^/payroll/?$" } },
        { do: "wait", for: { sel: "main h1" }, ms: 15000 },
      ],
      done: "Done. Attendance is updated from the machine and the November salary is calculated for checking.",
    };
  }
  return null;
}
