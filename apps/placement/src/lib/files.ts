// Contract stub other packages call (package A): the in-app address of a private file. Files live in the private R2 bucket
// eternity-placement-private and are never public; this address goes to the checked download route package B owns
// (app/api/files), which asks the database whether the signed-in person may read the file and logs the download.
//   kind: what the file belongs to, e.g. "credential", "resume_file", "photo", "company_file", "offer_letter"; id: the row id.
export function fileUrl(kind: string, id: number | string): string {
  return `/api/files?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(String(id))}`;
}
