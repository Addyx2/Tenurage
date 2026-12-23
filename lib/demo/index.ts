import { randomBytes } from "node:crypto";

import { Prisma } from "@prisma/client";

import { hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { eraseAgencyFiles } from "@/lib/files/store";

import { fillExamples } from "./examples";
import { DEMO_EMAIL, DEMO_NUMBER } from "./is";

// A demo: an agency of its own, filled with made-up examples, for an admin to
// show people round. It belongs to one person, who is the only one who can get
// in, by opening it from their own account. It shares nothing with their real
// agency except that what its AI costs comes out of the real one's credits.
//
// Nothing it does reaches anyone. Texts are kept as if they'd been sent
// (lib/linkbot/sms.ts), nobody is rung (lib/push/push.ts), its people have
// addresses that can't get email (lib/email.ts), and it can't buy a number,
// link a bank, connect an account, change plan or let anyone else in.

interface Owner {
  id: string;
  firstName: string;
  lastName: string;
  sessionVersion: number;
}
export interface DemoUser {
  id: string;
  sessionVersion: number;
}

const viewerEmail = (ownerId: string) => `you-${ownerId}${DEMO_EMAIL}`;
const viewer = (ownerId: string) => prisma.user.findUnique({ where: { email: viewerEmail(ownerId) }, select: { id: true } });

/** Their demo, made now if they haven't one. Signing them out of their own account signs them out of this too. */
export async function openDemo(owner: Owner): Promise<DemoUser> {
  const user = (await viewer(owner.id)) ?? (await makeDemo(owner));
  return prisma.user.update({ where: { id: user.id }, data: { sessionVersion: owner.sessionVersion }, select: { id: true, sessionVersion: true } });
}

/** Clears their demo and fills a new one, with dates from today. */
export async function restartDemo(owner: Owner): Promise<DemoUser> {
  const old = await prisma.agency.findUnique({ where: { demoForId: owner.id }, select: { id: true } });
  if (old) {
    await eraseAgencyFiles(old.id);
    // Only ever a demo, and only theirs.
    await prisma.agency.deleteMany({ where: { id: old.id, demoForId: owner.id } });
  }
  return openDemo(owner);
}

async function makeDemo(owner: Owner): Promise<{ id: string }> {
  // Nobody is told these, so the only way in is from the owner's account.
  const passwordHash = await hashPassword(randomBytes(32).toString("base64url"));
  let agencyId = "";
  try {
    const agency = await prisma.agency.create({
      data: {
        name: "Demo Lettings", slug: `demo-${owner.id}`, plan: "ultra", phone: "0117 496 0000", email: `office${DEMO_EMAIL}`, demoForId: owner.id,
        users: {
          create: [
            { email: viewerEmail(owner.id), passwordHash, firstName: owner.firstName, lastName: owner.lastName, role: "ADMIN", mobile: "+447700900001" },
            { email: `sam-${owner.id}${DEMO_EMAIL}`, passwordHash, firstName: "Sam", lastName: "Patel", role: "NEGOTIATOR", mobile: "+447700900002" },
          ],
        },
      },
      include: { users: { orderBy: { role: "asc" } } },
    });
    agencyId = agency.id;
    const you = agency.users.find((u) => u.role === "ADMIN")!;
    await fillExamples(agency.id, you, agency.users.find((u) => u.id !== you.id)!, { number: DEMO_NUMBER });
    return you;
  } catch (error) {
    // Pressed twice: the other one is filling it.
    if (!agencyId && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const made = await viewer(owner.id);
      if (made) return made;
    }
    if (agencyId) await prisma.agency.deleteMany({ where: { id: agencyId, demoForId: owner.id } });
    throw error;
  }
}
