import { prisma } from "@/lib/db";
import { addStatement } from "@/lib/payments/bank";
import { giveToTeam, receiveEnquiry } from "@/lib/reception/enquiries";
import { chatsFor, fullName, messageColleague, sendMessage } from "@/lib/teamline/chat";
import { sendToInbox } from "@/lib/teamline/inbox";
import { addDays, londonDay, londonTime } from "@/lib/time";

// Made-up examples of everything in Tenurage, for the demo (lib/demo) and for
// local development and CI (prisma/seed.ts). Nobody here is real: the phone
// numbers are ones Ofcom keeps for drama (07700 900xxx), and the dates count from today.

type Person = { id: string; agencyId: string; firstName: string; lastName: string };

const pad = (n: number) => String(n).padStart(2, "0");
/** That many days from today, at this time in London. */
const at = (days: number, hour: number, minute = 0) => new Date(londonTime(addDays(londonDay(), days), `${pad(hour)}:00`)!.getTime() + minute * 60_000);

/** Fills an empty agency. `alex` is whoever is looking at it, and `sam` a colleague. `number` is what Swarmp Push says it texts from. */
export async function fillExamples(agencyId: string, alex: Person, sam: Person, opts: { number?: string } = {}): Promise<void> {
  const me = fullName(alex);
  const { name: agencyName } = await prisma.agency.findUniqueOrThrow({ where: { id: agencyId }, select: { name: true } });
  // A viewing this evening, or tomorrow's when it's already late.
  const evening = at(0, 17) > new Date() ? 0 : 1;

  const props = [
    { market: "LET", address: "14 Cotham Grove, Bristol", postcode: "BS6 6AL", kind: "flat", bedrooms: 2, price: 1450, summary: "Second-floor flat with a bay-fronted lounge.", features: ["Gas central heating", "Bike store", "Unfurnished"] },
    { market: "LET", address: "3 Ashley Hill, Bristol", postcode: "BS7 9LE", kind: "house", bedrooms: 3, price: 1850, summary: "Terraced house with a south-facing garden.", features: ["Garden", "Two reception rooms"] },
    { market: "SALE", address: "22 Gloucester Road, Bristol", postcode: "BS7 8AE", kind: "flat", bedrooms: 1, price: 235000, summary: "", features: [] },
    { market: "LET", address: "9 Whiteladies Road, Bristol", postcode: "BS8 1PB", kind: "flat", bedrooms: 1, price: 1100, summary: "Studio-style one bed above shops.", features: ["Furnished"], status: "LET_AGREED" },
    { market: "LET", address: "31 Egerton Road, Bristol", postcode: "BS7 8HP", kind: "house", bedrooms: 3, price: 1795, summary: "Family house with a garden, two minutes from the park.", features: ["Garden", "Driveway", "Unfurnished"] },
  ];
  const created = [];
  for (const p of props) created.push(await prisma.property.create({ data: { agencyId, ...p } }));

  const applicants = [
    { firstName: "Jordan", lastName: "Reid", phone: "+447700900101", market: "LET", minBedrooms: 2, maxPrice: 1600, areas: ["BS6", "BS7"], marketingAt: new Date(), marketingHow: "Ticked the box for texts when registering" },
    { firstName: "Priya", lastName: "Shah", phone: "+447700900102", market: "LET", minBedrooms: 2, maxPrice: 2000, areas: ["Bristol"], marketingAt: new Date(), marketingHow: "Ticked the box for texts when registering" },
    { firstName: "Tom", lastName: "Hughes", phone: "+447700900103", market: "LET", minBedrooms: 3, maxPrice: 1900, areas: ["BS7"] },
    { firstName: "Ellie", lastName: "Watts", phone: null, market: "LET", minBedrooms: 1, maxPrice: 1500, areas: ["BS6"] },
    { firstName: "Amelia", lastName: "Stone", phone: "+447700900107", market: "LET", minBedrooms: 2, maxPrice: 1550, areas: ["BS6"], marketingAt: new Date(), marketingHow: "Ticked the box for texts when registering" },
    { firstName: "Leo", lastName: "Hart", phone: "+447700900108", market: "LET", minBedrooms: 2, maxPrice: 1700, areas: ["Bristol"], marketingAt: new Date(), marketingHow: "Said yes on the phone" },
    { firstName: "Marcus", lastName: "Bell", phone: "+447700900105", market: "SALE", minBedrooms: 1, maxPrice: 260000, areas: ["BS7"], marketingAt: new Date(), marketingHow: "Ticked the box for texts when registering" },
  ];
  const apps = [];
  for (const a of applicants) apps.push(await prisma.applicant.create({ data: { agencyId, ...a } }));

  const [cotham, ashley, , , egerton] = created;
  for (const [day, h, m] of [[1, 17, 30], [1, 17, 50], [2, 12, 0]] as const) {
    await prisma.viewing.create({ data: { agencyId, propertyId: cotham!.id, startAt: at(day, h, m), endAt: at(day, h, m + 15) } });
  }
  await prisma.viewing.create({ data: { agencyId, propertyId: egerton!.id, applicantId: apps[2]!.id, status: "BOOKED", bookedVia: "office", bookedAt: at(-1, 10), startAt: at(evening, 18), endAt: at(evening, 18, 20) } });
  await prisma.viewing.create({ data: { agencyId, propertyId: ashley!.id, applicantId: apps[1]!.id, status: "DONE", startAt: at(-2, 11), endAt: at(-2, 11, 20), bookedVia: "linkbot", bookedAt: at(-4, 10, 6), feedbackAskedAt: at(-2, 13), interest: 5, feedback: "Loved the garden, would like to apply." } });

  // Compliance: one overdue, one coming up, one below E, some in date, and gaps.
  const [, , , whiteladies] = created;
  const on = (days: number) => new Date(`${addDays(londonDay(), days)}T00:00:00Z`);
  await prisma.property.update({ where: { id: ashley!.id }, data: { status: "LET", region: "west-midlands" } });
  await prisma.complianceRecord.createMany({
    data: [
      { propertyId: cotham!.id, kind: "gas", issuedOn: on(-377), expiresOn: on(-12), reference: "GS-1041" },
      { propertyId: cotham!.id, kind: "electrical", issuedOn: on(-400), expiresOn: on(1426), reference: "EICR-220" },
      { propertyId: cotham!.id, kind: "epc", issuedOn: on(-900), expiresOn: on(2752), rating: "C" },
      { propertyId: ashley!.id, kind: "gas", issuedOn: on(-700), expiresOn: on(-335), reference: "GS-0877" },
      { propertyId: ashley!.id, kind: "gas", issuedOn: on(-340), expiresOn: on(30), reference: "GS-1102" },
      { propertyId: ashley!.id, kind: "epc", issuedOn: on(-2000), expiresOn: on(1652), rating: "F" },
      { propertyId: ashley!.id, kind: "alarms", issuedOn: on(-60) },
      { propertyId: whiteladies!.id, kind: "gas", notNeeded: true, notes: "All electric, no gas supply." },
      { propertyId: null, kind: "redress", issuedOn: on(-320), expiresOn: on(45) },
    ].map((r) => ({ agencyId, ...r })),
  });

  const partners = [];
  for (const p of [
    { name: "Harbour Heating", kind: "contractor", trade: "Gas engineer", contact: "Rosa Lind", phone: "+447700900301", email: "rosa@harbour.example", areas: ["BS6", "BS7", "BS8"], notes: "Call-out £60. Weekends for emergencies only." },
    { name: "Bright Spark Electrical", kind: "contractor", trade: "Electrician", contact: "Imran Aziz", phone: "+447700900302" },
    { name: "Fenwick & Rowe", kind: "solicitor", trade: "Landlords' solicitor", contact: "Grace Fenwick", phone: "+441174960101", email: "grace@fenwickrowe.example" },
    { name: "CheckRight", kind: "referencing", email: "refs@checkright.example" },
    { name: "Clear Inventories", kind: "inventory", contact: "Joe Marsh", phone: "+447700900304", areas: ["Bristol"] },
    { name: "Old Town Plumbing", kind: "contractor", trade: "Plumber", archivedAt: new Date() },
  ]) partners.push(await prisma.partner.create({ data: { agencyId, ...p } }));
  const day = (n: number) => addDays(londonDay(), n);
  await prisma.calendarEvent.createMany({
    data: [
      { title: "Boiler check", startAt: londonTime(day(1), "09:30")!, endAt: londonTime(day(1), "10:30")!, propertyId: cotham!.id, partnerId: partners[0]!.id },
      { title: "Valuation in Redland", startAt: londonTime(day(2), "14:00")!, endAt: londonTime(day(2), "14:45")!, userId: sam.id },
      { title: "Move-in day", startAt: londonTime(day(5))!, endAt: londonTime(day(6))!, allDay: true, propertyId: whiteladies!.id },
    ].map((e) => ({ agencyId, ...e })),
  });

  // Swarmp Push: a round of invitations that worked, and what was said.
  const bot = await prisma.linkbot.create({ data: { agencyId, ...(opts.number ? { number: opts.number, numberStatus: "active" } : {}) } });
  const round = await prisma.viewingCampaign.create({ data: { agencyId, propertyId: ashley!.id, status: "DONE", outcome: "filled", wave: 1, invited: 2, startedById: alex.id, createdAt: at(-4, 10), endedAt: at(-4, 11) } });
  await prisma.viewingInvite.createMany({ data: [{ campaignId: round.id, applicantId: apps[1]!.id, code: "4821", status: "BOOKED", createdAt: at(-4, 10), answeredAt: at(-4, 10, 6) }, { campaignId: round.id, applicantId: apps[2]!.id, code: "3907", status: "CLOSED", createdAt: at(-4, 10) }] });
  const priya = { agencyId, applicantId: apps[1]!.id, phone: "+447700900102", line: bot.number };
  await prisma.smsMessage.createMany({
    data: [
      { direction: "OUT", status: "SENT", code: "4821", createdAt: at(-4, 10), body: `${agencyName}: 3 Ashley Hill, Bristol, 3 bed house, £1,850 pcm. Free to view at 11:00. Reply YES 4821 to book, or NO.` },
      { direction: "IN", status: "RECEIVED", createdAt: at(-4, 10, 6), body: "Yes 4821" },
      { direction: "OUT", status: "SENT", createdAt: at(-4, 10, 7), body: "Booked: 11:00 at 3 Ashley Hill, Bristol. We'll text a reminder. Reply if you can't make it." },
      { direction: "OUT", status: "SENT", createdAt: at(-2, 13), body: `${agencyName}: how was the viewing at 3 Ashley Hill, Bristol? Reply 1 (not for me) to 5 (I'd like to make an offer), and any thoughts.` },
      { direction: "IN", status: "RECEIVED", createdAt: at(-2, 13, 25), body: "5 Loved the garden, would like to apply." },
      { direction: "OUT", status: "SENT", createdAt: at(-2, 13, 26), body: "Thank you! Someone from the office will be in touch about next steps." },
    ].map((m) => ({ ...priya, ...m })),
  });

  for (const e of [
    { source: "text" as const, phone: "+447700900201", message: "Hi, is 14 Cotham Grove still available? Could I see it on Saturday?" },
    { source: "phone" as const, name: "Helen Cross", phone: "+447700900202", message: "Thinking of letting my house in Redland, would like a valuation." },
    { source: "email" as const, name: "Dan Okafor", email: "dan@example.com", message: "Looking for a 3 bed house to rent in BS7, up to £1,900 a month." },
    { source: "text" as const, phone: "+447700900203", message: "No heating or hot water since last night, please can someone ring me" },
    { source: "linkbot" as const, phone: "+447700900105", applicantId: apps[6]!.id, message: "I'd like to offer £228,000 for the flat", kind: "offer" as const },
  ]) await receiveEnquiry(agencyId, e);

  // Directory: someone who agreed to marketing, and someone nobody has heard from for over a year.
  await prisma.contact.createMany({
    data: [
      { name: "Ruth Adeyemi", kind: "owner", phone: "+447700900211", email: "ruth@example.com", source: "Valuation form on our website", notes: "Has a two bed flat in Clifton. Might let it in the spring.", marketingAt: at(-20, 10), marketingHow: "Ticked the box for texts and emails on the form" },
      { name: "Colin Marsh", kind: "enquiry", phone: "+447700900212", source: "Walk-in", checkedAt: at(-430, 11), createdAt: at(-430, 11) },
    ].map((c) => ({ agencyId, ...c })),
  });

  // Maintenance: an emergency nobody has, a booked visit, one to follow up, and one finished.
  const plumber = partners[0]!;
  const enquiry = await prisma.enquiry.findFirst({ where: { agencyId, kind: "repair" } });
  for (const r of [
    { propertyId: ashley!.id, title: "No heating or hot water", urgency: "EMERGENCY", reporterPhone: "+447700900203", enquiryId: enquiry?.id, createdAt: at(0, 8), note: "Logged from Reception." },
    { propertyId: ashley!.id, title: "Kitchen tap drips", urgency: "ROUTINE", partnerId: plumber.id, visitAt: at(2, 10), createdAt: at(-6, 9), note: `Given to ${plumber.name}.` },
    { propertyId: whiteladies!.id, title: "Extractor fan stopped", urgency: "URGENT", partnerId: plumber.id, visitAt: at(-1, 14), createdAt: at(-9, 9), note: `Given to ${plumber.name}.` },
    { propertyId: cotham!.id, title: "Loose stair carpet", urgency: "URGENT", status: "DONE", doneAt: at(-12, 15), costPence: 8500, createdAt: at(-16, 9), note: "Fixed. Cost £85." },
  ]) {
    const { note, ...data } = r;
    await prisma.repair.create({ data: { agencyId, ...data, notes: { create: { body: note, byName: me, createdAt: data.createdAt } } } });
  }

  // Assets: a home with most of its things recorded, one with a gap to fill, and the insurance to set beside them.
  const seen = { priceSource: "search", priceShop: "Example Shop", priceUrl: "https://shop.example/product", priceCheckedAt: at(-9, 11) };
  const boiler = await prisma.asset.create({ data: { agencyId, propertyId: ashley!.id, name: "Combi boiler", category: "system", fixed: true, room: "Kitchen", brand: "Example Heating", model: "Compact 30", serial: "EH30-114872", condition: "Good", boughtOn: on(-1500), serviceDueOn: on(30), warrantyUntil: on(326), lifeYears: 12, lifeFrom: me, details: "30 kW, runs on mains gas. The maker asks for a service every year to keep the guarantee.", pricePence: 124900, priceTitle: "Example Heating Compact 30 combi boiler", ...seen, notes: { create: { body: "Recorded.", byName: me } } } });
  await prisma.repair.updateMany({ where: { agencyId, title: "No heating or hot water" }, data: { assetId: boiler.id } });
  for (const a of [
    { name: "Washing machine", category: "appliance", room: "Kitchen", brand: "Example Home", model: "WM700", serial: "7730021", condition: "Good", boughtOn: on(-900), warrantyUntil: on(-170), pricePence: 34999, priceTitle: "Example Home WM700 7kg washing machine", ...seen },
    { name: "Electric oven", category: "appliance", fixed: true, room: "Kitchen", brand: "Example Home", condition: "Worn door seal", boughtOn: on(-2900), pricePence: 27900, priceTitle: "Example Home built-in oven", ...seen },
    { name: "Fridge freezer", category: "appliance", room: "Kitchen", boughtOn: on(-300), warrantyUntil: on(65) },
    { name: "Wool carpet", category: "soft", room: "Living room", condition: "Small stain by the door", boughtOn: on(-1100), pricePence: 82000, priceSource: "receipt" },
    { name: "Curtains", category: "soft", room: "Living room", quantity: 2, boughtOn: on(-1100), pricePence: 9500, priceSource: "typed" },
    { name: "Double bed and mattress", category: "furniture", room: "Bedroom 1", condition: "Good", boughtOn: on(-500), pricePence: 59900, ...seen, priceTitle: "Double bed with pocket sprung mattress" },
  ]) await prisma.asset.create({ data: { agencyId, propertyId: ashley!.id, ...a, notes: { create: { body: "Recorded.", byName: me } } } });
  await prisma.asset.create({ data: { agencyId, propertyId: whiteladies!.id, name: "Extractor fan", category: "fixture", fixed: true, room: "Bathroom", notes: { create: { body: "Recorded.", byName: me } } } });
  await prisma.propertyCover.create({ data: { agencyId, propertyId: ashley!.id, insurer: "Example Mutual", policyNumber: "LL-204418", contentsPence: 150000, buildingsPence: 31000000, renewsOn: on(48) } });

  // Legals: a tenancy with everything done and a rent increase on its way, and one with gaps.
  await prisma.tenancy.create({ data: { agencyId, propertyId: ashley!.id, tenants: "Grace Lin and Owen Price", phone: "+447700900203", rent: 1850, startOn: on(-500), rightToRentOn: on(-510), termsOn: new Date("2026-05-12T00:00:00Z"), depositPence: 213400, depositOn: on(-505), protectedOn: on(-490), depositScheme: "DPS 88213", depositInfoOn: on(-490), notices: { create: { agencyId, kind: "RENT", newRent: 1925, servedOn: on(-20), effectiveOn: on(52) } } } });
  await prisma.tenancy.create({ data: { agencyId, propertyId: whiteladies!.id, tenants: "Noor Aziz", phone: "+447700900204", rent: 1100, startOn: on(9), rightToRentOn: on(-3), rightToRentUntil: on(400), depositPence: 126900, depositOn: on(-4) } });

  // Legals: a landlord with everything done, a couple who live abroad, and a seller whose agreement isn't signed.
  const landlord = (data: { name: string; kind?: string; contact?: string; companyNumber?: string; phone?: string; email?: string; address?: string; abroad?: boolean; identityOn?: Date }) => prisma.landlord.create({ data: { agencyId, ...data } });
  const cross = await landlord({ name: "Crosshill Homes Ltd", kind: "COMPANY", contact: "Imran Cole", companyNumber: "01234567", phone: "+447700900311", email: "imran@example.com", address: "Unit 4, Dock Road, Bristol BS1 6XN", identityOn: on(-400) });
  const [ada, luis] = [await landlord({ name: "Ada Fenwick", phone: "+447700900312", email: "ada@example.com", abroad: true, identityOn: on(-30) }), await landlord({ name: "Luis Fenwick", abroad: true })];
  const seller = await landlord({ name: "Peter Oduya", phone: "+447700900313", identityOn: on(-20) });
  const owns = (propertyId: string, data: object, owners: { landlordId: string; shareBp: number }[]) => prisma.ownership.create({ data: { agencyId, propertyId, ...data, owners: { create: owners } } });
  await owns(ashley!.id, { tenure: "FREEHOLD", titleNumber: "AV204418", provedOn: on(-400), lenderConsent: "NONE" }, [{ landlordId: cross.id, shareBp: 10_000 }]);
  await owns(whiteladies!.id, { tenure: "LEASEHOLD", held: "COMMON", titleNumber: "AV310977", provedOn: on(-28), leaseEndsOn: new Date("2112-06-23T00:00:00Z"), freeholder: "Clifton Estates", lenderConsent: "ASKED" }, [{ landlordId: ada.id, shareBp: 6000 }, { landlordId: luis.id, shareBp: 4000 }]);
  await owns(created[2]!.id, { tenure: "LEASEHOLD", provedOn: on(-18) }, [{ landlordId: seller.id, shareBp: 10_000 }]);
  await prisma.agreement.createMany({
    data: [
      { propertyId: ashley!.id, landlordId: cross.id, kind: "MANAGED", startOn: on(-510), signedOn: on(-512), noticeDays: 60, feeBp: 1440, repairLimitPence: 25000 },
      { propertyId: whiteladies!.id, landlordId: ada.id, kind: "RENT_COLLECTION", startOn: on(-6), signedOn: on(-6), signedAway: true, fixedUntil: on(359), noticeDays: 60, feeBp: 1200, feePence: 35000 },
      { propertyId: created[2]!.id, landlordId: seller.id, kind: "SOLE_AGENCY", startOn: on(-20), fixedUntil: on(50), noticeDays: 14, feeBp: 180 },
    ].map((a) => ({ agencyId, ...a })),
  });
  await prisma.legalMatter.create({ data: { agencyId, kind: "dispute", title: "Deposit dispute, last tenants", propertyId: ashley!.id, landlordId: cross.id, nextOn: on(6), nextWhat: "Send our evidence to the scheme", reference: "DPS 88107" } });

  // Payments: one tenancy paid, one late with a message waiting, and money nobody has matched.
  const clifton = await prisma.property.create({ data: { agencyId, market: "LET", status: "LET", address: "27 Clifton Vale, Bristol", postcode: "BS8 4PT", kind: "house", bedrooms: 3, price: 1600 } });
  await prisma.tenancy.create({ data: { agencyId, propertyId: clifton.id, tenants: "Marta Silva", phone: "+447700900205", rent: 1600, rentDay: Number(day(-5).slice(8)), startOn: on(-300) } });
  await owns(clifton.id, { tenure: "FREEHOLD", held: "COMMON", provedOn: on(-300) }, [{ landlordId: ada.id, shareBp: 6000 }, { landlordId: luis.id, shareBp: 4000 }]);
  await prisma.agreement.create({ data: { agencyId, propertyId: clifton.id, landlordId: ada.id, kind: "MANAGED", signedOn: on(-310), startOn: on(-310), noticeDays: 60, feeBp: 1200 } });
  await prisma.paymentSettings.create({ data: { agencyId, trackFrom: on(-32), checkedAt: new Date() } });
  const line = (n: number, text: string, amount: string) => `${day(n).split("-").reverse().join("/")},${text},${amount}`;
  const rentDays = [...Array(33).keys()].map((n) => -n).filter((n) => day(n).endsWith("-01"));
  await addStatement(agencyId, ["Date,Description,Amount", ...rentDays.map((n) => line(n, "LIN G ASHLEY HILL RENT", "1850.00")), line(-3, "R OKONKWO KEYS DEPOSIT", "75.00"), line(-2, "BRISTOL WATER", "-48.20")].join("\n"), { from: day(-32), to: day(0) }, { name: "Client account" });

  // Disposition: an offer to pass on, and a sale and a let under way.
  await prisma.deal.createMany({
    data: [
      { propertyId: cotham!.id, applicantId: apps[0]!.id, market: "LET", name: "Jordan Reid", phone: "+447700900101", amount: 1450, conditions: "Would like to move in mid January. One cat.", offeredOn: on(-1) },
      { propertyId: created[2]!.id, applicantId: apps[6]!.id, market: "SALE", name: "Marcus Bell", phone: "+447700900105", amount: 228000, conditions: "First-time buyer, mortgage agreed in principle.", stage: "ACCEPTED", offeredOn: on(-12), toldOn: on(-12), acceptedOn: on(-10), steps: { identity: londonDay(at(-10, 9)), funds: londonDay(at(-9, 9)), solicitors: londonDay(at(-5, 9)) } },
    ].map((d) => ({ agencyId, ...d })),
  });
  await prisma.property.update({ where: { id: created[2]!.id }, data: { status: "UNDER_OFFER" } });

  // A sale made, with its paperwork, tour and the seller's agreement, for Sales. The tenancies above are its Lettings.
  const sold = await prisma.property.create({ data: { agencyId, market: "SALE", address: "8 Redland Park, Bristol", postcode: "BS6 6SA", kind: "house", bedrooms: 3, price: 465000, status: "SOLD", summary: "A bay-fronted terrace near the station." } });
  const wasOwner = await landlord({ name: "Ines Duarte", phone: "+447700900314", identityOn: on(-150) });
  await owns(sold.id, { tenure: "FREEHOLD", provedOn: on(-150) }, [{ landlordId: wasOwner.id, shareBp: 10_000 }]);
  await prisma.agreement.create({ data: { agencyId, propertyId: sold.id, landlordId: wasOwner.id, kind: "SOLE_AGENCY", startOn: on(-150), signedOn: on(-150), noticeDays: 14, feeBp: 180, endedOn: on(-15) } });
  const step = (days: number) => addDays(londonDay(), days);
  await prisma.deal.create({ data: { agencyId, propertyId: sold.id, market: "SALE", name: "Kofi and Beth Arden", phone: "+447700900106", amount: 458000, stage: "COMPLETED", offeredOn: on(-120), toldOn: on(-120), acceptedOn: on(-118), closedOn: on(-15), steps: { identity: step(-118), funds: step(-117), solicitors: step(-112), memorandum: step(-111), survey: step(-90), searches: step(-60), mortgage: step(-58), exchanged: step(-29) } } });
  await prisma.document.create({ data: { agencyId, propertyId: sold.id, kind: "letter", title: "Memorandum of sale", body: "Memorandum of sale for 8 Redland Park, agreed at £458,000.", status: "FINAL", createdAt: at(-111, 10) } });
  await prisma.walkthrough.create({ data: { agencyId, propertyId: sold.id, kind: "tour", byName: me, createdAt: at(-148, 11) } });
  await prisma.applicant.update({ where: { id: apps[6]!.id }, data: { offerStage: "AGREED" } });
  await prisma.applicant.update({ where: { id: apps[0]!.id }, data: { offerStage: "OFFER" } });

  // Teamline: what Reception and colleagues have sent, and a little chat.
  const called = (name: string) => prisma.enquiry.findFirstOrThrow({ where: { agencyId, name } });
  await giveToTeam(agencyId, (await called("Helen Cross")).id, alex.id, alex.id);
  await giveToTeam(agencyId, (await called("Marcus Bell")).id, null, alex.id);
  await sendToInbox(agencyId, { from: "office", kind: "task", title: "Collect the keys for 3 Ashley Hill", body: "The landlord drops them off after 3pm.", userId: alex.id, sentById: sam.id, quiet: true });
  await sendMessage(agencyId, sam.id, (await chatsFor(sam)).find((c) => c.kind === "everyone")!.id, "Morning all. I'm at Cotham Grove until 11.");
  await messageColleague(alex, sam.id, "Can you take the valuation in Redland on Thursday?");
  await messageColleague(sam, alex.id, "Yes, it's in my calendar.");
}
