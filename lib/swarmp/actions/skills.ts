import type { Tool } from "@/lib/ai";
import { bool, list, oneOf, optional, shape, str } from "@/lib/schema";
import { SKILL_PAGES } from "@/lib/skills/ready-made";
import { allSkills, pickSkill, saveSkill, SKILL_LIMITS, skillsOn, turnSkill } from "@/lib/skills/store";

import { done, refused, type Change, type OfficeCtx } from "../action";

const pages = Object.keys(SKILL_PAGES) as [string, ...string[]];

export const skillReads: Record<string, Tool<OfficeCtx>> = {
  use_skill: {
    description: "Open a skill: how this agency wants a job done, step by step. Then follow it.",
    input: shape({ skill: str("Its key or name", 80) }),
    run: async ({ skill }, ctx) => {
      const skills = await skillsOn(ctx.agencyId);
      const s = pickSkill(skills, String(skill));
      return s ? { key: s.key, name: s.name, steps: s.steps } : { error: `There's no such skill turned on. There are: ${skills.map((x) => x.name).join(", ")}.` };
    },
  },
};

export const skillChanges: Record<string, Change> = {
  save_skill: {
    description: "Save a skill, so a job is done the same way each time, or change one. Write the steps so someone new to the agency could follow them, from what the person told you or what you've just done together. To change one, open it first and give all of it.",
    input: shape({ key: optional(str("The skill's key, to change it. Leave out for a new one", 80)), name: str("Short name", SKILL_LIMITS.name), about: str("What it does and when to use it, in a sentence", SKILL_LIMITS.about), steps: str("The steps and rules, in plain English", SKILL_LIMITS.steps), pages: optional(list(oneOf(pages, "A page"), "Pages to offer it on", pages.length)) }),
    admin: true,
    logged: true,
    describe: async (i, ctx) => {
      const old = i.key ? (await allSkills(ctx.agencyId)).find((s) => s.key === i.key) : undefined;
      return i.key && !old ? null : `${old ? `change the skill "${old.name}"` : "add a skill"} for everyone in the agency:\n\n${i.name}\n${i.about}\n\n${i.steps}`;
    },
    run: async (i, ctx) => {
      const old = i.key ? (await allSkills(ctx.agencyId)).find((s) => s.key === i.key) : undefined;
      const r = await saveSkill(ctx.user, { key: i.key as string | undefined, name: String(i.name), about: String(i.about), steps: String(i.steps), pages: (i.pages as string[] | undefined) ?? old?.pages ?? [] });
      return r.ok ? done("It's in Skills.", r.id, `/skills/${r.id}`) : refused(r.error);
    },
  },
  turn_skill: {
    description: "Turn a skill on or off for the whole agency.",
    input: shape({ key: str("The skill's key", 80), on: bool("True for on") }),
    admin: true,
    logged: true,
    describe: async (i, ctx) => {
      const s = (await allSkills(ctx.agencyId)).find((x) => x.key === i.key);
      return s ? `turn the skill "${s.name}" ${i.on ? "on" : "off"} for everyone in the agency` : null;
    },
    run: async (i, ctx) => {
      const r = await turnSkill(ctx.user, String(i.key), !!i.on);
      return r.ok ? done(`It's ${i.on ? "on" : "off"}.`, r.id, "/skills") : refused(r.error);
    },
  },
};
