import { randomBytes } from "node:crypto";

import type { BankLink } from "@prisma/client";

import { dayLabel } from "@/lib/compliance";
import { day, toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { isDemo, NOT_IN_DEMO } from "@/lib/demo/is";
import { seal, unseal } from "@/lib/integrations/crypto";
import { confirmLink, endLink, finishLink, linkedAccounts, listBanks, moneyIn, startLink, YapilyError, yapilyReady } from "@/lib/integrations/yapily";
import { addDays, londonDay } from "@/lib/time";
import { absoluteUrl } from "@/lib/url";

import { prepareMessages, sendAutomatic } from "./messages";
import { readStatement } from "./statement";
import { keepPayments, matchCertain, raiseRent, readFrom, settingsOf } from "./store";

// Where the money that came in is read from: a read-only link to the
// agency's bank, or statements someone uploads.

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const said = (error: unknown) => {
  if (error instanceof YapilyError) return `${error.message}.`;
  console.error("bank link failed", error);
  return "Something went wrong with the bank link. Try again shortly.";
};

export const CALLBACK_PATH = "/api/payments/bank";
const LINK_MINUTES = 60;

/** Starts linking a bank. The admin goes to `url`, the bank's own page, to give permission. */
export async function linkBank(agencyId: string, userId: string, bankId: string): Promise<Result<{ url: string }>> {
  if (await isDemo(agencyId)) return { ok: false, error: NOT_IN_DEMO };
  try {
    const bank = (await listBanks()).find((b) => b.id === bankId);
    if (!bank) return { ok: false, error: "Choose your bank from the list." };
    const state = randomBytes(24).toString("base64url");
    const { consentId, url } = await startLink(agencyId, bank.id, `${await absoluteUrl(CALLBACK_PATH)}?state=${state}`);
    await prisma.bankLink.create({ data: { agencyId, bankId: bank.id, bankName: bank.name, state, consentId, createdById: userId } });
    return { ok: true, url };
  } catch (error) {
    return { ok: false, error: said(error) };
  }
}

/** Back from the bank. Its accounts are listed, but none is read until someone says which are for rent. */
export async function finishBank(agencyId: string, state: string, oneTimeToken: string | null): Promise<Result<{ linkId: string }>> {
  const link = await prisma.bankLink.findFirst({ where: { agencyId, state, status: "PENDING", createdAt: { gte: new Date(Date.now() - LINK_MINUTES * 60_000) } } });
  if (!link) return { ok: false, error: "That bank link has run out. Start it again." };
  if (!oneTimeToken) {
    await prisma.bankLink.deleteMany({ where: { id: link.id, status: "PENDING" } });
    return { ok: false, error: `${link.bankName} wasn't linked, because permission wasn't given.` };
  }
  try {
    const { consentId, token, confirmBy } = await finishLink(oneTimeToken);
    const accounts = await linkedAccounts(token);
    if (!accounts.length) {
      await endLink(consentId).catch(() => undefined);
      await prisma.bankLink.delete({ where: { id: link.id } });
    }
    if (!accounts.length) return { ok: false, error: `${link.bankName} didn't share any accounts in pounds.` };
    await prisma.bankLink.update({ where: { id: link.id }, data: { status: "LIVE", consentId, confirmBy, secrets: seal({ token }), lastError: null } });
    // Linked again after running out: the same accounts carry on, found by their last four digits.
    const old = await prisma.bankAccount.findMany({ where: { agencyId, link: { bankId: link.bankId, id: { not: link.id }, status: { not: "LIVE" } } } });
    for (const a of accounts) {
      const same = old.filter((o) => a.last4 && o.last4 === a.last4);
      if (same.length === 1) await prisma.bankAccount.update({ where: { id: same[0]!.id }, data: { linkId: link.id, externalId: a.id } });
      else await prisma.bankAccount.create({ data: { agencyId, linkId: link.id, externalId: a.id, name: a.name, last4: a.last4, followed: false } });
    }
    await prisma.bankLink.deleteMany({ where: { agencyId, bankId: link.bankId, id: { not: link.id }, status: { not: "LIVE" }, accounts: { none: {} } } });
    return { ok: true, linkId: link.id };
  } catch (error) {
    return { ok: false, error: said(error) };
  }
}

/**
 * Says whether rent comes into a linked account. `sameAs` is an account kept
 * up to date with statements until now: its payments stay, and the bank is
 * read from the day after the last statement.
 */
export async function followAccount(agencyId: string, id: string, follow: boolean, sameAs?: string): Promise<boolean> {
  const account = await prisma.bankAccount.findFirst({ where: { id, agencyId } });
  if (!account) return false;
  const old = sameAs ? await prisma.bankAccount.findFirst({ where: { id: sameAs, agencyId, linkId: null } }) : null;
  if (follow && old && account.linkId && !(await prisma.bankPayment.count({ where: { accountId: id } }))) {
    await prisma.$transaction([
      prisma.bankAccount.delete({ where: { id } }),
      prisma.bankAccount.update({ where: { id: old.id }, data: { linkId: account.linkId, externalId: account.externalId, last4: account.last4, followed: true, readFrom: old.checkedTo ? toDate(addDays(day(old.checkedTo)!, 1)) : null } }),
    ]);
  } else await prisma.bankAccount.update({ where: { id }, data: { followed: follow } });
  return true;
}

export async function confirmBank(agencyId: string, linkId: string): Promise<Result> {
  const link = await prisma.bankLink.findFirst({ where: { id: linkId, agencyId, status: { not: "PENDING" } } });
  if (!link?.consentId) return { ok: false, error: "That bank isn't linked any more." };
  try {
    await prisma.bankLink.update({ where: { id: link.id }, data: { confirmBy: await confirmLink(link.consentId), status: "LIVE", lastError: null } });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: said(error) };
  }
}

