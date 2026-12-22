"use client";

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera, Check, LoaderCircle, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { cn } from "@/lib/utils";
import { USUAL_FOV, type Fit, type Grey } from "@/lib/walkthroughs/align";
import { AIM, apart, planShots, ROOM_NAMES, wrap, type Plan, type Shot } from "@/lib/walkthroughs/rules";

import { Sending } from "./sending";
import { useCamera, type Taken } from "./useCamera";

type Step = "ready" | "starting" | "shooting" | "joining" | "done" | "failed";
const STILL = 9; // Degrees a second: any faster and the photo blurs.
const HOLD_MS = 320;

/** Photographs a room: turn on the spot, and each photo takes itself when the phone points the right way. */
export function Capture({ walkthroughId, address, room, taken }: { walkthroughId: string; address: string; room?: { id: string; name: string }; taken: string[] }) {
  const router = useRouter();
  const camera = useCamera();
  const [step, setStep] = useState<Step>("ready");
  const [name, setName] = useState(room?.name ?? ROOM_NAMES.find((n) => !taken.includes(n)) ?? "");
  const [error, setError] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [next, setNext] = useState(0);
  const [flash, setFlash] = useState(0);
  const [hint, setHint] = useState<{ words: string; way?: "left" | "right" | "up" | "down" }>({ words: "" });
  const [arrived, setArrived] = useState(0);
  const [roomId, setRoomId] = useState("");
  const dot = useRef<HTMLDivElement>(null);
  const startYaw = useRef<number | null>(null);
  const sending = useRef<Sending | null>(null);
  const greys = useRef<(Omit<Grey, "id"> & { shot: number })[]>([]);
  const { pose, take, on } = camera;
  const back = `/walkthroughs/${walkthroughId}`;

  const fail = (message: string) => {
    if (sending.current) sending.current.stopped = true;
    camera.stop();
    setError(message);
    setStep("failed");
  };
  const failNow = useRef(fail);
  failNow.current = fail;

  async function begin() {
    setError("");
    setStep("starting");
    const problem = await camera.start({ motion: true });
    if (problem) {
      setError(problem);
      return setStep("ready");
    }
    const r = (await fetch("/api/walkthroughs/rooms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ walkthroughId, name, roomId: room?.id }) }).then((x) => x.json()).catch(() => ({ ok: false, error: "The connection dropped. Try again." }))) as { ok: true; roomId: string; plan: Plan } | { ok: false; error: string };
    if (!r.ok) {
      camera.stop();
      setError(r.error);
      return setStep("ready");
    }
    greys.current = [];
    setArrived(0);
    sending.current = new Sending(r.roomId, () => setArrived(sending.current?.arrived ?? 0));
    setRoomId(r.roomId);
    setShots(planShots(r.plan));
    setNext(0);
    setStep("shooting");
  }

  // Watches where the phone points, and takes the next photo once it's there and still.
  useEffect(() => {
    if (step !== "shooting" || !on || next >= shots.length) return;
    const wanted = shots[next]!;
    let start = startYaw.current;
    let steady = 0;
    let last = pose.current;
    let busy = false;
    let frame = 0;
    const look = () => {
      frame = requestAnimationFrame(look);
      const p = pose.current;
      if (!p || busy) return;
      // The first photo can face anywhere: every other one is measured from it.
      const from = next === 0 ? p.yaw : (start ?? p.yaw);
      const here = { yaw: wrap(p.yaw - from), pitch: p.pitch };
      const across = wrap(wanted.yaw - here.yaw);
      const up = wanted.pitch - here.pitch;
      const el = dot.current;
      if (el) {
        // About where the spot to aim at is in the live picture.
        const per = el.parentElement!.clientHeight / USUAL_FOV;
        const reach = (n: number, most: number) => Math.max(-most, Math.min(most, n));
        const x = reach(-across * Math.cos((here.pitch * Math.PI) / 180) * per, el.parentElement!.clientWidth / 2 - 36);
        const y = reach(-up * per, el.parentElement!.clientHeight * 0.32);
        el.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
      }
      const off = apart(here, wanted);
      const tilted = Math.abs(p.roll) > 12 && Math.abs(p.pitch) < 70;
      const speed = last && p.at > last.at ? (apart(p, last) / (p.at - last.at)) * 1000 : 0;
      if (last !== p) last = p;
      const words = tilted ? { words: "Hold the phone upright" } : off <= AIM ? { words: "Hold still" } : Math.abs(up) > 12 ? { words: up > 0 ? "Tilt up" : "Tilt down", way: up > 0 ? ("up" as const) : ("down" as const) } : { words: across > 0 ? "Turn left" : "Turn right", way: across > 0 ? ("left" as const) : ("right" as const) };
      setHint((h) => (h.words === words.words ? h : words));
      if (off > AIM || tilted || speed > STILL) { steady = 0; return; }
      steady ||= performance.now();
      if (performance.now() - steady < HOLD_MS) return;
      busy = true;
      void take().then((t) => {
        if (!t || !sending.current) return failNow.current("The camera stopped. Start the room again.");
        if (next === 0) start = startYaw.current = t.pose.yaw;
        const yaw = wrap(t.pose.yaw - start!);
        // It moved as the photo was taken: carry on waiting.
        if (apart({ yaw, pitch: t.pose.pitch }, wanted) > AIM * 2) { busy = false; steady = 0; return; }
        greys.current.push({ shot: next, pose: { yaw, pitch: t.pose.pitch, roll: t.pose.roll }, ...t.grey });
        sending.current.add(next, yaw, t).catch((e: Error) => failNow.current(e.message));
        navigator.vibrate?.(30);
        setFlash((n) => n + 1);
        setNext(next + 1);
      });
    };
    frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [step, on, next, shots, pose, take]);

  // The last one is taken: wait for them all to arrive, and join them up.
  useEffect(() => {
    if (step !== "shooting" || !shots.length || next < shots.length) return;
    setStep("joining");
    camera.stop();
    const s = sending.current!;
    void (async () => {
      const [fit, sent] = await Promise.all([joinUp(greys.current.filter((g) => !shots[g.shot]!.check).map((g) => ({ ...g, id: String(g.shot) }))), s.all()]);
      const photos = Object.fromEntries(sent.flatMap((x) => (fit.photos[x.shot] ? [[x.photoId, fit.photos[x.shot]!]] : [])));
      for (let i = 0; ; i++) {
        const r = (await fetch(`/api/walkthroughs/rooms/${roomId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fov: fit.fov, photos }) }).then((x) => x.json()).catch(() => null)) as { ok: boolean; error?: string } | null;
        if (r?.ok) break;
        if (r || i >= 5) throw new Error(r?.error ?? "The connection dropped before the room was finished.");
        await new Promise((d) => setTimeout(d, 1000 * 2 ** i));
      }
      setStep("done");
    })().catch((e: Error) => failNow.current(e.message));
  }, [step, next, shots, roomId, camera]);

  // Leaving part-way loses the room, so ask first.
  useEffect(() => {
    if (step !== "shooting" && step !== "joining") return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [step]);

  const check = shots[next]?.check;
  const Way = hint.way ? { left: ArrowLeft, right: ArrowRight, up: ArrowUp, down: ArrowDown }[hint.way] : null;
  const live = step === "shooting" || step === "starting";

  return (
    <div className={cn("fixed inset-0 z-[70] flex flex-col", live ? "bg-black text-white" : "overflow-y-auto bg-white")}>
      <video ref={camera.video} playsInline muted aria-label="The camera" className={cn("absolute inset-0 h-full w-full object-cover", !live && "hidden")} />
      {step === "shooting" ? (
        <>
          <div aria-hidden="true" key={flash} className={cn("pointer-events-none absolute inset-0 bg-white opacity-0", flash > 0 && "motion-safe:animate-[ping_0.25s_ease-out_1]")} />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <div className={cn("absolute left-1/2 top-1/2 h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px]", hint.words === "Hold still" ? "border-emerald-400" : "border-white/80")} />
            <div ref={dot} className="absolute left-1/2 top-1/2 h-12 w-12 rounded-full bg-white/90 shadow-[0_0_0_4px_rgba(0,0,0,0.35)]" />
          </div>
          <header className="relative flex items-center justify-between gap-3 bg-gradient-to-b from-black/60 to-transparent px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))]">
            <p className="text-sm font-medium">{name}</p>
            <button type="button" aria-label="Stop" onClick={() => { if (window.confirm("Stop? This room's photos won't be kept.")) fail("You stopped before the room was finished."); }} className="rounded-full bg-black/50 p-2"><X className="h-5 w-5" /></button>
          </header>
          <footer className="relative mt-auto bg-gradient-to-t from-black/70 to-transparent px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-14">
            <p role="status" className="flex items-center justify-center gap-2 text-center text-2xl font-semibold">{Way ? <Way className="h-7 w-7" aria-hidden="true" /> : null}{hint.words}</p>
            <p className="mt-1 text-center text-sm text-white/80">{check ? "A last look back, picked at random, to show this is live." : "Put the white dot in the ring. Stay on one spot and turn round it."}</p>
            <div role="progressbar" aria-label="Photos taken" aria-valuemin={0} aria-valuemax={shots.length} aria-valuenow={next} className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/25"><div className="h-full rounded-full bg-white transition-[width]" style={{ width: `${(next / shots.length) * 100}%` }} /></div>
            <p className="tabular mt-2 text-center text-xs text-white/70">{next} of {shots.length} taken, {arrived} saved</p>
          </footer>
        </>
      ) : step === "starting" ? (
        <p role="status" className="relative m-auto inline-flex items-center gap-2 rounded-full bg-black/60 px-4 py-2 text-sm"><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> Opening the camera</p>
      ) : (
        <div className="mx-auto w-full max-w-md px-5 pb-10 pt-[max(1.25rem,env(safe-area-inset-top))]">
          <Link href={back} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> {address}</Link>
          {step === "ready" ? (
            <>
              <h1 className="headline mt-6 text-4xl">{room ? `Take ${room.name} again.` : "Photograph a room."}</h1>
              {room ? <p className="mt-3 text-sm text-slate-600">The photos you have of it now are deleted when you start.</p> : null}
              <ol className="mt-6 space-y-3 text-[15px] text-slate-700">
                {["Stand in the middle of the room and hold the phone upright at chest height.", "Turn slowly on the spot. Keep the phone over the same place, as if it were on a pole.", "Each photo takes itself when the white dot is in the ring. A room is 30 photos and takes about three minutes."].map((t, i) => <li key={t} className="flex gap-3"><span className="tabular flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">{i + 1}</span>{t}</li>)}
              </ol>
              <form className="mt-6" onSubmit={(e) => { e.preventDefault(); void begin(); }}>
                <label htmlFor="room-name" className={labelClass}>Which room</label>
                <input id="room-name" list="room-names" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={`mt-1 ${inputClass}`} />
                <datalist id="room-names">{ROOM_NAMES.filter((n) => !taken.includes(n)).map((n) => <option key={n} value={n} />)}</datalist>
                {error ? <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
                <button className={`${buttonClass} mt-5 w-full py-3`}><Camera className="h-4 w-4" /> Open the camera</button>
              </form>
              <p className="mt-4 text-xs text-slate-500">Your browser will ask to use the camera, motion and location. Tenurage keeps where and when each photo was taken, to show it was taken here. You can say no to location, and the record will say it isn&apos;t known. Try to leave people, post and anything private out of view.</p>
            </>
          ) : step === "joining" ? (
            <div role="status" className="mt-24 text-center">
              <LoaderCircle className="mx-auto h-8 w-8 animate-spin text-slate-400" aria-hidden="true" />
              <h1 className="headline mt-5 text-3xl">Joining the photos up.</h1>
              <p className="tabular mt-3 text-sm text-slate-500">{arrived} of {shots.length} saved. Keep this page open.</p>
            </div>
          ) : step === "done" ? (
            <div className="mt-16">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><Check className="h-6 w-6" aria-hidden="true" /></span>
              <h1 className="headline mt-5 text-4xl">{name} is done.</h1>
              <p className="mt-3 text-[15px] text-slate-600">Mark its corners to give it its real shape, or carry on to the next room and do that later from a computer.</p>
              <div className="mt-6 grid gap-2">
                <button type="button" onClick={() => { window.location.href = `${back}/capture`; }} className={`${buttonClass} py-3`}>Photograph another room</button>
                <Link href={`${back}/rooms/${roomId}`} className={`${subtleButtonClass} py-3`}>Mark the corners</Link>
                <Link href={`${back}/capture?room=${roomId}&closeup=1`} className={`${subtleButtonClass} py-3`}>Photograph an item up close</Link>
                <button type="button" onClick={() => { router.push(back); router.refresh(); }} className={`${subtleButtonClass} py-3`}>Finish for now</button>
              </div>
            </div>
          ) : (
            <div className="mt-16">
              <h1 className="headline text-4xl">That room isn&apos;t finished.</h1>
              <p role="alert" className="mt-3 text-[15px] text-slate-600">{error}</p>
              <div className="mt-6 grid gap-2">
                <button type="button" onClick={() => { window.location.href = `${back}/capture${roomId ? `?room=${roomId}` : ""}`; }} className={`${buttonClass} py-3`}>Start it again</button>
                <button type="button" onClick={() => { router.push(back); router.refresh(); }} className={`${subtleButtonClass} py-3`}>Leave it for now</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function joinUp(greys: Grey[]): Promise<Fit> {
  return new Promise((done, failed) => {
    const worker = new Worker(new URL("./align.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<Fit>) => { done(e.data); worker.terminate(); };
    worker.onerror = () => { failed(new Error("The photos couldn't be joined up on this phone.")); worker.terminate(); };
    worker.postMessage(greys);
  });
}

/** One photo of one thing: a serial number, a maker's label or some damage. */
export function CloseUp({ walkthroughId, address, room, add }: { walkthroughId: string; address: string; room: { id: string; name: string }; add: (input: { roomId: string; photoId: string; name: string; condition: string }) => Promise<{ error?: string }> }) {
  const camera = useCamera();
  const [step, setStep] = useState<"ready" | "live" | "saving" | "name">("ready");
  const [error, setError] = useState("");
  const [picture, setPicture] = useState("");
  const [photoId, setPhotoId] = useState("");
  const [count, setCount] = useState(0);
  const back = `/walkthroughs/${walkthroughId}`;
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture); }, [picture]);

  async function open() {
    setError("");
    setStep("live");
    const problem = await camera.start({ motion: false });
    if (problem) { setError(problem); setStep("ready"); }
  }
  async function shoot() {
    const t: Taken | null = await camera.take();
    if (!t) return;
    camera.stop();
    setPicture(URL.createObjectURL(t.blob));
    setStep("saving");
    try {
      setPhotoId((await new Sending(room.id, () => {}).add(-1, 0, t)).photoId);
      setStep("name");
    } catch (e) {
      setError((e as Error).message);
      setStep("ready");
    }
  }
  return (
    <div className={cn("fixed inset-0 z-[70] flex flex-col", step === "live" ? "bg-black" : "overflow-y-auto bg-white")}>
      <video ref={camera.video} playsInline muted aria-label="The camera" className={cn("absolute inset-0 h-full w-full object-contain", step !== "live" && "hidden")} />
      {step === "live" ? (
        <div className="relative mt-auto flex items-center justify-center gap-8 pb-[max(2rem,env(safe-area-inset-bottom))]">
          <button type="button" aria-label="Take the photo" disabled={!camera.on} onClick={() => void shoot()} className="h-[72px] w-[72px] rounded-full border-4 border-white bg-white/90 shadow-[0_0_0_3px_rgba(0,0,0,0.4)] disabled:opacity-40" />
          <button type="button" aria-label="Close the camera" onClick={() => { camera.stop(); setStep("ready"); }} className="absolute right-6 rounded-full bg-black/60 p-3 text-white"><X className="h-5 w-5" /></button>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-md px-5 pb-10 pt-[max(1.25rem,env(safe-area-inset-top))]">
          <Link href={back} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> {address}</Link>
          <h1 className="headline mt-6 text-4xl">{step === "name" ? "What is it?" : "One item, up close."}</h1>
          <p className="mt-3 text-[15px] text-slate-600">{room.name}. {step === "name" ? "" : "Get the maker's label or serial number in, or any damage."}</p>
          {count && step === "ready" ? <p role="status" className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Saved. {count === 1 ? "1 item" : `${count} items`} added.</p> : null}
          {picture && step !== "ready" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={picture} alt="The photo just taken" className="mt-5 max-h-[40dvh] rounded-card object-contain" />
          ) : null}
          {step === "saving" ? <p role="status" className="mt-4 text-sm text-slate-500">Saving the photo…</p> : null}
          {step === "name" ? (
            <form className="mt-5 grid gap-4" onSubmit={async (e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const r = await add({ roomId: room.id, photoId, name: String(form.get("name")), condition: String(form.get("condition")) });
              if (r.error) return setError(r.error);
              setCount(count + 1); setError(""); setStep("ready");
            }}>
              <div><label htmlFor="item-name" className={labelClass}>Name</label><input id="item-name" name="name" required maxLength={120} placeholder="Bosch washing machine" className={`mt-1 ${inputClass}`} /></div>
              <div><label htmlFor="item-condition" className={labelClass}>Condition (optional)</label><input id="item-condition" name="condition" maxLength={300} placeholder="Good, small dent on the door" className={`mt-1 ${inputClass}`} /></div>
              <button className={`${buttonClass} py-3`}>Save the item</button>
            </form>
          ) : null}
          {error ? <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
          {step === "ready" ? <div className="mt-6 grid gap-2"><button type="button" onClick={() => void open()} className={`${buttonClass} py-3`}><Camera className="h-4 w-4" /> Open the camera</button><Link href={back} className={`${subtleButtonClass} py-3`}>Back to the walkthrough</Link></div> : null}
        </div>
      )}
    </div>
  );
}
