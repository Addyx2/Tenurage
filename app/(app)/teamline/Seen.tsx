"use client";

import { useEffect } from "react";

import { chatSeenAction } from "./chat/actions";
import { inboxSeenAction } from "./inbox/actions";

/** Runs once the page is really in front of someone: opening a link in a background tab doesn't count as reading it. */
function useSeen(key: string, seen: () => void) {
  useEffect(() => {
    if (!key) return;
    let done = false;
    const look = () => {
      if (done || document.hidden) return;
      done = true;
      seen();
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
    // `key` says what there is to see; `seen` is made anew on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

export function InboxSeen({ ids }: { ids: string[] }) {
  useSeen(ids.join(), () => void inboxSeenAction(ids));
  return null;
}

export function ChatSeen({ chatId, upTo }: { chatId: string; upTo: string }) {
  useSeen(`${chatId} ${upTo}`, () => void chatSeenAction(chatId, upTo));
  return null;
}
