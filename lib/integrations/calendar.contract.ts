import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { calendarItems } from "@/lib/calendar";
import { prisma } from "@/lib/db";
import { londonTime } from "@/lib/time";
import { bookAt } from "@/lib/viewings";

// The Calendar against a real database: every source lands on the right UK
// day, in order, and one agency never sees another's.

const ids: string[] = [];
const from = londonTime("2031-07-01")!;
const to = londonTime("2031-08-01")!;

before(async () => {
  for (const slug of ["calendar-a", "calendar-b"]) {
    await prisma.agency.deleteMany({ where: { slug } });
    const agency = await prisma.agency.create({ data: { name: slug, slug } });
    ids.push(agency.id);
    const property = await prisma.property.create({ data: { agencyId: agency.id, market: "LET", address: `1 ${slug} Road, Bristol`, postcode: "BS6 6AL", price: 1000 } });
    const partner = await prisma.partner.create({ data: { agencyId: agency.id, name: `${slug} Heating` } });
    await prisma.calendarEvent.createMany({
      data: [
        // Half past midnight in Bristol is still the day before in UTC.
        { agencyId: agency.id, title: "Late", startAt: londonTime("2031-07-01", "00:30")!, endAt: londonTime("2031-07-01", "01:00")! },
        { agencyId: agency.id, title: "Boiler", startAt: londonTime("2031-07-10", "09:00")!, endAt: londonTime("2031-07-10", "10:00")!, propertyId: property.id, partnerId: partner.id },
        { agencyId: agency.id, title: "Next month", startAt: to, endAt: londonTime("2031-08-01", "01:00")! },
      ],
    });
    await prisma.viewing.createMany({
      data: [
        { agencyId: agency.id, propertyId: property.id, status: "BOOKED", startAt: londonTime("2031-07-10", "08:00")!, endAt: londonTime("2031-07-10", "08:20")! },
        { agencyId: agency.id, propertyId: property.id, status: "OPEN", startAt: londonTime("2031-07-10", "08:20")!, endAt: londonTime("2031-07-10", "08:40")! },
      ],
    });
    await prisma.complianceRecord.create({ data: { agencyId: agency.id, propertyId: property.id, kind: "gas", issuedOn: new Date("2030-07-10T00:00:00Z"), expiresOn: new Date("2031-07-10T00:00:00Z") } });
  }
});

after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

test("everything dated, in order, for one agency only", async () => {
  const items = await calendarItems(ids[0]!, from, to);
  assert.deepEqual(items.map((i) => i.title), ["Late", "Gas safety due", "Viewing at 1 calendar-a Road", "Boiler"]);
  assert.equal(items.at(-1)!.detail, "1 calendar-a Road · calendar-a Heating");
  assert.equal(new Set(items.map((i) => i.key)).size, items.length);
});

test("deleting a partner keeps the appointment", async () => {
  await prisma.partner.deleteMany({ where: { agencyId: ids[0]! } });
  const boiler = (await calendarItems(ids[0]!, from, to)).find((i) => i.title === "Boiler");
  assert.equal(boiler?.detail, "1 calendar-a Road");
});

test("a viewing can be booked at any time, but never twice or for another agency", async () => {
  const [a, b] = ids as [string, string];
  const property = await prisma.property.findFirstOrThrow({ where: { agencyId: a } });
  const [one, two] = await Promise.all(["One", "Two"].map((lastName) => prisma.applicant.create({ data: { agencyId: a, firstName: "Viewer", lastName, market: "LET", maxPrice: 1200 } })));
  const at = (time: string) => londonTime("2031-07-20", time)!;
  const slots = () => prisma.viewing.count({ where: { agencyId: a, startAt: { gte: at("00:00") }, status: { in: ["OPEN", "BOOKED"] } } });
  assert.ok(!(await bookAt(b, property.id, one!.id, at("10:00"), at("10:20"))).ok);
  assert.ok(!(await bookAt(a, property.id, "nobody", at("10:00"), at("10:20"))).ok);
  assert.equal(await slots(), 0, "a failed booking leaves no slot behind");
  assert.ok((await bookAt(a, property.id, one!.id, at("10:00"), at("10:20"))).ok);
  assert.ok(!(await bookAt(a, property.id, two!.id, at("10:10"), at("10:30"))).ok);
  // An open slot at that time is used, not doubled.
  const open = await prisma.viewing.create({ data: { agencyId: a, propertyId: property.id, startAt: at("12:00"), endAt: at("12:20") } });
  assert.deepEqual(await bookAt(a, property.id, two!.id, at("12:00"), at("12:20")), { ok: true, viewingId: open.id });
  assert.equal(await slots(), 2);
});
