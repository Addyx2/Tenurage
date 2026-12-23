import { londonDay } from "@/lib/time";

// Yapily, which links Tenurage to UK banks under its own FCA permission. We ask
// for two things only, a list of accounts and their transactions, so a link
// can't move money. https://docs.yapily.com/api-reference
//
// YAPILY_APP_ID and YAPILY_APP_SECRET are the application's in the Yapily
// Console. Until they're set, agencies upload statements instead.

export class YapilyError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
  /** The bank or the agency took the permission away, or it ran out. */
  get ended() {
    return this.status === 403;
  }
}

export const yapilyReady = () => !!(process.env.YAPILY_APP_ID?.trim() && process.env.YAPILY_APP_SECRET?.trim());
const base = () => (process.env.YAPILY_API_URL ?? "https://api.yapily.com").replace(/\/+$/, "");

async function call<T>(method: "GET" | "POST" | "DELETE", path: string, opts: { body?: unknown; consent?: string } = {}): Promise<T> {
  if (!yapilyReady()) throw new YapilyError("Bank links aren't switched on");
  const auth = Buffer.from(`${process.env.YAPILY_APP_ID!.trim()}:${process.env.YAPILY_APP_SECRET!.trim()}`).toString("base64");
  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, {
      method,
      headers: { Authorization: `Basic ${auth}`, Accept: "application/json", ...(opts.body ? { "Content-Type": "application/json" } : {}), ...(opts.consent ? { consent: opts.consent } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new YapilyError("Couldn't reach the bank. Try again shortly");
  }
  if (!res.ok) {
    // Yapily's reason goes to the log. It can be long, and isn't written for the office.
    console.error(JSON.stringify({ event: "yapily_failed", method, path: path.split("?")[0], status: res.status, reason: (await res.text().catch(() => "")).slice(0, 500) }));
    throw new YapilyError(res.status === 403 ? "The bank's permission has ended" : res.status === 401 ? "Tenurage's bank service isn't set up correctly" : res.status === 429 ? "The bank asked us to wait. We'll try again later" : "The bank didn't answer properly. Try again shortly", res.status);
  }
  return ((await res.json()) as { data: T }).data;
}

export interface Bank {
  id: string;
  name: string;
}
interface Institution extends Bank {
  countries?: { countryCode2?: string }[];
  features?: string[];
}
let banks: { at: number; list: Bank[] } | null = null;

const business = (b: Bank) => /business|commercial|corporate/i.test(b.name);

/** The UK banks that can be linked, business ones first. Kept for an hour. */
export async function listBanks(): Promise<Bank[]> {
  if (banks && Date.now() - banks.at < 3_600_000) return banks.list;
  const all = await call<Institution[]>("GET", "/institutions");
  const list = all
    .filter((i) => i.features?.includes("ACCOUNT_TRANSACTIONS") && i.countries?.some((c) => c.countryCode2 === "GB"))
    .map((i) => ({ id: i.id, name: i.name }))
    .sort((a, b) => Number(business(b)) - Number(business(a)) || a.name.localeCompare(b.name));
  banks = { at: Date.now(), list };
  return list;
}

/** Starts a link. The agency gives permission on the bank's own page, then comes back to `callback`. */
export async function startLink(agencyId: string, bankId: string, callback: string): Promise<{ consentId: string; url: string }> {
  const r = await call<{ id: string; authorisationUrl?: string }>("POST", "/account-auth-requests", {
    body: { applicationUserId: agencyId, institutionId: bankId, callback, oneTimeToken: true, accountRequest: { featureScope: ["ACCOUNTS", "ACCOUNT_TRANSACTIONS"] } },
  });
  if (!r.authorisationUrl) throw new YapilyError("That bank can't be linked this way");
  return { consentId: r.id, url: r.authorisationUrl };
}

interface Consent {
  id: string;
  consentToken?: string;
  reconfirmBy?: string;
}
const ninetyDays = () => new Date(Date.now() + 90 * 86_400_000);
const confirmBy = (c: Consent) => (c.reconfirmBy ? new Date(c.reconfirmBy) : ninetyDays());

/** Swaps the one-time token from the callback for the real one, server to server. */
export async function finishLink(oneTimeToken: string): Promise<{ consentId: string; token: string; confirmBy: Date }> {
  const c = await call<Consent>("POST", "/consent-one-time-token", { body: { oneTimeToken } });
  if (!c.consentToken) throw new YapilyError("The bank didn't give permission");
  return { consentId: c.id, token: c.consentToken, confirmBy: confirmBy(c) };
}

/** The agency still wants the link. UK rules ask every 90 days. */
export async function confirmLink(consentId: string): Promise<Date> {
  return confirmBy(await call<Consent>("POST", `/consents/${encodeURIComponent(consentId)}/extend`, { body: { lastConfirmedAt: new Date().toISOString() } }));
}

export const endLink = (consentId: string) => call<unknown>("DELETE", `/consents/${encodeURIComponent(consentId)}?forceDelete=true`);

export interface LinkedAccount {
  id: string;
  name: string;
  last4: string;
}
interface Account {
  id: string;
  nickname?: string;
  type?: string;
  currency?: string;
  accountNames?: { name?: string }[];
  accountIdentifications?: { type?: string; identification?: string }[];
}
export async function linkedAccounts(token: string): Promise<LinkedAccount[]> {
  const all = await call<Account[]>("GET", "/accounts", { consent: token });
  return all
    .filter((a) => !a.currency || a.currency === "GBP")
    .map((a) => ({ id: a.id, name: (a.nickname || a.accountNames?.[0]?.name || "Account").slice(0, 80), last4: (a.accountIdentifications?.find((i) => i.type === "ACCOUNT_NUMBER")?.identification ?? "").slice(-4) }));
}

interface Transaction {
  date?: string;
  bookingDateTime?: string;
  status?: string;
  amount?: number;
  currency?: string;
  description?: string;
  reference?: string;
  transactionInformation?: string[];
  payerDetails?: { name?: string };
}
const PAGE = 1000;

/** Money that arrived in an account from a day on. Money out, and anything still pending, is dropped here. */
export async function moneyIn(token: string, accountId: string, from: string) {
  const found: { on: string; amountPence: number; payer: string; reference: string }[] = [];
  for (let offset = 0; ; offset += PAGE) {
    if (offset >= 20 * PAGE) throw new YapilyError("There are too many payments to read at once");
    const page = await call<Transaction[]>("GET", `/accounts/${encodeURIComponent(accountId)}/transactions?from=${from}T00:00:00.000Z&limit=${PAGE}&offset=${offset}&sort=date`, { consent: token });
    for (const t of page) {
      const when = t.bookingDateTime ?? t.date;
      const amountPence = Math.round((t.amount ?? 0) * 100);
      if (!when || amountPence <= 0 || t.status === "PENDING" || (t.currency && t.currency !== "GBP")) continue;
      const on = londonDay(new Date(when));
      if (on < from) continue;
      const wording = t.description || t.transactionInformation?.join(" ") || "";
      const payer = t.payerDetails?.name || wording;
      found.push({ on, amountPence, payer: payer.slice(0, 200), reference: [...new Set([t.reference, payer === wording ? "" : wording])].filter(Boolean).join(" · ").slice(0, 300) });
    }
    if (page.length < PAGE) return found;
  }
}
