import { wrap } from "./rules";

// Where things are. A room's own space has the camera at its middle: x to the
// right of the first photo, y up, and -z the way the first photo looks, in
// metres. Yaw is degrees to the left of the first photo, pitch is degrees up.

export type Vec = [number, number, number];
/** A point on the floor plan: x and z. */
export type Point = [number, number];

const RAD = Math.PI / 180;
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function direction(yaw: number, pitch: number): Vec {
  const y = yaw * RAD;
  const p = pitch * RAD;
  return [-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)];
}
export function anglesOf([x, y, z]: Vec): { yaw: number; pitch: number } {
  return { yaw: Math.atan2(-x, -z) / RAD, pitch: Math.atan2(y, Math.hypot(x, z)) / RAD };
}

export interface Pose {
  yaw: number;
  pitch: number;
  roll: number;
}
/** Which way a camera's right, up and forward point. */
export function axes({ yaw, pitch, roll }: Pose): { right: Vec; up: Vec; forward: Vec } {
  const [y, p, r] = [yaw * RAD, pitch * RAD, roll * RAD];
  const across: Vec = [Math.cos(y), 0, -Math.sin(y)];
  const above: Vec = [Math.sin(y) * Math.sin(p), Math.cos(p), Math.cos(y) * Math.sin(p)];
  const mix = (a: number, b: number): Vec => [across[0] * a + above[0] * b, across[1] * a + above[1] * b, across[2] * a + above[2] * b];
  return { right: mix(Math.cos(r), Math.sin(r)), up: mix(-Math.sin(r), Math.cos(r)), forward: direction(yaw, pitch) };
}

/**
 * Where the back camera points, from the browser's deviceorientation event.
 * `screen` is how far the page has turned with the phone (screen.orientation.angle).
 */
export function poseFromSensors(alpha: number, beta: number, gamma: number, screen = 0): Pose {
  const [a, b, g, s] = [alpha * RAD, beta * RAD, gamma * RAD, screen * RAD];
  // The phone's own axes to east, north, up: Rz(alpha) Rx(beta) Ry(gamma), as the standard defines it.
  const turn = ([x, y, z]: Vec): Vec => {
    const x1 = x * Math.cos(g) + z * Math.sin(g);
    const z1 = -x * Math.sin(g) + z * Math.cos(g);
    const y2 = y * Math.cos(b) - z1 * Math.sin(b);
    const up = y * Math.sin(b) + z1 * Math.cos(b);
    const east = x1 * Math.cos(a) - y2 * Math.sin(a);
    const north = x1 * Math.sin(a) + y2 * Math.cos(a);
    return [east, up, -north];
  };
  const right = turn([Math.cos(s), -Math.sin(s), 0]);
  const top = turn([Math.sin(s), Math.cos(s), 0]);
  return { ...anglesOf(turn([0, 0, -1])), roll: Math.atan2(right[1], top[1]) / RAD };
}

/** The direction of a point in a photo, given as fractions from its top left. `fov` is top to bottom, in degrees. */
export function throughPhoto(pose: Pose, fov: number, aspect: number, u: number, v: number): Vec {
  const { right, up, forward } = axes(pose);
  const t = Math.tan((fov * RAD) / 2);
  const x = (u * 2 - 1) * t * aspect;
  const y = (1 - v * 2) * t;
  const d: Vec = [0, 1, 2].map((i) => forward[i]! + right[i]! * x + up[i]! * y) as Vec;
  const n = Math.hypot(...d);
  return [d[0] / n, d[1] / n, d[2] / n];
}

/** The other way about: where a direction lands in a photo, or null when it's behind the camera. It may be outside the edges. */
export function intoPhoto(pose: Pose, fov: number, aspect: number, d: Vec): { u: number; v: number } | null {
  const { right, up, forward } = axes(pose);
  const far = dot(d, forward);
  if (far < 0.05) return null;
  const t = Math.tan((fov * RAD) / 2);
  return { u: (dot(d, right) / far / t / aspect + 1) / 2, v: (1 - dot(d, up) / far / t) / 2 };
}

// The room's shape: someone taps where the walls meet the floor, and the phone
// was a known height above it, so how far down each tap is gives how far away
// the corner is.

