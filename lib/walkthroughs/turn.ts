import { shade, type Grey } from "./align";
import { direction, intoPhoto } from "./geometry";
import { apart, wrap } from "./rules";

// Two records of a room start from wherever the phone happened to point first.
// To show both looking the same way, the level photos of each are laid out as a
// strip all the way round, and one strip is slid along the other until they
// look most alike. It works because both were taken from about the middle.

const ROWS = Array.from({ length: 15 }, (_, i) => 21 - i * 3);
/** Wider than most furniture is a change of light, so it's taken out. */
const LIGHT = 25;

/** One brightness for each degree round and each row, with slow changes taken out. */
function strip(photos: Grey[], fov: number): Float32Array | null {
  const level = photos.filter((p) => Math.abs(p.pose.pitch) < 20);
  if (level.length < 6) return null;
  const out = new Float32Array(360 * ROWS.length);
  const row = new Float32Array(360);
  for (const [r, pitch] of ROWS.entries()) {
    for (let yaw = 0; yaw < 360; yaw++) {
      const at = { yaw: wrap(yaw), pitch };
      const p = level.reduce((a, b) => (apart(b.pose, at) < apart(a.pose, at) ? b : a));
      const { u, v } = intoPhoto(p.pose, fov, p.width / p.height, direction(at.yaw, pitch)) ?? { u: 0.5, v: 0.5 };
      row[yaw] = shade(p, Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v)));
    }
    for (let yaw = 0; yaw < 360; yaw++) {
      const mean = (by: number) => { let t = 0; for (let k = -by; k <= by; k++) t += row[(yaw + k + 360) % 360]!; return t / (by * 2 + 1); };
      out[r * 360 + yaw] = mean(1) - mean(LIGHT);
    }
  }
  return out;
}

/** How many degrees to the left the later record's first photo is of the earlier one's, or null when nothing fits clearly. */
export function findTurn(before: { photos: Grey[]; fov: number }, after: { photos: Grey[]; fov: number }): number | null {
  const [a, b] = [strip(before.photos, before.fov), strip(after.photos, after.fov)];
  if (!a || !b) return null;
  const size = (s: Float32Array) => Math.sqrt(s.reduce((t, x) => t + x * x, 0));
  const whole = size(a) * size(b);
  if (!whole) return null;
  const alike = Array.from({ length: 360 }, (_, turn) => {
    let t = 0;
    for (let r = 0; r < ROWS.length; r++) for (let yaw = 0; yaw < 360; yaw++) t += a[r * 360 + ((yaw + turn) % 360)]! * b[r * 360 + yaw]!;
    return t / whole;
  });
  const best = alike.indexOf(Math.max(...alike));
  const next = Math.max(...alike.filter((_, i) => Math.abs(wrap(i - best)) > 15));
  return alike[best]! > 0.25 && alike[best]! - next > 0.08 ? wrap(best) : null;
}
