export const rupees = (paise: number | string | null | undefined) =>
  "Rs " + (Number(paise ?? 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
