/**
 * Normalises a UK or international phone number to E.164 ("+447700900123").
 * Returns null when it can't be a mobile-capable number.
 */
export function toE164(raw: string | null | undefined, defaultCountry = "44"): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[\s().-]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (digits.startsWith("+")) {
    // "+44 (0)7700..." style: drop the trunk zero after the country code.
    digits = digits.replace(/^\+44\(?0\)?/, "+44").replace(/^\+440/, "+44");
  } else if (digits.startsWith("0")) {
    digits = `+${defaultCountry}${digits.slice(1)}`;
  } else {
    return null;
  }
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/** "+447700900123" → "07700 900123", for display. */
export function displayPhone(e164: string): string {
  if (e164.startsWith("+44") && e164.length === 13) return `0${e164.slice(3, 7)} ${e164.slice(7)}`;
  return e164;
}

/**
 * A UK number Swarmp Push may ring or text for the office, or null. Leaves out
 * numbers abroad, and personal (070), pager (076) and premium or service (084,
 * 087, 09, 118) numbers, which cost far more and are used for fraud.
 */
export function ukNumber(raw: string | null | undefined): string | null {
  const e164 = toE164(raw);
  return e164 && /^\+44([12]\d{8,9}|3\d{9}|7[1-57-9]\d{8}|80[08]\d{6,7})$/.test(e164) ? e164 : null;
}

export const isUkMobile = (e164: string) => /^\+447[1-57-9]\d{8}$/.test(e164);
