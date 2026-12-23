import type { Tool } from "@/lib/ai";
import { saveApplicant } from "@/lib/applicants";
import { prisma } from "@/lib/db";
import { saveContact } from "@/lib/directory/contacts";
import { CONTACT_KINDS } from "@/lib/directory/kinds";
import { mayMarketTo, NOT_AGREED } from "@/lib/directory/marketing";
import { directory, searchPeople } from "@/lib/directory/people";
import { displayPhone } from "@/lib/integrations/phone";
import { slotLabel } from "@/lib/linkbot/campaign";
import { couldSuit, interestedIn, setOnListing } from "@/lib/listing-applicants";
import { matches, money } from "@/lib/matching";
import { PARTNER_KINDS, partnerTrade } from "@/lib/partners";
import { archivePartner, savePartner } from "@/lib/partners-store";
import { callPerson, textPerson, type From } from "@/lib/push/push";
import { bool, id, int, oneOf, optional, shape, str } from "@/lib/schema";

import { asValues, details, done, from, over, refused, type Actor, type Change, type OfficeCtx } from "../action";
import { addressOf, applicantName, at, partnerName, whoLine, whoTo } from "./common";

// Applicants, partners, and texting and calling anyone.

const sender = (u: Actor): From | undefined => (u.id ? { id: u.id, firstName: u.firstName } : undefined);
const markets = ["SALE", "LET"] as const;
const partnerKinds = Object.keys(PARTNER_KINDS) as [string, ...string[]];

const applicantFields = {
  phone: optional(str("UK mobile", 30)),
  email: optional(str("Email address", 120)),
  minBedrooms: optional(int("At least this many bedrooms", 0, 20)),
  areas: optional(str("Areas they want, comma separated", 300)),
  notes: optional(str("Notes", 1000)),
};
const partnerFields = {
  trade: optional(str("What they do, e.g. Gas engineer", 80)),
  contact: optional(str("Who to ask for", 120)),
  phone: optional(str("UK phone number", 30)),
  email: optional(str("Email address", 120)),
  website: optional(str("Website, with https://", 300)),
  areas: optional(str("Areas they cover, comma separated", 300)),
  notes: optional(str("Notes", 2000)),
};

const contactKinds = Object.keys(CONTACT_KINDS) as [string, ...string[]];
const contactFields = {
  phone: optional(str("UK phone number", 30)),
  email: optional(str("Email address", 120)),
  notes: optional(str("Notes: only facts the agency needs", 2000)),
};

