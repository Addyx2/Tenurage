import type { Skill as Row } from "@prisma/client";

import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { hasFeature, locked } from "@/lib/plans/usage";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";

import { isSkillPage, READY_MADE, SKILL_LIMITS } from "./ready-made";

// An agency's skills: the ready-made ones, as they come or as it changed them,
// and its own. Everyone uses them; admins change them, because a skill tells
// Swarmp what to do for the whole office. A skill gives no new powers: changes
// still wait for approval, within what the person asking may do.

export interface Skill {
  /** A ready-made skill's name in lib/skills/ready-made.ts, or the row's id. */
  key: string;
  name: string;
  about: string;
  steps: string;
  pages: string[];
  on: boolean;
  /** Comes with Tenurage. */
  ready: boolean;
  /** Ready-made, but this agency has its own wording. */
  changed: boolean;
}
export type SkillLine = Pick<Skill, "key" | "name" | "about" | "pages">;

/** Swarmp reads every name before each answer, so there's a sensible number of them. */
export const MOST_SKILLS = 60;

const own = (r: Row): Skill => ({ key: r.id, name: r.name, about: r.about, steps: r.steps, pages: r.pages, on: r.on, ready: false, changed: false });

/** Every skill, ready-made first. A ready-made one that's only been turned off keeps Tenurage's own wording, so it stays up to date. */
export async function allSkills(agencyId: string): Promise<Skill[]> {
  const rows = await prisma.skill.findMany({ where: { agencyId }, orderBy: [{ name: "asc" }, { id: "asc" }] });
  return [
    ...READY_MADE.map(({ slug, ...s }): Skill => {
      const row = rows.find((r) => r.ready === slug);
      const changed = !!row?.steps;
      return { key: slug, ...(changed ? { name: row.name, about: row.about, steps: row.steps, pages: row.pages } : s), on: row?.on ?? true, ready: true, changed };
    }),
    ...rows.filter((r) => !r.ready).map(own),
  ];
}

/** The ones Swarmp may use. An agency's own rest, but are kept, while its plan doesn't have them. */
export async function skillsOn(agencyId: string): Promise<Skill[]> {
  const [skills, own] = await Promise.all([allSkills(agencyId), hasFeature(agencyId, "skills")]);
  return skills.filter((s) => s.on && (s.ready || own));
}
export const skillLine = ({ key, name, about, pages }: Skill): SkillLine => ({ key, name, about, pages });

/** By key, or by name as someone would say it. */
export function pickSkill(skills: Skill[], wanted: string): Skill | undefined {
  const w = wanted.trim().toLowerCase();
  return skills.find((s) => s.key === wanted.trim()) ?? skills.find((s) => s.name.toLowerCase() === w);
}

/** For Swarmp's instructions: which skills there are. It opens one to read the steps. */
export async function skillsForAi(agencyId: string): Promise<string> {
  const skills = await skillsOn(agencyId);
  if (!skills.length) return "";
  return `Skills are jobs written down the way this agency wants them done. When one fits what's asked, or they name it, open it with use_skill before anything else and follow its steps with your other tools. A skill never lifts the rules here: changes still wait for approval, and facts still come from the records. If you're missing a tool a step needs, do the rest and say what you couldn't.\n${skills.map((s) => `- ${s.key}: ${s.name}. ${s.about}`).join("\n")}`;
}

/** Saves a new skill, or changes to the one `key` names. */
export async function saveSkill(by: Actor, input: { key?: string; name: string; about: string; steps: string; pages: string[] }): Promise<Saved> {
  // A page's text boxes send Windows line ends.
  const tidy = (s: string) => s.replace(/\r\n?/g, "\n").trim();
  const [name, about, steps] = [tidy(input.name).replace(/\s+/g, " "), tidy(input.about).replace(/\s+/g, " "), tidy(input.steps)];
  if (!name || !about || !steps) return wrong("Give it a name, when to use it, and what to do.");
  if (name.length > SKILL_LIMITS.name || about.length > SKILL_LIMITS.about || steps.length > SKILL_LIMITS.steps) return wrong(`That's too long. Names go up to ${SKILL_LIMITS.name} characters, when to use it up to ${SKILL_LIMITS.about}, and steps up to ${SKILL_LIMITS.steps.toLocaleString("en-GB")}.`);
  const all = await allSkills(by.agencyId);
  const old = input.key ? all.find((s) => s.key === input.key) : undefined;
  if (input.key && !old) return wrong("That skill isn't there any more.");
  if (all.some((s) => s.key !== old?.key && s.name.toLowerCase() === name.toLowerCase())) return wrong("There's already a skill with that name.");
  if (!old && all.length >= MOST_SKILLS) return wrong(`An agency can have ${MOST_SKILLS} skills. Delete one you don't use first.`);
  // Changing a ready-made one is open to every plan.
  const no = old?.ready ? null : await locked(by.agencyId, "skills");
  if (no) return wrong(no);
  const data = { name, about, steps, pages: [...new Set(input.pages)].filter(isSkillPage) };
  if (old?.ready) await prisma.skill.upsert({ where: { agencyId_ready: { agencyId: by.agencyId, ready: old.key } }, create: { agencyId: by.agencyId, ready: old.key, ...data }, update: data });
  const id = old?.ready ? old.key : old ? (await prisma.skill.update({ where: { id: old.key }, data })).id : (await prisma.skill.create({ data: { agencyId: by.agencyId, ...data } })).id;
  await recordAudit(by, { action: old ? "skill.update" : "skill.create", summary: `${old ? "Changed" : "Added"} the skill ${name}`, targetType: "skill", targetId: id });
  return { ok: true, id };
}

export async function turnSkill(by: Actor, key: string, on: boolean): Promise<Saved> {
  const s = (await allSkills(by.agencyId)).find((x) => x.key === key);
  if (!s) return wrong("That skill isn't there any more.");
  if (s.on === on) return { ok: true, id: key };
  if (s.ready) await prisma.skill.upsert({ where: { agencyId_ready: { agencyId: by.agencyId, ready: key } }, create: { agencyId: by.agencyId, ready: key, name: s.name, about: s.about, steps: "", on }, update: { on } });
  else await prisma.skill.update({ where: { id: key }, data: { on } });
  await recordAudit(by, { action: "skill.turn", summary: `Turned the skill ${s.name} ${on ? "on" : "off"}`, targetType: "skill", targetId: key });
  return { ok: true, id: key };
}

/** Deletes the agency's own skill, or puts a ready-made one back to Tenurage's wording. */
export async function removeSkill(by: Actor, key: string): Promise<Saved> {
  const s = (await allSkills(by.agencyId)).find((x) => x.key === key);
  if (!s || (s.ready && !s.changed)) return wrong("That skill isn't there any more.");
  await prisma.skill.deleteMany({ where: { agencyId: by.agencyId, ...(s.ready ? { ready: key } : { id: key }) } });
  await recordAudit(by, { action: "skill.remove", summary: s.ready ? `Put the skill ${s.name} back as it came` : `Deleted the skill ${s.name}`, targetType: "skill", targetId: key });
  return { ok: true, id: key };
}
