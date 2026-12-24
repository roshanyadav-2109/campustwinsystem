// Where an exam's marks stand. Schools: draft, with the principal, returned, released. Colleges and universities (approval null): draft or released.
export type State = "draft" | "submitted" | "returned" | "released";
export const markState = (released: boolean, approval: string | null): State =>
  released ? "released" : approval === "submitted" || approval === "returned" ? approval : "draft";
