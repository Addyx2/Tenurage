import assert from "node:assert/strict";
import { test } from "node:test";

import { isSkillPage, READY_MADE } from "./ready-made";
import { MOST_SKILLS, SKILL_LIMITS } from "./store";

test("every ready-made skill can be changed and saved as it is", () => {
  assert.equal(new Set(READY_MADE.flatMap((s) => [s.slug, s.name.toLowerCase()])).size, READY_MADE.length * 2);
  assert.ok(READY_MADE.length < MOST_SKILLS);
  for (const s of READY_MADE) {
    assert.match(s.slug, /^[a-z-]+$/);
    assert.ok(s.pages.length && s.pages.every(isSkillPage), s.slug);
    for (const k of ["name", "about", "steps"] as const) assert.ok(s[k].length && s[k].length <= SKILL_LIMITS[k], `${s.slug} ${k}`);
  }
});
