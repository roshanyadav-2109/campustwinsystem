// How an alumnus can help (1101). The codes match the check in the database.
export const HELP_KINDS: [code: string, mine: string, short: string][] = [
  ["talk", "Give a talk to students", "Talks"],
  ["intern", "Take interns", "Internships"],
  ["hire", "Help students get jobs where I work", "Jobs"],
  ["project", "Guide a student project", "Projects"],
  ["visit", "Host a visit to my workplace", "Visits"],
  ["judge", "Judge an event or competition", "Judging"],
  ["fund", "Support a student or a fund", "Funding"],
  ["chapter", "Organise alumni in my city", "City meet-ups"],
];
export const HELP_SHORT: Record<string, string> = Object.fromEntries(HELP_KINDS.map(([c, , s]) => [c, s]));
