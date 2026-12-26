// A new, empty purchase request. Kept out of the browser-only form file, because the page (on the server) calls it too.
export type Line = { itemId: string; description: string; unit: string; category: string; qty: string; rate: string };
export const blank = (): Line => ({ itemId: "", description: "", unit: "piece", category: "", qty: "", rate: "" });
export type RequestInit = { id?: number; storeId: string; deptId: string; deptName: string; purpose: string; neededBy: string; lines: Line[] };
export const newRequest = (storeId = ""): RequestInit => ({ storeId, deptId: "", deptName: "", purpose: "", neededBy: "", lines: [blank()] });
