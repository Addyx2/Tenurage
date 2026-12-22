"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { anglesOf, area, closed, floorPoint, inOrder, wallAt, type Door, type Point } from "@/lib/walkthroughs/geometry";
import { cn } from "@/lib/utils";
import type { ViewRoom } from "@/lib/walkthroughs/view";

import type { Space } from "./space";

type Tool = "corners" | "ceiling" | "doors";

/** Gives a room its real shape: tap where the walls meet the floor, how high the ceiling is, and where the doorways go. */
export function ShapeEditor({ room, others, back, save }: { room: ViewRoom; others: { id: string; name: string }[]; back: string; save: (input: { corners: Point[]; cameraHeight: number; ceiling: number; doors: Door[] }) => Promise<{ error?: string }> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const space = useRef<Space | null>(null);
  const marks = useRef(new Map<string, HTMLElement>());
  const tap = useRef<(at: { yaw: number; pitch: number }) => void>(() => {});
  const router = useRouter();
  const [tool, setTool] = useState<Tool>("corners");
  const [corners, setCorners] = useState<Point[]>(room.corners);
  const [height, setHeight] = useState(room.cameraHeight);
  const [ceiling, setCeiling] = useState(room.ceiling);
  const [doors, setDoors] = useState<Door[]>(room.doors.filter((d) => others.some((o) => o.id === d.to)));
  const [to, setTo] = useState(others.find((o) => !room.doors.some((d) => d.to === o.id))?.id ?? others[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, start] = useTransition();
  const first = useRef(room);

  useEffect(() => {
    let dropped = false;
    void import("./space").then(({ Space }) => {
      if (dropped || !canvas.current) return;
      const s = new Space(canvas.current, [{ ...first.current, corners: [], doors: [] }], {
        onLoading: setLoading,
        onError: () => setNote("The room couldn't be opened. Check your connection and reload the page."),
        onTap: (at) => tap.current(at),
        onDraw: () => {
          for (const el of marks.current.values()) {
            const at = s.onScreen(Number(el.dataset.yaw), Number(el.dataset.pitch));
            el.style.visibility = at ? "visible" : "hidden";
            if (at) el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
          }
        },
      });
      space.current = s;
      void s.enter(first.current.id, 0).then(() => s.face(0, -25));
    }).catch(() => setNote("The 3D view couldn't open here. Try another browser."));
    return () => { dropped = true; space.current?.dispose(); space.current = null; };
  }, []);

  tap.current = ({ yaw, pitch }) => {
    setNote("");
    if (tool === "corners") {
      const p = floorPoint(yaw, pitch, height);
      if (!p) return setNote("That's not on the floor. Tap where two walls meet the floor.");
      if (corners.length >= 12) return setNote("Twelve corners is the most a room can have.");
      setCorners(inOrder([...corners, p]));
    } else if (tool === "ceiling") {
      const wall = closed(corners) ? wallAt(corners, yaw) : null;
      if (!wall) return setNote("Mark the corners first, so Tenurage knows how far away the wall is.");
      const high = height + wall.far * Math.tan((pitch * Math.PI) / 180);
      if (high < 1.8 || high > 8) return setNote("Tap where a wall meets the ceiling.");
      setCeiling(Math.round(high * 100) / 100);
    } else if (to) {
      setDoors([...doors.filter((d) => d.to !== to), { yaw, to }]);
      const next = others.find((o) => o.id !== to && !doors.some((d) => d.to === o.id));
      if (next) setTo(next.id);
    }
  };
  useEffect(() => space.current?.setOutline(corners, height, ceiling), [corners, height, ceiling, loading]);

  const cornerMarks = corners.map(([x, z], i) => ({ key: `c${i}`, ...anglesOf([x, -height, z]), text: String(i + 1) }));
  const done = corners.length === 0 || closed(corners);
  const changeHeight = (h: number) => {
    if (!(h >= 0.5 && h <= 2.2)) return;
    // The taps stay where they were on the photos: only how far away they are changes.
    setCorners(corners.map(([x, z]) => [(x * h) / height, (z * h) / height]));
    setHeight(h);
  };
  const tools: { key: Tool; label: string; help: string }[] = [
    { key: "corners", label: "Corners", help: "Turn round and tap each corner of the room, where two walls meet the floor. If furniture hides one, tap where it would be." },
    { key: "ceiling", label: "Ceiling", help: "Tap anywhere a wall meets the ceiling, straight above a wall you've marked." },
    { key: "doors", label: "Doorways", help: others.length ? "Choose the room a doorway leads to, then tap the middle of the doorway. Mark it from the other room too, and the two rooms join up." : "Photograph another room first, then mark the doorway between them." },
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="relative h-[52dvh] overflow-hidden rounded-card bg-slate-100 lg:h-[70vh]">
        <canvas ref={canvas} tabIndex={0} aria-label={`${room.name}. Drag, or use the arrow keys, to look round, and tap to mark.`} className="block h-full w-full cursor-crosshair touch-none outline-none" />
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {cornerMarks.map((m) => <span key={m.key} ref={(el) => { if (el) marks.current.set(m.key, el); else marks.current.delete(m.key); }} data-yaw={m.yaw} data-pitch={m.pitch} style={{ visibility: "hidden" }} className="absolute left-0 top-0 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-ai-500 text-[11px] font-semibold text-white">{m.text}</span>)}
          {doors.map((d) => <span key={d.to} ref={(el) => { if (el) marks.current.set(`d${d.to}`, el); else marks.current.delete(`d${d.to}`); }} data-yaw={d.yaw} data-pitch={-8} style={{ visibility: "hidden" }} className="absolute left-0 top-0 whitespace-nowrap rounded-full bg-slate-900 px-3 py-1.5 text-xs font-medium text-white">To {others.find((o) => o.id === d.to)?.name}</span>)}
        </div>
        {loading ? <p role="status" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white px-4 py-2 text-sm font-medium shadow-pop">Opening the room</p> : null}
      </div>
      <div className="space-y-4">
        <div role="group" aria-label="What to mark" className="flex gap-1.5">
          {tools.map((t) => <button key={t.key} type="button" aria-pressed={tool === t.key} onClick={() => setTool(t.key)} className={cn("rounded-full px-3.5 py-1.5 text-sm", tool === t.key ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600")}>{t.label}</button>)}
        </div>
        <p className="text-sm text-slate-600">{tools.find((t) => t.key === tool)!.help}</p>
        {tool === "corners" ? (
          <>
            <p className="tabular text-sm font-medium">{corners.length} marked{closed(corners) ? `, about ${area(corners).toFixed(1)} m²` : corners.length ? ". Keep going all the way round." : ""}</p>
            <button type="button" disabled={!corners.length} onClick={() => setCorners([])} className={`${subtleButtonClass} py-2`}>Clear corners</button>
            <div><label htmlFor="height" className={labelClass}>How high the phone was, in metres</label><input id="height" type="number" step="0.05" min="0.5" max="2.2" defaultValue={height} onChange={(e) => changeHeight(Number(e.target.value))} className={`mt-1 ${inputClass}`} /><p className="mt-1 text-xs text-slate-500">Everything is measured from this. Chest height is about 1.4.</p></div>
          </>
        ) : tool === "ceiling" ? (
          <p className="tabular text-sm font-medium">{ceiling.toFixed(2)} m high</p>
        ) : others.length ? (
          <>
            <div><label htmlFor="to" className={labelClass}>Leads to</label><select id="to" value={to} onChange={(e) => setTo(e.target.value)} className={`mt-1 ${inputClass}`}>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>
            {doors.length ? <ul className="text-sm">{doors.map((d) => <li key={d.to} className="flex items-center justify-between border-t border-slate-200 py-2 first:border-t-0"><span>To {others.find((o) => o.id === d.to)?.name}</span><button type="button" onClick={() => setDoors(doors.filter((x) => x.to !== d.to))} className="text-xs text-slate-500 hover:text-red-600">Remove</button></li>)}</ul> : null}
          </>
        ) : null}
        {note ? <p role="alert" className="text-sm text-red-700">{note}</p> : null}
        <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
          <button type="button" disabled={saving || !done} onClick={() => start(async () => { const r = await save({ corners, cameraHeight: height, ceiling, doors }); if (r.error) setNote(r.error); else router.push(back); })} className={buttonClass}>{saving ? "Saving…" : "Save the shape"}</button>
          <button type="button" onClick={() => router.push(back)} className={subtleButtonClass}>Cancel</button>
        </div>
        <p className="text-xs text-slate-500">Sizes come from your taps, so treat them as a guide, not a survey.</p>
      </div>
    </div>
  );
}
