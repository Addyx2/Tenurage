"use client";

import { Check, Link2, Link2Off, LoaderCircle, Plus, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";

import { aiButtonClass, Badge, buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { Grey } from "@/lib/walkthroughs/align";
import type { Box, ChangeInput, Pair } from "@/lib/walkthroughs/compare";
import { direction, intoPhoto } from "@/lib/walkthroughs/geometry";
import { apart, CHANGES, isChange, wrap } from "@/lib/walkthroughs/rules";
import { findTurn } from "@/lib/walkthroughs/turn";
import type { ViewRoom } from "@/lib/walkthroughs/view";

import type { Space } from "./space";

export interface ChangeRow {
  id: string;
  kind: string;
  what: string;
  suggested: boolean;
  byName: string;
}
export interface ComparedRoom {
  pair: Pair;
  /** Its pins are the changes, by id. */
  after: ViewRoom;
  before: ViewRoom | null;
  changes: ChangeRow[];
}
type Said = Promise<{ error?: string }>;
export interface CompareActions {
  pair: (p: Pair) => Said;
  add: (c: ChangeInput) => Said;
  save: (id: string, v: { kind: string; what: string }) => Said;
  remove: (id: string) => Said;
  spot: (roomId: string) => Promise<{ error?: string; found?: number }>;
}

/** Small grey copies of a room's level photos, to work out how two records are turned. */
async function greys(room: ViewRoom): Promise<Grey[]> {
  const canvas = document.createElement("canvas");
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  return Promise.all(room.photos.filter((p) => Math.abs(p.pitch) < 20).map(async (p) => {
    const r = await fetch(p.src);
    if (!r.ok) throw new Error(`Photo ${p.id} answered ${r.status}`);
    const height = 96;
    const width = Math.round(height * p.aspect);
    const picture = await createImageBitmap(await r.blob(), { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
    canvas.width = width;
    canvas.height = height;
    c.drawImage(picture, 0, 0);
    picture.close();
    const { data } = c.getImageData(0, 0, width, height);
    return { id: p.id, pose: p, width, height, data: Uint8ClampedArray.from({ length: width * height }, (_, i) => 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!) };
  }));
}

/** The photo that shows what a view is pointed at, and a box round the middle of it. */
function pointedAt(room: ViewRoom, at: { yaw: number; pitch: number }): { id: string; box: Box } | null {
  const p = room.photos.reduce<ViewRoom["photos"][number] | null>((a, b) => (!a || apart(b, at) < apart(a, at) ? b : a), null);
  const d = p && intoPhoto(p, room.fov, p.aspect, direction(at.yaw, at.pitch));
  if (!p || !d) return null;
  const start = (x: number) => Math.round(Math.min(800, Math.max(0, x * 1000 - 100)));
  return { id: p.id, box: [start(d.u), start(d.v), 200, 200] };
}

/** One of the two views. */
function Pane({ room, title, hold, onLook, picked, onPick }: { room: ViewRoom; title: string; hold: (s: Space | null) => void; onLook: () => void; picked: string | null; onPick: (id: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const space = useRef<Space | null>(null);
  const marks = useRef(new Map<string, HTMLElement>());
  const calls = useRef({ hold, onLook });
  calls.current = { hold, onLook };
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  // Pins change as people add to the list: only new photos need a new view.
  const first = useRef(room);
  useEffect(() => {
    let dropped = false;
    void import("./space").then(async ({ Space }) => {
      if (dropped || !canvas.current) return;
      const s = new Space(canvas.current, [{ ...first.current, doors: [] }], {
        onLoading: setLoading,
        onError: () => setFailed(true),
        onLook: () => calls.current.onLook(),
        onDraw: () => {
          for (const el of marks.current.values()) {
            const at = s.onScreen(Number(el.dataset.yaw), Number(el.dataset.pitch));
            el.style.visibility = at ? "visible" : "hidden";
            if (at) el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
          }
        },
      });
      space.current = s;
      await s.enter(first.current.id, 0);
      if (!dropped) calls.current.hold(s);
    }).catch((error) => { console.error("walkthrough:", error); setFailed(true); setLoading(false); });
    return () => { dropped = true; calls.current.hold(null); space.current?.dispose(); space.current = null; };
  }, []);
  useEffect(() => space.current?.draw(), [room.pins, picked, loading]);
  return (
    <div className="relative h-[34dvh] overflow-hidden rounded-card bg-slate-100 md:h-[56vh]">
      <canvas ref={canvas} tabIndex={0} role="img" aria-label={`${room.name}, ${title}. Drag, or use the arrow keys, to look round.`} className="block h-full w-full cursor-grab touch-none outline-none active:cursor-grabbing" />
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {room.pins.map((p) => (
          <button key={p.id} ref={(el) => { if (el) marks.current.set(p.id, el); else marks.current.delete(p.id); }} data-yaw={p.yaw} data-pitch={p.pitch} aria-label={p.name} aria-pressed={picked === p.id} onClick={() => onPick(p.id)} style={{ visibility: "hidden" }} className="group pointer-events-auto absolute left-0 top-0 flex h-8 w-8 items-center justify-center">
            <span className={cn("rounded-full border-2 border-white bg-ai-500 shadow-[0_1px_4px_rgba(0,0,0,0.5)] transition", picked === p.id ? "h-7 w-7 bg-ai-500/40" : "h-3.5 w-3.5 group-hover:scale-125")} />
          </button>
        ))}
      </div>
      <p className="absolute left-3 top-3 rounded-full bg-white/90 px-3 py-1.5 text-[13px] font-medium">{title}</p>
      {loading && !failed ? <p role="status" className="absolute left-1/2 top-1/2 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-white px-4 py-2 text-sm font-medium shadow-pop"><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> Opening the room</p> : null}
      {failed ? <p role="alert" className="absolute left-1/2 top-1/2 w-60 -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white px-5 py-4 text-center text-sm shadow-pop">The 3D view couldn&apos;t open here. Reload the page, or try another browser.</p> : null}
    </div>
  );
}

/** A room as it was beside the room as it is: turn one and the other turns with it. */
function Room({ room, earlier, titles, canSpot, actions }: { room: ComparedRoom; earlier: { id: string; name: string }[]; titles: [string, string]; canSpot: boolean; actions: CompareActions }) {
  const { pair, before, after, changes } = room;
  const was = useRef<Space | null>(null);
  const is = useRef<Space | null>(null);
  const [turn, setTurn] = useState(pair.turn);
  /** They turn together, unless someone is lining them up. */
  const [apartNow, setApart] = useState(false);
  const [guessing, setGuessing] = useState(!!before && pair.turn === null);
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [said, setSaid] = useState<{ error?: string; note?: string }>({});
  const [busy, start] = useTransition();
  const [spotting, startSpot] = useTransition();
  const together = turn !== null && !apartNow;

  const follow = (moved: Space | null, other: Space | null, by: number) => {
    if (!moved || !other || !together) return;
    const at = moved.looking;
    other.looking = { ...at, yaw: at.yaw + by };
  };
  const following = useRef(follow);
  following.current = follow;
  // Once it's known how they're turned, the earlier one faces the same way.
  useEffect(() => following.current(is.current, was.current, turn ?? 0), [turn, together]);

  const save = useRef(actions.pair);
  useEffect(() => {
    if (!before || pair.turn !== null) return;
    let dropped = false;
    void (async () => {
      const found = await Promise.all([greys(before), greys(after)]).then(([a, b]) => findTurn({ photos: a, fov: before.fov }, { photos: b, fov: after.fov })).catch(() => null);
      if (dropped) return;
      setGuessing(false);
      if (found === null) return;
      setTurn(found);
      void save.current({ ...pair, turn: found, by: "auto" });
    })();
    return () => { dropped = true; };
    // A room is worked out once: this is remounted when its other half changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lineUp = () => {
    if (!was.current || !is.current) return;
    const next = wrap(was.current.looking.yaw - is.current.looking.yaw);
    setTurn(next);
    setApart(false);
    start(async () => setSaid(await actions.pair({ ...pair, turn: next, by: "person" })));
  };
  const show = (id: string) => {
    setPicked(id);
    const [a, b] = [before?.pins.find((p) => p.id === id), after.pins.find((p) => p.id === id)];
    if (b) is.current?.face(b.yaw, b.pitch);
    else if (a && turn !== null) is.current?.face(a.yaw - turn, a.pitch);
    if (a) was.current?.face(a.yaw, a.pitch);
    else if (b && turn !== null) was.current?.face(b.yaw + turn, b.pitch);
  };
  const act = (work: Promise<{ error?: string }>, then?: () => void) => start(async () => { const r = await work; setSaid(r); if (!r.error) then?.(); });
  const kinds = Object.entries(CHANGES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>);
  const small = "text-xs text-slate-500 hover:text-slate-900";

  return (
    <>
      {before ? (
        <div className="grid gap-2 md:grid-cols-2">
          <Pane room={before} title={titles[0]} hold={(s) => { was.current = s; if (s) following.current(is.current, s, turn ?? 0); }} onLook={() => following.current(was.current, is.current, -(turn ?? 0))} picked={picked} onPick={show} />
          <Pane room={after} title={titles[1]} hold={(s) => { is.current = s; if (s) following.current(s, was.current, turn ?? 0); }} onLook={() => following.current(is.current, was.current, turn ?? 0)} picked={picked} onPick={show} />
        </div>
      ) : (
        <Pane room={after} title={titles[1]} hold={(s) => { is.current = s; }} onLook={() => {}} picked={picked} onPick={show} />
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 whitespace-nowrap text-sm text-slate-600">Compared with
          <select value={pair.before ?? ""} disabled={busy} onChange={(e) => act(actions.pair({ after: pair.after, before: e.target.value || null, turn: null, by: "person" }))} className={`${inputClass} w-auto py-1.5`}><option value="">Nothing</option>{earlier.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        </label>
        {!before ? null : guessing ? <p role="status" className="text-sm text-slate-500">Lining the two up…</p>
          : together ? <button type="button" onClick={() => setApart(true)} className={`${subtleButtonClass} py-1.5`}><Link2Off className="h-4 w-4" aria-hidden="true" /> Turn them separately</button>
          : <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-slate-600">Point both at the same thing.</p><button type="button" disabled={busy} onClick={lineUp} className={`${buttonClass} py-1.5`}><Link2 className="h-4 w-4" aria-hidden="true" /> Line them up</button></div>}
      </div>

      <section aria-label="What's changed" className="mt-4 rounded-card border border-line bg-white p-5 md:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-[-0.01em]">What&apos;s changed in the {after.name.toLowerCase()} <span className="tabular text-[13px] font-normal text-slate-500">{changes.length}</span></h2>
          {before && canSpot ? <button type="button" disabled={spotting} onClick={() => startSpot(async () => { const r = await actions.spot(after.id); setSaid(r.error ? r : r.found ? {} : { note: "Swarmp saw nothing that has changed. Look round for yourself too." }); })} className={`${aiButtonClass} py-1.5`}><Sparkles className="h-4 w-4" aria-hidden="true" /> {spotting ? "Comparing the photos…" : "Find what's changed"}</button> : null}
        </div>
        {said.error ? <p role="alert" className="mt-3 text-sm text-red-700">{said.error}</p> : said.note ? <p role="status" className="mt-3 text-sm text-slate-500">{said.note}</p> : null}
        <ul className="mt-2">
          {changes.map((c) => (
            <li key={c.id} className={cn("border-t border-slate-200 py-3 first:border-t-0", picked === c.id && "bg-slate-50")}>
              {editing === c.id ? (
                <form className="grid gap-3 sm:grid-cols-[180px_1fr]" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); act(actions.save(c.id, { kind: String(f.get("kind")), what: String(f.get("what")) }), () => setEditing(null)); }}>
                  <select name="kind" aria-label="Kind of change" defaultValue={c.kind} className={inputClass}>{kinds}</select>
                  <input name="what" aria-label="What's different" required maxLength={300} defaultValue={c.what} className={inputClass} />
                  <div className="flex gap-2 sm:col-span-2"><button disabled={busy} className={`${buttonClass} py-1.5`}>Save</button><button type="button" onClick={() => setEditing(null)} className={`${subtleButtonClass} py-1.5`}>Cancel</button></div>
                </form>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1"><button type="button" onClick={() => show(c.id)} className="min-w-0 break-words text-left text-sm font-medium hover:underline">{c.what}</button>{isChange(c.kind) ? <Badge tone={CHANGES[c.kind].tone}>{CHANGES[c.kind].label}</Badge> : null}</div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                    {c.suggested ? <button type="button" disabled={busy} onClick={() => act(actions.save(c.id, { kind: c.kind, what: c.what }))} className="inline-flex items-center gap-1 text-xs font-medium text-ai-700 hover:underline"><Check className="h-3.5 w-3.5" aria-hidden="true" /> Confirm</button> : <span className="text-xs text-slate-500">Confirmed by {c.byName}</span>}
                    <button type="button" onClick={() => setEditing(c.id)} className={small}>Edit</button>
                    <button type="button" disabled={busy} onClick={() => act(actions.remove(c.id))} className="text-xs text-slate-500 hover:text-red-600">Remove</button>
                  </div>
                </>
              )}
            </li>
          ))}
          {!changes.length ? <li className="py-3 text-sm text-slate-500">Nothing recorded.</li> : null}
        </ul>
        {adding ? (
          <form className="mt-2 grid gap-4 rounded-xl bg-slate-50 p-4" onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const [a, b] = [before && was.current ? pointedAt(before, was.current.looking) : null, is.current ? pointedAt(after, is.current.looking) : null];
            act(actions.add({ roomId: after.id, kind: String(f.get("kind")), what: String(f.get("what")), beforePhotoId: a?.id, beforeBox: a?.box, afterPhotoId: b?.id, afterBox: b?.box }), () => setAdding(false));
          }}>
            <p className="text-sm text-slate-600">Turn the {before ? "views" : "view"} so it&apos;s in the middle, then say what&apos;s different.</p>
            <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
              <div><label htmlFor="change-kind" className={labelClass}>Kind</label><select id="change-kind" name="kind" className={`mt-1 ${inputClass}`}>{kinds}</select></div>
              <div><label htmlFor="change-what" className={labelClass}>What&apos;s different</label><input id="change-what" name="what" required maxLength={300} placeholder="Burn mark on the worktop, left of the hob" className={`mt-1 ${inputClass}`} /></div>
            </div>
            <div className="flex gap-2"><button disabled={busy} className={buttonClass}>{busy ? "Saving…" : "Add it"}</button><button type="button" onClick={() => setAdding(false)} className={subtleButtonClass}>Cancel</button></div>
          </form>
        ) : <button type="button" onClick={() => setAdding(true)} className={`${subtleButtonClass} mt-2 py-1.5`}><Plus className="h-4 w-4" aria-hidden="true" /> Add a change</button>}
      </section>
    </>
  );
}

export function Compare({ rooms, earlier, titles, canSpot, actions }: { rooms: ComparedRoom[]; earlier: { id: string; name: string }[]; titles: [string, string]; canSpot: boolean; actions: CompareActions }) {
  const [current, setCurrent] = useState(rooms[0]!.after.id);
  const room = rooms.find((r) => r.after.id === current) ?? rooms[0]!;
  return (
    <>
      <nav aria-label="Rooms" className="-mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 pb-1">
        {rooms.map((r) => <button key={r.after.id} type="button" aria-current={r === room ? "true" : undefined} onClick={() => setCurrent(r.after.id)} className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm", r === room ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600")}>{r.after.name}{r.changes.length ? <span className="tabular opacity-60"> {r.changes.length}</span> : null}</button>)}
      </nav>
      <Room key={`${room.after.id}-${room.pair.before}`} room={room} earlier={earlier} titles={titles} canSpot={canSpot} actions={actions} />
    </>
  );
}
