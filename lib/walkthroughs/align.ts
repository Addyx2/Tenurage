import { anglesOf, axes, dot, throughPhoto, type Pose, type Vec } from "./geometry";
import { apart } from "./rules";

// Makes a room's photos join up. A phone's sensors say which way it pointed to
// within a few degrees, and a browser won't say how wide its camera sees. Both
// are worked out from the photos themselves: where two overlap, they should
// show the same thing. It runs on the phone, on small grey copies.

export interface Grey {
  id: string;
  pose: Pose;
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array | Float32Array;
}
export interface Fit {
  /** Top to bottom, in degrees. */
  fov: number;
  /** Yaw and pitch for each photo, and how much to brighten it so it matches the ones beside it. */
  photos: Record<string, [number, number, number]>;
}

/** What most phones' main camera sees from top to bottom, held upright. */
export const USUAL_FOV = 65;
/** How many points of each photo are looked for in the next, across: a third as many again down. */
const ROUGH = 9;
const FINE = 15;
const RAD = Math.PI / 180;
type Axes = ReturnType<typeof axes>;

/** How bright a photo is at a point, as fractions from its top left. */
export function shade(g: Pick<Grey, "width" | "height" | "data">, u: number, v: number): number {
  const x = u * (g.width - 1);
  const y = v * (g.height - 1);
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [x1, y1] = [Math.min(x0 + 1, g.width - 1), Math.min(y0 + 1, g.height - 1)];
  const [fx, fy] = [x - x0, y - y0];
  const at = (px: number, py: number) => g.data[py * g.width + px]!;
  return (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
}

interface Match {
  score: number;
  weight: number;
  brighter: number;
}
type Look = { a: Grey; b: Grey; t: number; rays: Vec[]; shades: number[] };

/** What one photo shows, ready to be looked for in another. */
function look(a: Grey, pose: Pose, b: Grey, fov: number, across: number): Look {
  const down = Math.round((across * 4) / 3);
  const rays: Vec[] = [];
  const shades: number[] = [];
  for (let j = 0; j < down; j++) {
    for (let i = 0; i < across; i++) {
      const [u, v] = [(i + 0.5) / across, (j + 0.5) / down];
      rays.push(throughPhoto(pose, fov, a.width / a.height, u, v));
      shades.push(shade(a, u, v));
    }
  }
  return { a, b, t: Math.tan((fov * RAD) / 2), rays, shades };
}

/** How alike the two are where they overlap, from -1 to 1, with the second pointing this way. */
function alike({ b, t, rays, shades }: Look, to: Axes): Match | null {
  const wide = (t * b.width) / b.height;
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let k = 0; k < rays.length; k++) {
    const d = rays[k]!;
    const ahead = dot(d, to.forward);
    if (ahead < 0.2) continue;
    const u = (dot(d, to.right) / ahead / wide + 1) / 2;
    const v = (1 - dot(d, to.up) / ahead / t) / 2;
    if (u < 0 || u > 1 || v < 0 || v > 1) continue;
    const x = shades[k]!;
    const y = shade(b, u, v);
    n++; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y;
  }
  if (n < rays.length * 0.08) return null;
  const va = saa / n - (sa / n) ** 2;
  const vb = sbb / n - (sb / n) ** 2;
  if (va < 4 || vb < 4) return null; // A bare wall says nothing either way.
  return { score: (sab / n - (sa / n) * (sb / n)) / Math.sqrt(va * vb), weight: n / rays.length, brighter: Math.log((sb + n) / (sa + n)) };
}

/** Turns a camera by a small angle about an axis given as a vector, in radians. */
const turned = (x: Axes, w: Vec): Axes => {
  const by = (v: Vec): Vec => {
    const r: Vec = [v[0] + w[1] * v[2] - w[2] * v[1], v[1] + w[2] * v[0] - w[0] * v[2], v[2] + w[0] * v[1] - w[1] * v[0]];
    const n = Math.hypot(...r);
    return [r[0] / n, r[1] / n, r[2] / n];
  };
  return { right: by(x.right), up: by(x.up), forward: by(x.forward) };
};
const sum = (a: Vec, p: number, b: Vec, q: number): Vec => [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q];

/** How far the second photo has to turn to match the first: about its own up, and its own right. */
function measure(l: Look, to: Axes, reach: number): { up: number; right: number; trust: number } | null {
  let best = { up: 0, right: 0, score: -1, weight: 0 };
  const attempt = (up: number, right: number) => {
    const m = alike(l, turned(to, sum(to.up, up * RAD, to.right, right * RAD)));
    if (m && m.score > best.score) best = { up, right, score: m.score, weight: m.weight };
  };
  const step = reach / 4;
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) attempt(i * step, j * step);
  for (let s = step / 2; s > 0.1; s /= 2) {
    const { up, right } = best;
    for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) attempt(up + i * s, right + j * s);
  }
  // A match at the very edge of the search is more likely chance.
  if (best.score < 0.6 || Math.max(Math.abs(best.up), Math.abs(best.right)) > reach * 0.98) return null;
  return { up: best.up, right: best.right, trust: best.score ** 4 * Math.min(1, best.weight * 4) };
}

/** How sure the sensors are next to a good match, as one over the square of how far out each may be. */
const SENSORS = 0.05;