export const peopleReads: Record<string, Tool<OfficeCtx>> = {
  applicant: {
    description: "One applicant: contact details, what they want, their viewings and the available properties that match them.",
    input: shape({ applicantId: id("Applicant id") }),
    run: async ({ applicantId }, ctx) => {
      const a = await prisma.applicant.findFirst({ where: { id: String(applicantId), agencyId: ctx.agencyId }, include: { viewings: { include: { property: true }, orderBy: { startAt: "desc" }, take: 10 } } });
      if (!a) return { error: "Not found" };
      const props = await prisma.property.findMany({ where: { agencyId: ctx.agencyId, status: "AVAILABLE", market: a.market } });
      const suit = props.filter((p) => matches(p, [a]).length > 0);
      return {
        name: `${a.firstName} ${a.lastName}`,
        phone: a.phone && displayPhone(a.phone),
        email: a.email,
        status: a.status,
        stage: a.offerStage,
        optedOutOfTexts: !!a.smsOptOutAt,
        notes: a.notes,
        wants: `${a.market === "SALE" ? "buy" : "rent"}, ${a.minBedrooms}+ beds, up to ${money(a.maxPrice, a.market)}, ${a.areas.join(", ") || "anywhere"}`,
        viewings: a.viewings.map((v) => ({ viewingId: v.id, when: slotLabel(v.startAt), address: v.property.address, status: v.status, interest: v.interest, feedback: v.feedback })),
        matchingProperties: suit.slice(0, 15).map((p) => ({ propertyId: p.id, address: p.address, price: money(p.price, p.market) })),
      };
    },
  },
  applicants: {
    description: "The agency's applicants: everyone, or those looking to buy or rent, most recently in touch first.",
    input: shape({ market: optional(oneOf(markets, "To buy (SALE) or rent (LET)")), status: optional(oneOf(["ACTIVE", "PAUSED", "ARCHIVED"] as const, "Default ACTIVE")) }),
    run: async ({ market, status }, ctx) => {
      const where = { agencyId: ctx.agencyId, status: String(status ?? "ACTIVE"), ...(market ? { market: String(market) } : {}) };
      const [total, rows] = await Promise.all([prisma.applicant.count({ where }), prisma.applicant.findMany({ where, orderBy: { updatedAt: "desc" }, take: 40 })]);
      return { total, showing: rows.length, applicants: rows.map((a) => ({ applicantId: a.id, name: `${a.firstName} ${a.lastName}`, wants: `${a.market === "SALE" ? "buy" : "rent"}, ${a.minBedrooms}+ beds, up to ${money(a.maxPrice, a.market)}, ${a.areas.join(", ") || "anywhere"}`, stage: a.offerStage })) };
    },
  },
  listing_applicants: {
    description: "Who's interested in one listing and how far along they are, keenest first, and the other active applicants it would suit.",
    input: shape({ propertyId: id("Property id") }),
    run: async ({ propertyId }, ctx) => {
      const p = await prisma.property.findFirst({ where: { id: String(propertyId), agencyId: ctx.agencyId } });
      if (!p) return { error: "Not found" };
      const [on, active] = await Promise.all([interestedIn(ctx.agencyId, [p.id]).then((m) => m.get(p.id)!), prisma.applicant.findMany({ where: { agencyId: ctx.agencyId, status: "ACTIVE", market: p.market } })]);
      const suit = couldSuit(p, active, on);
      return {
        listing: p.address,
        interested: on.length,
        applicants: on.slice(0, 40).map((i) => ({ ...(i.applicantId ? { applicantId: i.applicantId } : { notAnApplicantYet: true, ...(i.enquiryId ? { enquiryId: i.enquiryId } : {}) }), name: i.name, how: i.how, wants: i.wants })),
        couldAlsoSuit: suit.slice(0, 15).map((a) => ({ applicantId: a.id, name: `${a.firstName} ${a.lastName}` })),
      };
    },
  },
  partners: {
    description: "The outside people and firms the agency works with: contractors, solicitors and so on.",
    input: shape({ kind: optional(oneOf(partnerKinds, "Only this kind")) }),
    run: async ({ kind }, ctx) => (await prisma.partner.findMany({ where: { agencyId: ctx.agencyId, archivedAt: null, ...(kind ? { kind: String(kind) } : {}) }, orderBy: { name: "asc" }, take: 60 })).map((p) => ({ partnerId: p.id, person: `partner:${p.id}`, name: p.name, does: partnerTrade(p), contact: p.contact, phone: p.phone && displayPhone(p.phone), email: p.email, areas: p.areas, notes: p.notes })),
  },
  directory: {
    description: "Search the Directory: everyone outside Teamline the agency holds details for, with what they are to it (enquirer, applicant, tenant, landlord, partner) and whether they've asked for no texts.",
    input: shape({ query: str("Part of a name, phone number, email or role, e.g. 'landlord'", 80) }),
    run: async ({ query }, ctx) => {
      const found = searchPeople(await directory(ctx.agencyId), String(query));
      return { total: found.length, people: found.slice(0, 30).map((p) => ({ person: p.key.replace("-", ":"), ...(p.held.some((h) => h.type === "contact") ? { contactId: p.held.find((h) => h.type === "contact")!.id } : {}), name: p.name || "No name yet", is: p.held.map((h) => h.role), phone: p.phone && displayPhone(p.phone), email: p.email, agreedToMarketingTexts: !!p.marketing, ...(p.stopped ? { askedForNoTexts: true } : {}) })) };
    },
  },
  teamline: {
    description: "Teamline, the agency's own staff: who they are, their ids and whether they can be texted.",
    input: shape({}),
    run: async (_i, ctx) => (await prisma.user.findMany({ where: { agencyId: ctx.agencyId }, orderBy: { firstName: "asc" } })).map((u) => ({ userId: u.id, ...(u.deactivatedAt ? { signInStopped: true } : {}), person: `user:${u.id}`, name: `${u.firstName} ${u.lastName}`, role: u.role.toLowerCase(), email: u.email, hasMobile: !!u.mobile })),
  },
  messages: {
    description: "The texts and calls Swarmp Push has had with one person, latest last.",
    input: shape({ person: str("Their `person` from find, or a UK phone number", 80) }),
    run: async ({ person }, ctx) => {
      const p = await whoTo(ctx.agencyId, person);
      if (!p) return { error: "Not found" };
      const theirs = p.kind === "team" ? { userId: p.id } : p.kind === "applicant" ? { applicantId: p.id } : { phone: p.phone ?? "none", applicantId: null, userId: null };
      const [texts, calls] = await Promise.all([
        prisma.smsMessage.findMany({ where: { agencyId: ctx.agencyId, ...theirs }, orderBy: { createdAt: "desc" }, take: 30 }),
        prisma.pushCall.findMany({ where: { agencyId: ctx.agencyId, ...theirs }, orderBy: { createdAt: "desc" }, take: 10 }),
      ]);
      return {
        with: p.name,
        texts: texts.reverse().map((t) => ({ when: at(t.createdAt), from: t.direction === "IN" ? "them" : "us", said: t.body, ...(t.status === "FAILED" ? { failed: true } : {}) })),
        calls: calls.reverse().map((c) => ({ when: at(c.createdAt), message: c.message, status: c.status, reply: c.reply })),
      };
    },
  },
};

