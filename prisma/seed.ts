// An agency with made-up examples (lib/demo/examples.ts), for local development and CI only.
import bcrypt from "bcryptjs";

import { prisma } from "../lib/db";
import { fillExamples } from "../lib/demo/examples";

if (process.env.VERCEL_ENV === "production" || (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "true")) {
  console.error("Refusing to seed demo data into production.");
  process.exit(1);
}

async function main() {
  const existing = await prisma.agency.findUnique({ where: { slug: "demo-lettings" } });
  if (existing) await prisma.agency.delete({ where: { id: existing.id } });

  const agency = await prisma.agency.create({ data: { name: "Demo Lettings", slug: "demo-lettings", plan: "ultra", phone: "0117 496 0000", email: "office@tenurage.demo" } });
  const hash = await bcrypt.hash("tenurage123", 10);
  await prisma.user.createMany({
    data: [
      { agencyId: agency.id, email: "admin@tenurage.demo", passwordHash: hash, firstName: "Alex", lastName: "Morgan", role: "ADMIN", mobile: "+447700900001" },
      { agencyId: agency.id, email: "sam@tenurage.demo", passwordHash: hash, firstName: "Sam", lastName: "Patel", role: "NEGOTIATOR" },
    ],
  });

  const [alex, sam] = await Promise.all(["admin@tenurage.demo", "sam@tenurage.demo"].map((email) => prisma.user.findUniqueOrThrow({ where: { email } })));
  await fillExamples(agency.id, alex!, sam!);
  console.log(`Seeded ${agency.name}: sign in as admin@tenurage.demo / tenurage123`);
}

main().finally(() => prisma.$disconnect());
