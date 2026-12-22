"use client";

import { useLayoutEffect, useRef } from "react";

/** Starts at the latest message, and stays there as more arrive unless they've scrolled up to read. */
export function Messages({ last, lastIsMine, children }: { last: string; lastIsMine: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    const el = box.current;
    if (el && (atEnd.current || lastIsMine)) el.scrollTop = el.scrollHeight;
  }, [last, lastIsMine]);
  return (
    <div
      ref={box}
      role="log"
      aria-label="Messages"
      tabIndex={0}
      onScroll={(e) => {
        const el = e.currentTarget;
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      className="h-[calc(100dvh-29.5rem)] min-h-56 overflow-y-auto overscroll-contain px-4 py-4 lg:h-[calc(100dvh-24rem)]"
    >
      {children}
    </div>
  );
}
