"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

const IN_TEAMLINE = 5_000;
const ELSEWHERE = 45_000;

/** Brings in new messages and inbox items by itself: often in Teamline, now and then elsewhere, never in a hidden tab. */
export function TeamlinePulse({ stamp }: { stamp: string }) {
  const router = useRouter();
  const inTeamline = usePathname().startsWith("/teamline");
  const shown = useRef(stamp);
  useEffect(() => {
    shown.current = stamp;
  }, [stamp]);
  useEffect(() => {
    let stopped = false;
    const look = async () => {
      if (document.hidden || stopped) return;
      const res = await fetch("/api/teamline/pulse").catch(() => null);
      if (res?.status === 401) stopped = true;
      if (!res?.ok || stopped) return;
      const { stamp: now } = (await res.json()) as { stamp: string };
      if (stopped || now === shown.current) return;
      shown.current = now;
      router.refresh();
    };
    const t = setInterval(look, inTeamline ? IN_TEAMLINE : ELSEWHERE);
    document.addEventListener("visibilitychange", look);
    return () => {
      stopped = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", look);
    };
  }, [router, inTeamline]);
  return null;
}
