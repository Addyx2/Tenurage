/** "£1,250.50" → 125050 pence. Null when it isn't an amount of money. */
export function toPence(text: string): number | null {
  const t = text.replace(/[£,\s]/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** 125050 → "£1,250.50", 125000 → "£1,250". */
export const poundsLabel = (pence: number) => `£${(pence / 100).toLocaleString("en-GB", { minimumFractionDigits: pence % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** Whole pounds, as rents and prices are kept: "1,450" → 1450. */
export function toPounds(text: string): number | null {
  const t = text.replace(/[£,\s]/g, "");
  return /^\d{1,9}$/.test(t) && Number(t) > 0 ? Number(t) : null;
}