/** Gives the permission back. What was read stays; its accounts can carry on with statements. */
export async function unlinkBank(agencyId: string, linkId: string): Promise<Result<{ bankName: string }>> {
  const link = await prisma.bankLink.findFirst({ where: { id: linkId, agencyId } });
  if (!link) return { ok: false, error: "That bank isn't linked any more." };
  try {
    if (link.consentId && yapilyReady()) await endLink(link.consentId);
  } catch (error) {
    // Already ended at the bank is what we wanted. Anything else has to be tried again, or the permission lives on.
    if (!(error instanceof YapilyError && [403, 404].includes(error.status))) return { ok: false, error: said(error) };
  }
  await prisma.bankAccount.deleteMany({ where: { linkId: link.id, payments: { none: {} } } });
  await prisma.bankAccount.updateMany({ where: { linkId: link.id }, data: { externalId: null, readFrom: null } });
  await prisma.bankLink.delete({ where: { id: link.id } });
  return { ok: true, bankName: link.bankName };
}

async function readLink(link: BankLink, trackFrom: Date): Promise<string | null> {
  const token = unseal<{ token: string }>(link.secrets)?.token;
  if (!token) {
    await prisma.bankLink.update({ where: { id: link.id }, data: { status: "EXPIRED", lastError: "Link this bank again" } });
    return `Link ${link.bankName} again.`;
  }
  try {
    // Only whole days count as read: more can still arrive today.
    const yesterday = addDays(londonDay(), -1);
    for (const a of await prisma.bankAccount.findMany({ where: { linkId: link.id, followed: true, externalId: { not: null } } })) {
      const starts = [a.checkedTo ? addDays(day(a.checkedTo)!, -6) : readFrom(trackFrom), day(a.readFrom) ?? ""].sort().at(-1)!;
      await keepPayments(a.agencyId, a.id, await moneyIn(token, a.externalId!, starts));
      if (!a.checkedTo || day(a.checkedTo)! < yesterday) await prisma.bankAccount.update({ where: { id: a.id }, data: { checkedTo: toDate(yesterday) } });
    }
    await prisma.bankLink.update({ where: { id: link.id }, data: { status: "LIVE", lastError: null } });
    return null;
  } catch (error) {
    const reason = said(error);
    await prisma.bankLink.update({ where: { id: link.id }, data: { status: error instanceof YapilyError && error.ended ? "EXPIRED" : "ERROR", lastError: reason } });
    return `${link.bankName}: ${reason}`;
  }
}

