"use client";

import { Box, DoorOpen, Eye, LoaderCircle, Maximize, Minimize } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import type { ViewRoom } from "@/lib/walkthroughs/view";

import type { Space } from "./space";

/** Walks round the rooms: drag to look, tap a doorway to go through, or see it all from above. */
export function Viewer({ rooms, label, className }: { rooms: ViewRoom[]; label: string; className?: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const space = useRef<Space | null>(null);
  const marks = useRef(new Map<string, HTMLElement>());
  const [current, setCurrent] = useState(rooms[0]!.id);
  const [above, setAbove] = useState(false);
  const [plan, setPlan] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pins, setPins] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  // The page may be drawn again with the same rooms: only start over when they've changed.
  const key = JSON.stringify(rooms);
  const stable = useMemo(() => JSON.parse(key) as ViewRoom[], [key]);
  const room = stable.find((r) => r.id === current) ?? stable[0]!;

  useEffect(() => {
    let dropped = false;
    void import("./space").then(({ Space }) => {
      if (dropped || !canvas.current) return;
      const s = new Space(canvas.current, stable, {
        onRoom: (id) => { setCurrent(id); setPicked(null); },
        onLoading: setLoading,
        onError: () => setFailed(true),
        onTap: () => setPicked(null),
        onDraw: () => {
          for (const el of marks.current.values()) {
            const at = el.dataset.room ? s.roomOnScreen(el.dataset.room) : s.onScreen(Number(el.dataset.yaw), Number(el.dataset.pitch));
            el.style.visibility = at ? "visible" : "hidden";
            if (at) el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
          }
        },
      });
      space.current = s;
      setPlan(s.hasPlan);
      void s.enter(stable[0]!.id);
    }).catch((error) => { console.error("walkthrough:", error); setFailed(true); setLoading(false); });
    return () => { dropped = true; space.current?.dispose(); space.current = null; };
  }, [stable]);
  // Labels just added need putting in place.
  useEffect(() => space.current?.draw(), [current, above, pins, picked]);
  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  const mark = (id: string) => (el: HTMLElement | null) => { if (el) marks.current.set(id, el); else marks.current.delete(id); };
  const enter = (id: string) => { setAbove(false); void space.current?.enter(id); };
  const pill = "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium transition";
  const named = (id: string) => stable.find((r) => r.id === id)?.name;

  return (
    <section ref={frame} aria-label={label} className={cn("relative isolate overflow-hidden bg-slate-100", className)}>
      <div className="absolute inset-0"><canvas ref={canvas} tabIndex={0} role="img" aria-label={above ? "The rooms from above. Drag to turn." : `${room.name}, in 3D. Drag, or use the arrow keys, to look round.`} className="block h-full w-full cursor-grab touch-none outline-none active:cursor-grabbing" /></div>
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {above
          ? stable.map((r) => <button key={r.id} ref={mark(`room-${r.id}`)} data-room={r.id} onClick={() => enter(r.id)} style={{ visibility: "hidden" }} className="pointer-events-auto absolute left-0 top-0 whitespace-nowrap rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 shadow-pop hover:bg-slate-900 hover:text-white">{r.name}</button>)
          : room.doors.filter((d) => named(d.to)).map((d) => (
              <button key={d.to} ref={mark(`door-${d.to}`)} data-yaw={d.yaw} data-pitch={-14} onClick={() => enter(d.to)} style={{ visibility: "hidden" }} className="pointer-events-auto absolute left-0 top-0 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-900 shadow-pop hover:bg-slate-900 hover:text-white"><DoorOpen className="h-4 w-4" aria-hidden="true" /> {named(d.to)}</button>
            ))}
        {!above && pins ? room.pins.map((p) => (
          <button key={p.id} ref={mark(`pin-${p.id}`)} data-yaw={p.yaw} data-pitch={p.pitch} aria-label={p.name} aria-pressed={picked === p.id} onClick={() => setPicked(picked === p.id ? null : p.id)} style={{ visibility: "hidden" }} className={cn("group pointer-events-auto absolute left-0 top-0 flex h-7 min-w-7 items-center justify-center", picked === p.id && "z-10")}>
            {picked === p.id ? <span className="max-w-52 rounded-xl bg-slate-900 px-3 py-1.5 text-left text-xs font-medium text-white shadow-pop">{p.name}</span> : <span className="h-3.5 w-3.5 rounded-full border-2 border-white bg-slate-900 shadow-[0_1px_4px_rgba(0,0,0,0.5)] transition group-hover:scale-125" />}
          </button>
        )) : null}
      </div>
      {loading && !failed ? <p role="status" className="absolute left-1/2 top-1/2 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium shadow-pop"><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> Opening the room</p> : null}
      {failed ? <p role="alert" className="absolute left-1/2 top-1/2 w-72 -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white px-5 py-4 text-center text-sm shadow-pop">The 3D view couldn&apos;t open here. Check your connection and reload the page, or try another browser.</p> : null}
      <div className="absolute right-3 top-3 flex gap-2">
        {room.pins.length && !above ? <button type="button" aria-pressed={pins} onClick={() => setPins(!pins)} className={cn(pill, "bg-white/90 text-slate-900 hover:bg-white")}><Eye className="h-4 w-4" aria-hidden="true" /> {pins ? "Hide items" : "Show items"}</button> : null}
        <button type="button" aria-label={full ? "Leave full screen" : "Full screen"} onClick={() => void (full ? document.exitFullscreen() : frame.current?.requestFullscreen?.())} className={cn(pill, "bg-white/90 px-2 text-slate-900 hover:bg-white")}>{full ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}</button>
      </div>
      <nav aria-label="Rooms" className="absolute inset-x-0 bottom-0 flex gap-1.5 overflow-x-auto bg-gradient-to-t from-black/50 to-transparent px-3 pb-3 pt-10">
        {plan ? <button type="button" aria-pressed={above} onClick={() => { setAbove(true); setPicked(null); void space.current?.lookDown(); }} className={cn(pill, above ? "bg-slate-900 text-white" : "bg-white/90 text-slate-900 hover:bg-white")}><Box className="h-4 w-4" aria-hidden="true" /> From above</button> : null}
        {stable.map((r) => <button key={r.id} type="button" aria-current={!above && r.id === room.id ? "true" : undefined} onClick={() => enter(r.id)} className={cn(pill, !above && r.id === room.id ? "bg-slate-900 text-white" : "bg-white/90 text-slate-900 hover:bg-white")}>{r.name}</button>)}
      </nav>
    </section>
  );
}