export const peopleChanges: Record<string, Change> = {
  text_person: {
    description: "Text one person from the agency, in the office's words: someone in Teamline, anyone in the Directory or a UK mobile number.",
    input: shape({ person: str("Their `person` from find, or a UK mobile number the office gave", 80), message: str("The text", 400), marketing: bool("True if it promotes a home or the agency's services, such as a new listing or a free valuation. False for something they're already dealing with the agency about, such as their viewing, tenancy, rent or repair") }),
    describe: async ({ person, message, marketing }, ctx) => {
      const p = await whoTo(ctx.agencyId, person);
      return p ? `text ${whoLine(p)}${marketing && p.kind !== "team" ? " marketing" : ""}: "${String(message)}"` : null;
    },
    run: async ({ person, message, marketing }, ctx) => {
      const p = await whoTo(ctx.agencyId, person);
      if (!p) return refused("They weren't found.");
      if (marketing && p.kind !== "team" && !(await mayMarketTo(ctx.agencyId, p.directory))) return refused(`Not sent: ${p.name} ${NOT_AGREED}.`);
      const r = await textPerson(ctx.agencyId, p, String(message), sender(ctx.user));
      return r.sent ? done("Sent.", undefined, `/push/texts/${encodeURIComponent(p.key)}`) : refused(`Not sent: ${r.reason}.`);
    },
  },
  call_person: {
    description: "Ring one person and read them a message out loud, then take their answer: someone in Teamline, anyone in the Directory or a UK phone number. Only when the office asks for a call; not for marketing.",
    input: shape({ person: str("Their `person` from find, or a UK phone number the office gave", 80), message: str("What to say, as a spoken sentence or two", 400), marketing: bool("True if it promotes a home or the agency's services, such as a new listing or a free valuation. False for something they're already dealing with the agency about, such as their viewing, tenancy, rent or repair") }),
    describe: async ({ person, message, marketing }, ctx) => {
      const p = await whoTo(ctx.agencyId, person);
      return p ? `ring ${whoLine(p)}${marketing && p.kind !== "team" ? " with marketing" : ""} and say: "${String(message)}"` : null;
    },
    run: async ({ person, message, marketing }, ctx) => {
      const p = await whoTo(ctx.agencyId, person);
      if (!p) return refused("They weren't found.");
      if (marketing && p.kind !== "team") return refused("Not rung: Swarmp Push doesn't ring people with marketing.");
      const r = await callPerson(ctx.agencyId, p, String(message), sender(ctx.user));
      return r.ok ? done(`Ringing ${p.name} now. What they say will be in Swarmp Push.`, r.callId, `/push/texts/${encodeURIComponent(p.key)}`) : refused(`Not rung: ${r.reason}.`);
    },
  },
  add_applicant: {
    description: "Add someone as an applicant for a listing. They need a mobile or an email. Give the listing's propertyId, or the enquiryId of an enquiry in Reception that's about it.",
    input: shape({ firstName: str("First name", 60), lastName: str("Last name", 60), market: oneOf(markets, "To buy (SALE) or rent (LET)"), maxPrice: int("Most they'll pay in pounds: the price, or the monthly rent", 1, 100_000_000), ...applicantFields, propertyId: optional(id("The listing they're interested in. Ask if you don't know")), enquiryId: optional(id("The enquiry they came from")) }),
    logged: true,
    describe: async (i, ctx) => {
      const about = i.propertyId ?? (i.enquiryId ? (await prisma.enquiry.findFirst({ where: { id: String(i.enquiryId), agencyId: ctx.agencyId }, select: { propertyId: true } }))?.propertyId : null);
      const listing = await addressOf(ctx.agencyId, about);
      return listing && `add ${i.firstName} ${i.lastName} as an applicant for ${listing}, looking to ${i.market === "SALE" ? "buy" : "rent"} (${details(i, ["firstName", "lastName", "market"])})`;
    },
    run: async ({ propertyId, ...i }, ctx) => from(await saveApplicant(ctx.user, { minBedrooms: "0", ...asValues(i), ...(propertyId ? { listingId: String(propertyId) } : {}) }), `Added ${i.firstName} ${i.lastName}.`, (x) => `/applicants/${x}`),
  },
  update_applicant: {
    description: "Change an applicant's details or what they're looking for. Give only what changes.",
    input: shape({ applicantId: id("Applicant id"), firstName: optional(str("First name", 60)), lastName: optional(str("Last name", 60)), market: optional(oneOf(markets, "To buy (SALE) or rent (LET)")), maxPrice: optional(int("Most they'll pay in pounds", 1, 100_000_000)), ...applicantFields }),
    logged: true,
    describe: async (i, ctx) => {
      const who = await applicantName(ctx.agencyId, i.applicantId);
      return who && `change ${who}'s details (${details(i)})`;
    },
    run: async ({ applicantId, ...i }, ctx) => {
      const a = await prisma.applicant.findFirst({ where: { id: String(applicantId), agencyId: ctx.agencyId } });
      if (!a) return refused("That applicant isn't there any more.");
      const now = { recordId: a.id, firstName: a.firstName, lastName: a.lastName, phone: a.phone ?? "", email: a.email ?? "", market: a.market, minBedrooms: String(a.minBedrooms), maxPrice: String(a.maxPrice), areas: a.areas.join(", "), notes: a.notes };
      return from(await saveApplicant(ctx.user, over(now, i)), "Changed.", (x) => `/applicants/${x}`);
    },
  },
  set_applicant_status: {
    description: "Pause, archive or reactivate an applicant.",
    input: shape({ applicantId: id("Applicant id"), status: oneOf(["ACTIVE", "PAUSED", "ARCHIVED"] as const, "New status") }),
    describe: async (i, ctx) => {
      const who = await applicantName(ctx.agencyId, i.applicantId);
      return who && `make ${who} ${String(i.status).toLowerCase()}`;
    },
    run: async (i, ctx) => {
      const r = await prisma.applicant.updateMany({ where: { id: String(i.applicantId), agencyId: ctx.agencyId }, data: { status: String(i.status) } });
      return r.count ? done("Done.") : refused("That applicant isn't there any more.");
    },
  },
  set_applicant_on_listing: {
    description: "Put an applicant on a listing they're interested in, or take off one the office put there. Enquiring, viewing or offering puts them on by itself.",
    input: shape({ propertyId: id("Property id"), applicantId: id("Applicant id"), on: bool("True to put them on, false to take them off") }),
    logged: true,
    describe: async (i, ctx) => {
      const [who, where] = await Promise.all([applicantName(ctx.agencyId, i.applicantId), addressOf(ctx.agencyId, i.propertyId)]);
      return who && where && `${i.on ? "put" : "take"} ${who} ${i.on ? "on" : "off"} the listing at ${where}`;
    },
    run: async (i, ctx) => from(await setOnListing(ctx.user, String(i.propertyId), String(i.applicantId), !!i.on), "Done.", (x) => `/listings/${x}/applicants`),
  },
  add_contact: {
    description: "Add someone to the Directory who isn't an applicant, tenant, landlord or partner, such as an enquirer or a neighbour. They need a phone number or an email. Marketing permission can only be recorded on their page.",
    input: shape({ name: str("Their name", 120), kind: optional(oneOf(contactKinds, "What they are to the agency. owner means they might let or sell")), source: str("Where the agency got their details, e.g. 'They rang the office'", 120), ...contactFields }),
    logged: true,
    describe: async (i) => `add ${i.name} to the Directory (${details(i, ["name"])})`,
    run: async (i, ctx) => from(await saveContact(ctx.user, asValues(i)), `Added ${i.name} to the Directory.`, (x) => `/directory/contact-${x}`),
  },
  update_contact: {
    description: "Correct the details of someone in the Directory who has a contactId. Give only what changes.",
    input: shape({ contactId: id("contactId from directory"), name: optional(str("Name", 120)), kind: optional(oneOf(contactKinds, "What they are to the agency")), ...contactFields }),
    logged: true,
    describe: async (i, ctx) => {
      const c = await prisma.contact.findFirst({ where: { id: String(i.contactId), agencyId: ctx.agencyId } });
      return c && `change ${c.name || (c.phone ? displayPhone(c.phone) : c.email)}'s details (${details(i)})`;
    },
    run: async ({ contactId, ...i }, ctx) => {
      const c = await prisma.contact.findFirst({ where: { id: String(contactId), agencyId: ctx.agencyId } });
      if (!c) return refused("They aren't in the Directory any more.");
      const now = { recordId: c.id, name: c.name, kind: c.kind, phone: c.phone ?? "", email: c.email ?? "", source: c.source, notes: c.notes };
      return from(await saveContact(ctx.user, over(now, i)), "Changed.", (x) => `/directory/contact-${x}`);
    },
  },
  add_partner: {
    description: "Add an outside person or firm the agency works with, such as a contractor.",
    input: shape({ name: str("The firm, or the person if they work alone", 120), kind: oneOf(partnerKinds, "What kind"), ...partnerFields }),
    logged: true,
    describe: async (i) => `add ${i.name} to Partners (${details(i, ["name"])})`,
    run: async (i, ctx) => from(await savePartner(ctx.user, asValues(i)), `Added ${i.name}.`, (x) => `/partners/${x}`),
  },
  update_partner: {
    description: "Change a partner's details. Give only what changes.",
    input: shape({ partnerId: id("Partner id"), name: optional(str("Name", 120)), kind: optional(oneOf(partnerKinds, "What kind")), ...partnerFields }),
    logged: true,
    describe: async (i, ctx) => {
      const who = await partnerName(ctx.agencyId, i.partnerId);
      return who && `change ${who}'s details (${details(i)})`;
    },
    run: async ({ partnerId, ...i }, ctx) => {
      const p = await prisma.partner.findFirst({ where: { id: String(partnerId), agencyId: ctx.agencyId } });
      if (!p) return refused("That partner isn't there any more.");
      const now = { recordId: p.id, name: p.name, kind: p.kind, trade: p.trade, contact: p.contact, phone: p.phone ?? "", email: p.email ?? "", website: p.website ?? "", areas: p.areas.join(", "), notes: p.notes };
      return from(await savePartner(ctx.user, over(now, i)), "Changed.", (x) => `/partners/${x}`);
    },
  },
  archive_partner: {
    description: "Stop using a partner, or start using them again. Their history is kept.",
    input: shape({ partnerId: id("Partner id"), stop: bool("True to stop using them, false to start again") }),
    logged: true,
    describe: async (i, ctx) => {
      const who = await partnerName(ctx.agencyId, i.partnerId);
      return who && `${i.stop ? "stop" : "start"} using ${who}`;
    },
    run: async (i, ctx) => from(await archivePartner(ctx.user, String(i.partnerId), !!i.stop), "Done.", (x) => `/partners/${x}`),
  },
};
