import assert from "node:assert/strict";
import { test } from "node:test";

import { align, type Grey } from "./align";
import { anglesOf, area, axes, closed, direction, floorPoint, inOrder, layOut, placed, poseFromSensors, throughPhoto, wallAt, type Point } from "./geometry";
import { apart, newPlan, planShots } from "./rules";

const close = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test("directions and angles undo each other", () => {
  for (const [yaw, pitch] of [[0, 0], [90, 10], [-120, -50], [179, 60]] as const) {
    const back = anglesOf(direction(yaw, pitch));
    close(back.yaw, yaw);
    close(back.pitch, pitch);
  }
  const { right, up } = axes({ yaw: 0, pitch: 0, roll: 0 });
  close(right[0], 1);
  close(up[1], 1);
});

test("the phone's sensors say where the camera points", () => {
  // Upright, facing north: level, not tilted.
  const north = poseFromSensors(0, 90, 0);
  close(north.yaw, 0); close(north.pitch, 0); close(north.roll, 0);
  // alpha grows as the phone turns to the left.
  close(poseFromSensors(30, 90, 0).yaw, 30);
  // Leaning back looks up; flat on a table looks at the floor.
  close(poseFromSensors(0, 140, 0).pitch, 50);
  close(poseFromSensors(0, 40, 0).pitch, -50);
  // Held sideways with the page turned to match, the picture is still level.
  close(Math.abs(poseFromSensors(0, 0, -90, 90).roll), 0, 1e-6);
  close(poseFromSensors(0, 0, -90, 90).pitch, 0);
});

test("the middle of a photo is where it points", () => {
  const a = anglesOf(throughPhoto({ yaw: 40, pitch: -20, roll: 0 }, 65, 0.75, 0.5, 0.5));
  close(a.yaw, 40); close(a.pitch, -20);
  assert.ok(anglesOf(throughPhoto({ yaw: 40, pitch: 0, roll: 0 }, 65, 0.75, 1, 0.5)).yaw < 40, "right of it is to the right");
  close(anglesOf(throughPhoto({ yaw: 0, pitch: 0, roll: 0 }, 60, 0.75, 0.5, 0)).pitch, 30);
});

const box = (w: number, d: number): Point[] => inOrder([[w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2], [-w / 2, d / 2]]);

test("corners come from how far down they are", () => {
  const p = floorPoint(90, -45, 1.5)!;
  close(p[0], -1.5); close(p[1], 0);
  assert.equal(floorPoint(0, -1, 1.5), null);
  assert.ok(closed(box(4, 3)));
  assert.ok(!closed([[1, 1], [2, 1], [2, 2], [1, 2]]), "the camera is outside it");
  close(area(box(4, 3)), 12);
});

test("a look meets the wall in front of it", () => {
  const h = wallAt(box(4, 3), 0)!;
  close(h.far, 1.5); close(h.outward, 0);
  const left = wallAt(box(4, 3), 90)!;
  close(left.far, 2); close(left.outward, 90);
});

test("rooms join at the doorway both were marked with", () => {
  // The hall's door is on the kitchen's right, and the hall was photographed facing another way.
  const rooms = [
    { id: "kitchen", corners: box(4, 3), doors: [{ yaw: -90, to: "hall" }] },
    { id: "hall", corners: box(2, 6), doors: [{ yaw: 0, to: "kitchen" }] },
    { id: "loft", corners: box(2, 2), doors: [{ yaw: 0, to: "hall" }] },
  ];
  const at = layOut(rooms);
  assert.deepEqual([...at.keys()], ["kitchen", "hall"], "the loft's doorway was only marked from one side");
  const hall = at.get("hall")!;
  close(hall.x, 2 + 3); close(hall.z, 0);
  const door = placed(hall, wallAt(rooms[1]!.corners, 0)!.at);
  close(door[0], 2); close(door[1], 0);
});

test("a room's photos cover everything but the very top and bottom", () => {
  const shots = planShots(newPlan());
  assert.equal(shots.length, 30);
  for (let yaw = -180; yaw < 180; yaw += 5) {
    for (let pitch = -75; pitch <= 75; pitch += 5) {
      const d = direction(yaw, pitch);
      const seen = shots.some((s) => {
        const { right, up, forward } = axes({ ...s, roll: 0 });
        const ahead = d[0] * forward[0] + d[1] * forward[1] + d[2] * forward[2];
        const x = (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / ahead;
        const y = (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / ahead;
        // The narrowest a phone gives: a 9:16 picture, 62 degrees tall.
        const t = Math.tan((62 * Math.PI) / 360);
        return ahead > 0 && Math.abs(y) <= t && Math.abs(x) <= (t * 9) / 16;
      });
      assert.ok(seen, `nothing shows ${yaw}, ${pitch}`);
    }
  }
});

test("photos are lined up from what they show, and the camera's width is found", () => {
  // A made-up room: soft blobs all over a sphere.
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const blobs = Array.from({ length: 900 }, () => ({ at: direction(random() * 360, Math.asin(random() * 2 - 1) * (180 / Math.PI)), size: 0.0006 + random() * 0.006, shade: random() * 160 - 80 }));
  const look = (d: [number, number, number]) => blobs.reduce((t, b) => t + b.shade * Math.exp((d[0] * b.at[0] + d[1] * b.at[1] + d[2] * b.at[2] - 1) / b.size), 120);
  const TRUE_FOV = 58;
  const [width, height] = [36, 48];
  const truth: Record<string, { yaw: number; pitch: number }> = {};
  const photos: Grey[] = planShots({ turn: "left", checks: [70, 200] }).map((s, i) => {
    const real = { yaw: s.yaw, pitch: s.pitch, roll: 0 };
    const data = new Float32Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = look(throughPhoto(real, TRUE_FOV, width / height, x / (width - 1), y / (height - 1)));
    truth[i] = real;
    // The sensors are up to 3 degrees out.
    const off = () => (i ? (random() - 0.5) * 6 : 0);
    return { id: String(i), pose: { yaw: s.yaw + off(), pitch: s.pitch + off(), roll: 0 }, width, height, data };
  });
  const fit = align(photos);
  close(fit.fov, TRUE_FOV, 2);
  const wrong = (of: (id: string) => { yaw: number; pitch: number }) => photos.reduce((t, p) => t + apart(of(p.id), truth[p.id]!), 0) / photos.length;
  const before = wrong((id) => photos[Number(id)]!.pose);
  const after = wrong((id) => ({ yaw: fit.photos[id]![0], pitch: fit.photos[id]![1] }));
  assert.ok(after < 0.8 && after < before / 2, `${before.toFixed(2)} degrees out before, ${after.toFixed(2)} after`);
});
