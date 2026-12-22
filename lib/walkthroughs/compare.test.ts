import assert from "node:assert/strict";
import { test } from "node:test";

import type { Grey } from "./align";
import { direction, intoPhoto, throughPhoto } from "./geometry";
import { eachTenant, sameName, signState, wrap } from "./rules";
import { findTurn } from "./turn";

test("a direction lands where the photo shows it", () => {
  const pose = { yaw: 40, pitch: -12, roll: 3 };
  const at = intoPhoto(pose, 62, 0.75, throughPhoto(pose, 62, 0.75, 0.2, 0.7))!;
  assert.ok(Math.abs(at.u - 0.2) < 1e-9 && Math.abs(at.v - 0.7) < 1e-9);
  assert.equal(intoPhoto(pose, 62, 0.75, direction(220, 12)), null, "behind");
});

/** A room of plain blocks, seen from a first photo that points `start` degrees round. */
function photos(start: number, bright: number, blocks: { yaw: number; wide: number; shade: number }[]): Grey[] {
  const [width, height, fov] = [36, 48, 60];
  return Array.from({ length: 12 }, (_, i) => {
    const pose = { yaw: wrap(i * 30), pitch: 0, roll: 0 };
    const data = Float32Array.from({ length: width * height }, (_, k) => {
      const [x, , z] = throughPhoto(pose, fov, width / height, ((k % width) + 0.5) / width, (Math.floor(k / width) + 0.5) / height);
      const yaw = (Math.atan2(-x, -z) * 180) / Math.PI + start;
      return bright + (blocks.find((b) => Math.abs(wrap(yaw - b.yaw)) < b.wide)?.shade ?? 120);
    });
    return { id: String(i), pose, width, height, data };
  });
}
const BLOCKS = [{ yaw: 10, wide: 8, shade: 40 }, { yaw: 55, wide: 4, shade: 200 }, { yaw: 100, wide: 12, shade: 70 }, { yaw: 170, wide: 6, shade: 220 }, { yaw: 230, wide: 9, shade: 30 }, { yaw: 300, wide: 5, shade: 180 }];

test("finds how two records of a room are turned, with something gone and the light changed", () => {
  const before = { photos: photos(0, 0, BLOCKS), fov: 60 };
  const turn = findTurn(before, { photos: photos(137, 30, BLOCKS.slice(1)), fov: 60 });
  assert.ok(turn !== null && Math.abs(wrap(turn - 137)) <= 2, String(turn));
  assert.equal(findTurn(before, { photos: photos(0, 0, []), fov: 60 }), null, "a bare room says nothing");
  assert.equal(findTurn(before, { photos: [], fov: 60 }), null);
});

test("reads tenants' names, room names and who has signed", () => {
  assert.deepEqual(eachTenant("Grace Lin and Owen Price"), ["Grace Lin", "Owen Price"]);
  assert.deepEqual(eachTenant("Ana Sandler, Bo Anders & Cy Orr"), ["Ana Sandler", "Bo Anders", "Cy Orr"]);
  assert.deepEqual(eachTenant(" "), []);
  assert.ok(sameName(" living  Room", "Living room"));
  const signed = { name: "A", signedAt: new Date() };
  assert.equal(signState([]), null);
  assert.equal(signState([signed, { name: "Owen Price", signedAt: null }])!.label, "Owen Price hasn't signed");
  assert.deepEqual([signState([signed])!.label, signState([signed, signed])!.label, signState([signed, signed, signed])!.label], ["Signed", "Both signed", "All 3 signed"]);
});
