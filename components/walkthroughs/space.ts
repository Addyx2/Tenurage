import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import { anglesOf, axes, closed, direction, layOut, PLAIN, placed, wallAt, type Place, type Point } from "@/lib/walkthroughs/geometry";
import type { ViewRoom } from "@/lib/walkthroughs/view";

// The rooms in 3D. A room's photos were all taken from one spot, so they're
// first laid over a sphere round it (a cube map), and then thrown from that
// spot onto the room's real walls, floor and ceiling. From where the phone was
// it looks exactly like the photos; from anywhere else it's a model of the
// room, right for the walls and floor, and flattened for what stands in it.

export interface SpaceEvents {
  onRoom?: (id: string) => void;
  onLoading?: (loading: boolean) => void;
  onError?: () => void;
  /** A tap that wasn't a drag: which way, in the room's own angles. */
  onTap?: (at: { yaw: number; pitch: number }) => void;
  /** Someone turned or zoomed the view, rather than the page doing it. */
  onLook?: () => void;
  /** After each picture is drawn, to move labels along with it. */
  onDraw?: () => void;
}

const FULL = 1024;
const SMALL = 512;
/** Rooms kept at full detail: each takes about 25 MB. */
const KEEP = 4;

const throughVert = "varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }";
const photoMaterial = (map: THREE.Texture, light: number) =>
  new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, light: { value: light } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    // Counts for most in its middle, so where photos overlap each gives way to the other.
    fragmentShader: "uniform sampler2D map; uniform float light; varying vec2 vUv; void main() { vec2 e = min(vUv, 1.0 - vUv) * 2.0; float w = pow(e.x * e.y, 8.0) + 0.000001; gl_FragColor = vec4(texture2D(map, vUv).rgb * light * w, w); }",
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide,
  });

interface Built {
  room: ViewRoom;
  group: THREE.Group;
  lid: THREE.Mesh;
  material: THREE.ShaderMaterial;
}