export function floorPoint(yaw: number, pitch: number, cameraHeight: number): Point | null {
  if (pitch > -4) return null; // Too near level: a tiny slip would move it by metres.
  const far = cameraHeight / Math.tan(-pitch * RAD);
  return [-Math.sin(yaw * RAD) * far, -Math.cos(yaw * RAD) * far];
}
const yawOf = ([x, z]: Point) => Math.atan2(-x, -z) / RAD;

/** Corners in order round the camera, so the walls between them don't cross. */
export const inOrder = (corners: Point[]): Point[] => [...corners].sort((a, b) => yawOf(a) - yawOf(b));

/** Whether they go all the way round the camera, as a room does. */
export function closed(corners: Point[]): boolean {
  if (corners.length < 3) return false;
  const yaws = inOrder(corners).map(yawOf);
  return yaws.every((y, i) => (i + 1 < yaws.length ? yaws[i + 1]! - y : yaws[0]! + 360 - y) < 179);
}

/** Without corners a room is shown as a plain square, which looks right from where it was taken and nowhere else. */
export const PLAIN: Point[] = [[2, 2], [2, -2], [-2, -2], [-2, 2]];

export const area = (corners: Point[]) => Math.abs(corners.reduce((t, [x, z], i) => { const [a, b] = corners[(i + 1) % corners.length]!; return t + x * b - a * z; }, 0)) / 2;

export interface Hit {
  at: Point;
  far: number;
  /** The way the wall faces out of the room, as a yaw. */
  outward: number;
}
/** Where a look in some direction meets the walls. */
export function wallAt(corners: Point[], yaw: number): Hit | null {
  const [dx, , dz] = direction(yaw, 0);
  let best: Hit | null = null;
  corners.forEach(([ax, az], i) => {
    const [bx, bz] = corners[(i + 1) % corners.length]!;
    const [ex, ez] = [bx - ax, bz - az];
    const cross = dx * ez - dz * ex;
    if (Math.abs(cross) < 1e-9) return;
    const far = (ax * ez - az * ex) / cross;
    const along = (ax * dz - az * dx) / cross;
    if (far <= 0 || along < 0 || along > 1 || (best && best.far <= far)) return;
    let [nx, nz] = [ez, -ex];
    if (nx * dx + nz * dz < 0) [nx, nz] = [-nx, -nz];
    best = { at: [dx * far, dz * far], far, outward: yawOf([nx, nz]) };
  });
  return best;
}

export interface Door {
  yaw: number;
  to: string;
}
export interface PlanRoom {
  id: string;
  corners: Point[];
  doors: Door[];
}
export interface Place {
  x: number;
  z: number;
  /** Degrees to turn the room to the left. */
  turn: number;
}
export function placed({ x, z, turn }: Place, [px, pz]: Point): Point {
  const t = turn * RAD;
  return [x + px * Math.cos(t) + pz * Math.sin(t), z - px * Math.sin(t) + pz * Math.cos(t)];
}

/**
 * Puts rooms next to each other: a doorway marked from both sides is one place,
 * and its walls are back to back. Rooms that no marked doorway reaches are left out.
 */
export function layOut(rooms: PlanRoom[]): Map<string, Place> {
  const known = rooms.filter((r) => closed(r.corners));
  const places = new Map<string, Place>();
  const first = known[0];
  if (!first) return places;
  places.set(first.id, { x: 0, z: 0, turn: 0 });
  const queue = [first];
  for (let a = queue.shift(); a; a = queue.shift()) {
    const here = places.get(a.id)!;
    for (const door of a.doors) {
      const b = known.find((r) => r.id === door.to);
      const back = b?.doors.find((d) => d.to === a!.id);
      if (!b || !back || places.has(b.id)) continue;
      const mine = wallAt(a.corners, door.yaw);
      const theirs = wallAt(b.corners, back.yaw);
      if (!mine || !theirs) continue;
      const turn = wrap(mine.outward + here.turn + 180 - theirs.outward);
      const [gx, gz] = placed(here, mine.at);
      const [ox, oz] = placed({ x: 0, z: 0, turn }, theirs.at);
      places.set(b.id, { x: gx - ox, z: gz - oz, turn });
      queue.push(b);
    }
  }
  return places;
}
