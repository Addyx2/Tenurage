import { parseCsv } from "@/lib/csv";

// Reading a statement downloaded from a bank as CSV. Every bank names its
// columns differently and some put lines above them, so the headings are found
// first. Only money in is read.

export interface MoneyIn {
  on: string;
  amountPence: number;
  payer: string;
  reference: string;
}
export type Statement = { payments: MoneyIn[]; from: string; to: string; skipped: number } | { error: string };

export const MAX_LINES = 20_000;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const COLUMNS = {
  date: ["date", "transaction date", "completed date", "date completed utc", "booking date", "posted date", "posting date", "value date", "date completed", "started date"],
  credit: ["credit", "credit amount", "money in", "paid in", "credits", "amount in", "in", "paid in gbp", "money in gbp", "credit gbp"],
  amount: ["amount", "amount gbp", "value", "transaction amount", "total amount", "net amount", "gbp"],
  debit: ["debit", "debit amount", "money out", "paid out", "debits", "amount out", "out", "withdrawn", "money out gbp", "debit gbp"],
  payer: ["counter party", "counterparty", "counterparty name", "payer", "name", "payee", "from", "merchant", "transaction description"],
  text: ["description", "memo", "narrative", "details", "transaction details", "narrative 1", "transaction", "particulars"],
  reference: ["reference", "payment reference", "ref", "notes", "customer reference", "notes and tags"],
  currency: ["currency", "account currency"],
  state: ["state", "status"],
} as const;
type Column = keyof typeof COLUMNS;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "01/12/2026", "1 Dec 26", "2026-12-01 09:30" → "2026-12-01". Days come before months, as UK banks write them. */
export function readDay(raw: string): string | null {
  const s = raw.trim();
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/.exec(s);
  const uk = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})\b/.exec(s);
  const word = /^(\d{1,2})[-/ ]([a-z]{3})[a-z]*[-/ ,]+(\d{4}|\d{2})\b/i.exec(s);
  const [y, m, d] = iso ? [iso[1]!, Number(iso[2]), Number(iso[3])] : uk ? [uk[3]!, Number(uk[2]), Number(uk[1])] : word ? [word[3]!, MONTHS.indexOf(word[2]!.toLowerCase()) + 1, Number(word[1])] : ["", 0, 0];
  if (!y || !m) return null;
  const day = `${y.length === 2 ? `20${y}` : y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(day) ? day : null;
}

/** "£1,850.00" → 185000, "-20.5" and "(20.50)" → -2050. Null when it isn't an amount. */
export function readAmount(raw: string): number | null {
  const s = raw.replace(/[£,\s]|GBP/gi, "");
  const m = /^(\()?([-+−])?(\d+(?:\.\d{1,2})?|\.\d{1,2})(\))?(CR|DR)?$/i.exec(s);
  if (!m) return null;
  const pence = Math.round(Number(m[3]) * 100);
  return m[1] || (m[2] && m[2] !== "+") || m[5]?.toUpperCase() === "DR" ? -pence : pence;
}

export function readStatement(text: string): Statement {
  const rows = parseCsv(text);
  if (rows.length > MAX_LINES) return { error: `That file has more than ${MAX_LINES.toLocaleString("en-GB")} lines. Download a shorter period.` };
  let at: Partial<Record<Column, number>> = {};
  const top = rows.slice(0, 30).findIndex((r) => {
    const heads = r.map(norm);
    at = {};
    for (const [c, names] of Object.entries(COLUMNS) as [Column, readonly string[]][]) {
      const i = names.map((n) => heads.indexOf(n)).find((x) => x >= 0 && !Object.values(at).includes(x));
      if (i !== undefined) at[c] = i;
    }
    return at.date !== undefined && (at.credit !== undefined || at.amount !== undefined);
  });
  if (top < 0) return { error: "No date and amount columns found. Download the statement as CSV with its headings, and don't change them." };
  const payments: MoneyIn[] = [];
  const days: string[] = [];
  let skipped = 0;
  for (const r of rows.slice(top + 1)) {
    const get = (c: Column) => (at[c] === undefined ? "" : (r[at[c]!] ?? "").trim());
    const on = readDay(get("date"));
    if (!on) { skipped++; continue; }
    const state = get("state").toLowerCase();
    if (/pending|declin|revert|cancel|fail/.test(state)) continue;
    const raw = at.credit !== undefined ? get("credit") : get("amount");
    const pence = raw ? readAmount(raw) : 0;
    if (pence === null) { skipped++; continue; }
    days.push(on);
    if (pence <= 0 || (get("currency") && get("currency").toUpperCase() !== "GBP")) continue;
    payments.push({ on, amountPence: pence, payer: (get("payer") || get("text")).slice(0, 200), reference: [get("payer") ? get("text") : "", get("reference")].filter(Boolean).join(" · ").slice(0, 300) });
  }
  if (!days.length) return { error: "None of the lines in that file could be read. Check it's a bank statement saved as CSV." };
  days.sort();
  return { payments, from: days[0]!, to: days.at(-1)!, skipped };
}