export class Space {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(75, 1, 0.05, 200);
  private orbit: OrbitControls;
  private built = new Map<string, Built>();
  private maps = new Map<string, { target: THREE.WebGLCubeRenderTarget; size: number; used: number }>();
  private baking = new Map<string, Promise<void>>();
  private places: Map<string, Place>;
  private outline = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xe5582a, depthTest: false, transparent: true }));
  private yaw = 0;
  private pitch = 0;
  private queued = 0;
  private gone = false;
  private moving = 0;
  private watch: ResizeObserver;
  private off: (() => void)[] = [];
  current = "";
  above = false;

  constructor(private canvas: HTMLCanvasElement, private rooms: ViewRoom[], private events: SpaceEvents = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.scene.background = new THREE.Color(0xf2f2f2);
    this.places = layOut(rooms);
    this.outline.renderOrder = 10;
    this.outline.frustumCulled = false;
    this.scene.add(this.outline);
    for (const r of rooms) this.build(r);
    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.enabled = false;
    this.orbit.enableDamping = false;
    this.orbit.maxPolarAngle = Math.PI * 0.45;
    this.orbit.addEventListener("change", () => this.draw());
    this.listen();
    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(canvas.parentElement!);
    this.resize();
  }

  /** Whether there's enough marked to see the property from above. */
  get hasPlan() {
    return this.places.size > 0;
  }
  private placeOf = (id: string): Place => this.places.get(id) ?? { x: 0, z: 0, turn: 0 };
  private roomOf = (id: string) => this.rooms.find((r) => r.id === id)!;

  private build(room: ViewRoom) {
    const material = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, ready: { value: 0 } },
      vertexShader: throughVert,
      fragmentShader: "uniform samplerCube map; uniform float ready; varying vec3 vAt; void main() { gl_FragColor = vec4(mix(vec3(0.9), textureCube(map, vAt).rgb, ready), 1.0); }",
    });
    const corners = closed(room.corners) ? room.corners : PLAIN;
    const [low, high] = [-room.cameraHeight, room.ceiling - room.cameraHeight];
    const walls: number[] = [];
    corners.forEach(([ax, az], i) => {
      const [bx, bz] = corners[(i + 1) % corners.length]!;
      walls.push(ax, low, az, bx, high, bz, bx, low, bz, ax, low, az, ax, high, az, bx, high, bz);
    });
    // A shape is drawn flat, facing up its own z; -z on the plan is up the page.
    const flat = new THREE.ShapeGeometry(new THREE.Shape(corners.map(([x, z]) => new THREE.Vector2(x, -z))));
    const at = flat.getAttribute("position");
    const index = [...flat.getIndex()!.array];
    const level = (y: number, up: boolean) => {
      const out: number[] = [];
      for (let i = 0; i < index.length; i += 3) for (const k of up ? [0, 1, 2] : [0, 2, 1]) out.push(at.getX(index[i + k]!), y, -at.getY(index[i + k]!));
      return out;
    };
    const mesh = (points: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
      return new THREE.Mesh(g, material);
    };
    const group = new THREE.Group();
    const lid = mesh(level(high, false));
    group.add(mesh(walls), mesh(level(low, true)), lid);
    const p = this.placeOf(room.id);
    group.position.set(p.x, room.cameraHeight, p.z);
    group.rotation.y = THREE.MathUtils.degToRad(p.turn);
    group.visible = false;
    this.scene.add(group);
    this.built.set(room.id, { room, group, lid, material });
  }

  /** Lays the room's photos over a cube map, unless it has one that's good enough. */
  private bake(id: string, size: number): Promise<void> {
    const have = this.maps.get(id);
    if (have && have.size >= size) {
      have.used = performance.now();
      return Promise.resolve();
    }
    const key = `${id}:${size}`;
    const going = this.baking.get(key);
    if (going) return going;
    const work = this.bakeNow(id, size).finally(() => this.baking.delete(key));
    this.baking.set(key, work);
    return work;
  }

  private async bakeNow(id: string, size: number) {
    const { room, material } = this.built.get(id)!;
    const tall = size === FULL ? 768 : 384;
    const pictures = await Promise.all(room.photos.map(async (p) => {
      const r = await fetch(p.src);
      if (!r.ok) throw new Error(`Photo ${p.id} answered ${r.status}`);
      return createImageBitmap(await r.blob(), { resizeHeight: tall, resizeWidth: Math.round(tall * p.aspect), resizeQuality: "medium", imageOrientation: "flipY" });
    }));
    if (this.gone) return pictures.forEach((b) => b.close());
    const sphere = new THREE.Scene();
    const t = Math.tan(THREE.MathUtils.degToRad(room.fov / 2));
    const used: { dispose: () => void }[] = [];
    room.photos.forEach((p, i) => {
      const texture = new THREE.Texture(pictures[i] as unknown as HTMLImageElement);
      texture.flipY = false;
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      texture.needsUpdate = true;
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2 * t * p.aspect, 2 * t), photoMaterial(texture, p.light));
      const { right, up, forward } = axes(p);
      quad.matrixAutoUpdate = false;
      quad.matrix.makeBasis(new THREE.Vector3(...right), new THREE.Vector3(...up), new THREE.Vector3(...forward).negate()).setPosition(new THREE.Vector3(...forward));
      quad.frustumCulled = false;
      sphere.add(quad);
      used.push(texture, quad.geometry, quad.material);
    });
    // First everything added up, then shared out by how much each counted.
    const sums = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, depthBuffer: false });
    const target = new THREE.WebGLCubeRenderTarget(size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const share = new THREE.Scene();
    const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({
      uniforms: { sums: { value: sums.texture } }, side: THREE.BackSide, depthTest: false, depthWrite: false,
      vertexShader: throughVert,
      // Straight up and down, where no photo reaches, is a plain grey.
      fragmentShader: "uniform samplerCube sums; varying vec3 vAt; void main() { vec4 s = textureCube(sums, vAt); gl_FragColor = vec4(s.a > 0.0 ? s.rgb / s.a : vec3(0.72), 1.0); }",
    }));
    share.add(box);
    const colour = this.renderer.getClearColor(new THREE.Color());
    const alpha = this.renderer.getClearAlpha();
    this.renderer.setClearColor(0x000000, 0);
    new THREE.CubeCamera(0.01, 10, sums).update(this.renderer, sphere);
    new THREE.CubeCamera(0.01, 10, target).update(this.renderer, share);
    this.renderer.setClearColor(colour, alpha);
    for (const x of [...used, sums, box.geometry, box.material as THREE.Material]) x.dispose();
    pictures.forEach((b) => b.close());
    this.maps.get(id)?.target.dispose();
    this.maps.set(id, { target, size, used: performance.now() });
    material.uniforms.map!.value = target.texture;
    material.uniforms.ready!.value = 1;
    this.forget();
    this.draw();
  }

  private forget() {
    const full = [...this.maps].filter(([id, m]) => m.size === FULL && id !== this.current).sort((a, b) => a[1].used - b[1].used);
    for (const [id, m] of full.slice(0, Math.max(0, full.length - KEEP + 1))) {
      m.target.dispose();
      this.maps.delete(id);
      const { material } = this.built.get(id)!;
      material.uniforms.map!.value = null;
      material.uniforms.ready!.value = 0;
    }
  }

  private async loading<T>(work: Promise<T>): Promise<boolean> {
    this.events.onLoading?.(true);
    try {
      await work;
      return !this.gone;
    } catch (error) {
      console.error("walkthrough:", error);
      if (!this.gone) this.events.onError?.();
      return false;
    } finally {
      if (!this.gone) this.events.onLoading?.(false);
    }
  }

  /** Goes into a room, through the doorway when there is one between them. */
  async enter(id: string, facing?: number) {
    const turn = ++this.moving;
    if (!(await this.loading(this.bake(id, FULL))) || turn !== this.moving) return;
    const from = this.current;
    const room = this.roomOf(id);
    const to = this.placeOf(id);
    const end = new THREE.Vector3(to.x, room.cameraHeight, to.z);
    const joined = !this.above && from && from !== id && this.places.has(from) && this.places.has(id);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.above = false;
    this.orbit.enabled = false;
    this.current = id;
    this.show(joined && !calm ? [from, id] : [id]);
    if (joined && !calm) {
      const start = this.camera.position.clone();
      const door = this.roomOf(from).doors.find((d) => d.to === id);
      const hit = door && wallAt(this.roomOf(from).corners, door.yaw);
      const [dx, dz] = hit ? placed(this.placeOf(from), hit.at) : [(start.x + end.x) / 2, (start.z + end.z) / 2];
      const path = new THREE.CatmullRomCurve3([start, new THREE.Vector3(dx, (start.y + end.y) / 2, dz), end]);
      await this.animate(1100, (k) => this.camera.position.copy(path.getPoint(k)), turn);
      if (turn !== this.moving || this.gone) return;
    } else {
      this.yaw = (facing ?? room.doors[0]?.yaw ?? 0) + to.turn + (facing === undefined && room.doors[0] ? 180 : 0);
      this.pitch = -6;
    }
    this.camera.position.copy(end);
    this.camera.fov = 75;
    this.show([id]);
    this.resize();
    this.events.onRoom?.(id);
    // The rooms next door, so going through is quick.
    for (const d of room.doors.slice(0, KEEP - 1)) if (this.built.has(d.to)) await this.bake(d.to, FULL).catch(() => {});
  }

  /** Looks down on every room that has been placed, with the ceilings off. */
  async lookDown() {
    const turn = ++this.moving;
    const ids = [...this.places.keys()];
    const all = (async () => { for (const id of ids) await this.bake(id, SMALL); })();
    if (!(await this.loading(all)) || turn !== this.moving) return;
    this.above = true;
    this.show(ids);
    const box = new THREE.Box3();
    for (const id of ids) box.expandByObject(this.built.get(id)!.group);
    const middle = box.getCenter(new THREE.Vector3());
    const reach = box.getSize(new THREE.Vector3()).length() / 2;
    this.camera.fov = 40;
    const back = (reach / Math.sin(THREE.MathUtils.degToRad(20))) * Math.max(1, 1 / this.camera.aspect) * 0.92;
    this.orbit.target.copy(middle);
    this.camera.position.copy(middle).add(new THREE.Vector3(0.35, 1, 0.75).normalize().multiplyScalar(back));
    this.orbit.minDistance = reach * 0.6;
    this.orbit.maxDistance = back * 1.8;
    this.orbit.enabled = true;
    this.resize();
    this.orbit.update();
    this.draw();
  }

  private show(ids: string[]) {
    for (const [id, b] of this.built) {
      b.group.visible = ids.includes(id);
      b.lid.visible = !this.above;
    }
    this.draw();
  }

  /** Draws the room's edges as they'd be with these corners. */
  setOutline(corners: Point[], cameraHeight: number, ceiling: number) {
    const p = this.placeOf(this.current);
    const at = (c: Point, y: number) => { const [x, z] = placed(p, c); return [x, this.roomOf(this.current).cameraHeight - cameraHeight + y, z]; };
    const lines: number[] = [];
    corners.forEach((c, i) => {
      if (corners.length > 1 && (i < corners.length - 1 || corners.length > 2)) {
        const next = corners[(i + 1) % corners.length]!;
        for (const y of [0, ceiling]) lines.push(...at(c, y), ...at(next, y));
      }
      lines.push(...at(c, 0), ...at(c, ceiling));
    });
    this.outline.geometry.dispose();
    this.outline.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
    this.draw();
  }

  /** Turns to face something in the room. */
  face(yaw: number, pitch: number) {
    this.yaw = yaw + this.placeOf(this.current).turn;
    this.pitch = Math.max(-85, Math.min(85, pitch));
    this.draw();
  }

  /** Which way it faces, in the room's own angles, and how wide it sees. */
  get looking() {
    return { yaw: this.yaw - this.placeOf(this.current).turn, pitch: this.pitch, fov: this.camera.fov };
  }
  set looking({ yaw, pitch, fov }: { yaw: number; pitch: number; fov: number }) {
    if (fov !== this.camera.fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.face(yaw, pitch);
  }

  /** Where something in this direction is on the canvas, or null when it's out of sight. */
  onScreen(yaw: number, pitch: number): { x: number; y: number } | null {
    if (this.above) return null;
    const v = new THREE.Vector3(...direction(yaw + this.placeOf(this.current).turn, pitch)).add(this.camera.position);
    return this.project(v);
  }
  /** Where a room's middle is on the canvas, from above. */
  roomOnScreen(id: string): { x: number; y: number } | null {
    const p = this.places.get(id);
    return p && this.above ? this.project(new THREE.Vector3(p.x, 0.2, p.z)) : null;
  }
  private project(v: THREE.Vector3) {
    const n = v.project(this.camera);
    if (n.z > 1 || Math.abs(n.x) > 1 || Math.abs(n.y) > 1) return null;
    return { x: ((n.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - n.y) / 2) * this.canvas.clientHeight };
  }

  private listen() {
    const c = this.canvas;
    const on = <K extends keyof HTMLElementEventMap>(name: K, f: (e: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) => {
      c.addEventListener(name, f, options);
      this.off.push(() => c.removeEventListener(name, f, options));
    };
    const fingers = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    const zoom = (by: number) => {
      this.camera.fov = Math.max(30, Math.min(90, this.camera.fov * by));
      this.resize();
      this.events.onLook?.();
    };
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a!.x - b!.x, a!.y - b!.y); };
    on("pointerdown", (e) => {
      if (this.above) return;
      if (!fingers.size) travelled = 0;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      c.setPointerCapture(e.pointerId);
    });
    on("pointermove", (e) => {
      const was = fingers.get(e.pointerId);
      if (this.above || !was) return;
      const before = fingers.size === 2 ? spread() : 0;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      travelled += Math.hypot(e.clientX - was.x, e.clientY - was.y);
      if (fingers.size === 2) return zoom(before / Math.max(1, spread()));
      if (fingers.size > 2) return;
      const perPixel = this.camera.fov / c.clientHeight;
      this.yaw += (e.clientX - was.x) * perPixel;
      this.pitch = Math.max(-85, Math.min(85, this.pitch + (e.clientY - was.y) * perPixel));
      this.draw();
      this.events.onLook?.();
    });
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId) || this.above || fingers.size || travelled > 8 || e.type === "pointercancel") return;
      const box = c.getBoundingClientRect();
      const d = new THREE.Vector3(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
      const { yaw, pitch } = anglesOf([d.x, d.y, d.z]);
      this.events.onTap?.({ yaw: yaw - this.placeOf(this.current).turn, pitch });
    };
    on("pointerup", up);
    on("pointercancel", up);
    on("wheel", (e) => {
      if (this.above) return;
      e.preventDefault();
      zoom(Math.exp(e.deltaY * 0.001));
    }, { passive: false });
    on("keydown", (e) => {
      const step = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key];
      if (!step || this.above) return;
      e.preventDefault();
      this.yaw += step[0]!;
      this.pitch = Math.max(-85, Math.min(85, this.pitch + step[1]!));
      this.draw();
      this.events.onLook?.();
    });
    const lost = () => this.events.onError?.();
    c.addEventListener("webglcontextlost", lost);
    this.off.push(() => c.removeEventListener("webglcontextlost", lost));
  }

  private animate(ms: number, step: (k: number) => void, turn: number): Promise<void> {
    return new Promise((done) => {
      const began = performance.now();
      const next = (now: number) => {
        if (this.gone || turn !== this.moving) return done();
        const k = Math.min(1, Math.max(0, (now - began) / ms));
        step(k * k * (3 - 2 * k));
        this.render();
        if (k < 1) requestAnimationFrame(next);
        else done();
      };
      requestAnimationFrame(next);
    });
  }

  private resize() {
    const box = this.canvas.parentElement!;
    if (!box.clientWidth || !box.clientHeight) return;
    this.renderer.setSize(box.clientWidth, box.clientHeight, false);
    this.camera.aspect = box.clientWidth / box.clientHeight;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  /** Draws once, before the next frame: nothing runs while nothing moves. */
  draw() {
    if (this.gone || this.queued) return;
    this.queued = requestAnimationFrame(() => {
      this.queued = 0;
      this.render();
    });
  }
  private render() {
    if (this.gone) return;
    if (!this.above) this.camera.rotation.set(THREE.MathUtils.degToRad(this.pitch), THREE.MathUtils.degToRad(this.yaw), 0, "YXZ");
    this.outline.visible = !this.above;
    this.camera.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
    this.events.onDraw?.();
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.queued);
    this.watch.disconnect();
    this.off.forEach((f) => f());
    this.orbit.dispose();
    for (const m of this.maps.values()) m.target.dispose();
    for (const b of this.built.values()) b.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    for (const b of this.built.values()) b.material.dispose();
    this.outline.geometry.dispose();
    this.renderer.dispose();
  }
}