/** Brings everything up to date from what's already here: rent due, matches, and messages waiting. */
export async function refreshPayments(agencyId: string): Promise<number> {
  await raiseRent(agencyId);
  const matched = await matchCertain(agencyId);
  await prepareMessages(agencyId);
  return matched;
}

/** Reads the agency's linked banks, then brings everything up to date. Says what went wrong, if anything did. */
export async function readBanks(agencyId: string): Promise<string[]> {
  const settings = await settingsOf(agencyId);
  if (!settings) return [];
  const links = yapilyReady() ? await prisma.bankLink.findMany({ where: { agencyId, status: { in: ["LIVE", "ERROR"] }, accounts: { some: { followed: true } } } }) : [];
  const problems = (await Promise.all(links.map((l) => readLink(l, settings.trackFrom)))).filter((p): p is string => !!p);
  await refreshPayments(agencyId);
  return problems;
}

/** Reads an uploaded statement into an account. */
export async function addStatement(agencyId: string, text: string, period: { from: string; to: string }, into: { accountId: string } | { name: string }): Promise<Result<{ added: number; already: number; matched: number; skipped: number }>> {
  const settings = await settingsOf(agencyId);
  if (!settings) return { ok: false, error: "Start tracking rent first." };
  const read = readStatement(text);
  if ("error" in read) return { ok: false, error: read.error };
  if (period.from > period.to || period.to > londonDay()) return { ok: false, error: "Enter the first and last day the statement covers, today or earlier." };
  if (read.from < period.from || read.to > period.to) return { ok: false, error: `That file has payments from ${dayLabel(read.from)} to ${dayLabel(read.to)}, which doesn't fit the days you entered.` };
  const old = "accountId" in into ? await prisma.bankAccount.findFirst({ where: { id: into.accountId, agencyId, linkId: null } }) : null;
  if ("accountId" in into && !old) return { ok: false, error: "Choose the account it's for." };
  const checked = day(old?.checkedTo ?? null);
  // A gap could hide a payment, and make a tenant look late who isn't.
  if (checked && period.from > addDays(checked, 1)) return { ok: false, error: `The last statement ended on ${dayLabel(checked)}. Download one that starts by ${dayLabel(addDays(checked, 1))}, so no payment is missed.` };
  if (!checked && period.from > day(settings.trackFrom)!) return { ok: false, error: `Rent is tracked from ${dayLabel(day(settings.trackFrom)!)}, so the first statement has to start by then.` };
  const account = old ?? (await prisma.bankAccount.create({ data: { agencyId, name: ("name" in into ? into.name.trim().slice(0, 80) : "") || "Rent account" } }));
  const wanted = read.payments.filter((p) => p.on >= readFrom(settings.trackFrom));
  const added = await keepPayments(agencyId, account.id, wanted);
  // Only whole days count as read: more can still arrive today.
  const whole = period.to < londonDay() ? period.to : addDays(londonDay(), -1);
  if (!checked || whole > checked) await prisma.bankAccount.update({ where: { id: account.id }, data: { checkedTo: toDate(whole), followed: true } });
  const matched = await refreshPayments(agencyId);
  return { ok: true, added, already: wanted.length - added, matched, skipped: read.skipped };
}

const EVERY_MS = 4 * 3_600_000;

/** The background run: agencies not looked at for a few hours, longest first. */
export async function tickPayments(now = new Date(), max = 1, keepGoing: () => boolean = () => true): Promise<number> {
  let done = 0;
  while (done < max && keepGoing()) {
    const next = await prisma.paymentSettings.findFirst({ where: { OR: [{ checkedAt: null }, { checkedAt: { lt: new Date(now.getTime() - EVERY_MS) } }] }, orderBy: { checkedAt: { sort: "asc", nulls: "first" } } });
    if (!next) break;
    // Claiming it first means two requests don't do the same agency at once.
    const { count } = await prisma.paymentSettings.updateMany({ where: { agencyId: next.agencyId, checkedAt: next.checkedAt }, data: { checkedAt: now } });
    if (!count) continue;
    try {
      await readBanks(next.agencyId);
      await sendAutomatic(next.agencyId);
    } catch (error) {
      console.error("payments run failed", next.agencyId, error);
    }
    done++;
  }
  return done;
}
