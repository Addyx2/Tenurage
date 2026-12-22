import { prisma } from "@/lib/db";
import { id, oneOf, shape, str } from "@/lib/schema";
import { ACCESS, addMember, setAccess } from "@/lib/team";

import { asValues, done, from, refused, type Change } from "../action";

const ACCESS_LINE: Record<string, (who: string) => string> = {
  ADMIN: (who) => `make ${who} an admin`,
  NEGOTIATOR: (who) => `make ${who} a negotiator`,
  deactivate: (who) => `stop ${who} signing in`,
  reactivate: (who) => `let ${who} sign in again`,
};

export const teamChanges: Record<string, Change> = {
  add_team_member: {
    description: "Add someone to the agency's own staff and email them a link to choose their password. Admins only.",
    input: shape({ firstName: str("First name", 60), lastName: str("Last name", 60), email: str("Their work email", 120), role: oneOf(["ADMIN", "NEGOTIATOR"] as const, "ADMIN runs the settings and the team; NEGOTIATOR is everyone else") }),
    logged: true,
    admin: true,
    describe: async (i) => `add ${i.firstName} ${i.lastName} (${i.email}) to Teamline as ${i.role === "ADMIN" ? "an admin" : "a negotiator"}`,
    run: async (i, ctx) => {
      const r = await addMember(ctx.user, asValues(i));
      if (!r.ok) return refused(r.error);
      return done(r.emailed ? `Added, and emailed a link to ${r.email}.` : "Added. Email isn't set up, so make them a password link in Teamline and pass it on.", r.id, "/teamline");
    },
  },
  set_team_access: {
    description: "Change someone's role, or stop or restore their sign-in. Admins only.",
    input: shape({ userId: id("Their user id from teamline"), access: oneOf(ACCESS, "What to change") }),
    logged: true,
    admin: true,
    describe: async (i, ctx) => {
      const u = await prisma.user.findFirst({ where: { id: String(i.userId), agencyId: ctx.agencyId } });
      return u && ACCESS_LINE[String(i.access)]!(`${u.firstName} ${u.lastName}`);
    },
    run: async (i, ctx) => from(await setAccess(ctx.user, String(i.userId), String(i.access)), "Done.", () => "/teamline"),
  },
};