/** Moves every photo at once to where its matches with the others agree best. */
function settle(photos: Grey[], poses: Pose[], pairs: [number, number][], fov: number, reach: number, across: number): Pose[] {
  const at = poses.map(axes);
  const said = photos.map((p) => axes(p.pose));
  const links = pairs.flatMap(([i, j]) => {
    const m = measure(look(photos[i]!, poses[i]!, photos[j]!, fov, across), at[j]!, reach);
    return m ? [{ i, j, ...m, pull: m.trust }] : [];
  });
  const turns: Vec[] = poses.map(() => [0, 0, 0]);
  for (let round = 0; round < 6; round++) {
    for (let k = 0; k < 60; k++) {
      for (let i = 0; i < photos.length; i++) {
        // Where its matches and its sensors each want it, averaged.
        const { up, right } = at[i]!;
        const back = { up: Math.asin(Math.max(-1, Math.min(1, -dot(said[i]!.forward, right)))) / RAD, right: Math.asin(Math.max(-1, Math.min(1, dot(said[i]!.forward, up)))) / RAD };
        let [u, r, w] = [back.up * SENSORS, back.right * SENSORS, SENSORS];
        for (const l of links) {
          if (l.j === i) {
            u += l.pull * (dot(turns[l.i]!, up) + l.up);
            r += l.pull * (dot(turns[l.i]!, right) + l.right);
            w += l.pull;
          } else if (l.i === i) {
            const b = at[l.j]!;
            const want = sum(sum(b.up, dot(turns[l.j]!, b.up) - l.up, b.right, dot(turns[l.j]!, b.right) - l.right), 1, b.forward, dot(turns[i]!, b.forward));
            u += l.pull * dot(want, up);
            r += l.pull * dot(want, right);
            w += l.pull;
          }
        }
        turns[i] = sum(up, u / w, right, r / w);
      }
    }
    // A match the others don't bear out counts for less.
    for (const l of links) {
      const b = at[l.j]!;
      const d = sum(turns[l.j]!, 1, turns[l.i]!, -1);
      const off = Math.hypot(dot(d, b.up) - l.up, dot(d, b.right) - l.right);
      l.pull = l.trust / (1 + (off / 0.6) ** 2);
    }
  }
  return poses.map((p, i) => ({ ...anglesOf(turned(at[i]!, sum(turns[i]!, RAD, turns[i]!, 0)).forward), roll: p.roll }));
}

export function align(photos: Grey[]): Fit {
  const first = photos.map((p) => ({ ...p.pose }));
  const pairs: [number, number][] = [];
  photos.forEach((a, i) => photos.forEach((b, j) => { if (i < j && apart(a.pose, b.pose) < 58) pairs.push([i, j]); }));
  const overall = (poses: Pose[], fov: number, across: number) => {
    let total = 0, weight = 0;
    for (const [i, j] of pairs) {
      const m = alike(look(photos[i]!, poses[i]!, photos[j]!, fov, across), axes(poses[j]!));
      if (m) { total += m.score * m.weight; weight += m.weight; }
    }
    return weight ? total / weight : -1;
  };

  // The width and the directions go together: too narrow a guess pulls every
  // photo in, but they still have to go all the way round. So each width gets
  // its own best directions, and the one where the photos agree most wins.
  let best = { fov: USUAL_FOV, poses: first, score: -1 };
  const consider = (fov: number, from: Pose[], reach: number, across: number) => {
    const poses = settle(photos, from, pairs, fov, reach, across);
    const score = overall(poses, fov, across);
    if (score > best.score) best = { fov, poses, score };
  };
  for (let fov = 46; fov <= 82; fov += 4) consider(fov, first, 6, ROUGH);
  best.score = -1;
  const about = best.fov;
  for (const f of [about - 2, about, about + 2]) consider(f, first, 6, FINE);
  for (const by of [1, 0.5]) {
    const { fov, poses } = best;
    for (const f of [fov - by, fov + by]) consider(f, poses, 1.5, FINE);
  }
  const { fov, poses } = best;
  // The first photo is where the room's angles start from.
  const from = photos.length ? poses[0]!.yaw - photos[0]!.pose.yaw : 0;

  // A phone sets its brightness afresh for each photo, darker towards a window.
  const light = photos.map(() => 0);
  const seen = pairs.flatMap(([i, j]) => {
    const m = alike(look(photos[i]!, poses[i]!, photos[j]!, fov, FINE), axes(poses[j]!));
    return m && m.score > 0.5 ? [{ i, j, brighter: m.brighter }, { i: j, j: i, brighter: -m.brighter }] : [];
  });
  for (let k = 0; k < 30; k++) {
    photos.forEach((_, i) => {
      const beside = seen.filter((s) => s.i === i);
      light[i] = Math.max(-0.7, Math.min(0.7, beside.reduce((t, s) => t + light[s.j]! + s.brighter, 0) / (beside.length + 0.5)));
    });
  }
  return { fov, photos: Object.fromEntries(photos.map((p, i) => [p.id, [round(poses[i]!.yaw - from), round(poses[i]!.pitch), round(Math.exp(light[i]!))]])) };
}
const round = (n: number) => Math.round(n * 100) / 100;
