"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";

import type { Ask, ChatEvent, ChatFile, ChatInfo, ChatMessage } from "@/lib/swarmp/types";

const LOST = "The connection dropped. Check it and try again.";
export const MODEL_KEY = "swarmp-model";

/** One conversation with Swarmp: what's been said, what's coming in, and how to say more. */
export function useSwarmp({ onChat }: { onChat?: (chat: ChatInfo) => void } = {}) {
  const router = useRouter();
  const [chat, setChat] = useState<ChatInfo | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  /** The answer so far, and what it's doing. Null when it isn't answering. */
  const [live, setLive] = useState<{ text: string; working: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  /** Goes up each time another conversation is opened, so an answer to the last one can't land in it. */
  const turn = useRef(0);

  const send = useCallback(
    async (ask: Ask): Promise<boolean> => {
      if (request.current) return false;
      const mine = turn.current;
      const controller = new AbortController();
      request.current = controller;
      setError(null);
      setLive({ text: "", working: null });
      let took = false;
      let changed = false;
      let finished = false;
      const hear = (e: ChatEvent) => {
        if (e.t === "said" || e.t === "decided") took = true;
        if (e.t === "decided" && e.message.proposal?.result?.ok) changed = true;
        if (e.t === "answer" || e.t === "error") finished = true;
        if (mine !== turn.current) return;
        if (e.t === "chat") {
          setChat(e.chat);
          onChat?.(e.chat);
        } else if (e.t === "said") setMessages((all) => [...all, e.message]);
        else if (e.t === "decided") setMessages((all) => all.map((m) => (m.id === e.message.id ? e.message : m)));
        else if (e.t === "text") setLive((l) => ({ text: (l?.text ?? "") + e.piece, working: null }));
        else if (e.t === "working") setLive((l) => ({ text: l?.text ?? "", working: e.on }));
        else if (e.t === "answer") {
          setMessages((all) => [...all, ...e.messages]);
          setLive(null);
        } else setError(e.error);
      };
      try {
        const res = await fetch("/api/swarmp/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ask), signal: controller.signal });
        if (!res.ok || !res.body) {
          const { error: why } = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(why ?? LOST);
        }
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let waiting = "";
        for (;;) {
          const { done, value } = await reader.read();
          waiting += value ?? "";
          const lines = waiting.split("\n");
          waiting = lines.pop() ?? "";
          for (const line of lines) if (line) hear(JSON.parse(line) as ChatEvent);
          if (done) break;
        }
        // A plain no to what it proposed ends without an answer.
        if (!finished && !ask.decide) throw new Error(LOST);
      } catch (e) {
        if (mine === turn.current) {
          if (controller.signal.aborted) setLive((l) => (l?.text.trim() && setMessages((all) => [...all, { id: `stopped-${Date.now()}`, role: "bot", body: l.text.trim(), files: [] }]), null));
          else setError(e instanceof Error && !(e instanceof TypeError) ? e.message : LOST);
        }
      } finally {
        if (request.current === controller) request.current = null;
        if (mine === turn.current) setLive(null);
        // The page behind may show what just changed.
        if (changed) router.refresh();
      }
      return took;
    },
    [onChat, router],
  );

  const reset = useCallback(() => {
    turn.current += 1;
    request.current = null;
    setChat(null);
    setMessages([]);
    setLive(null);
    setError(null);
    setLoading(false);
  }, []);

  const open = useCallback(
    async (id: string) => {
      reset();
      const mine = turn.current;
      setLoading(true);
      const res = await fetch(`/api/swarmp/chats/${encodeURIComponent(id)}`).catch(() => null);
      const got = (await res?.json().catch(() => null)) as { chat?: ChatInfo; messages?: ChatMessage[]; error?: string } | null;
      if (mine !== turn.current) return;
      setLoading(false);
      if (got?.chat) {
        setChat(got.chat);
        setMessages(got.messages ?? []);
      } else setError(got?.error ?? LOST);
    },
    [reset],
  );

  return {
    chat,
    messages,
    live,
    error,
    loading,
    reset,
    open,
    stop: useCallback(() => request.current?.abort(), []),
    say: useCallback((text: string, files: ChatFile[], page: string, model?: string) => send({ chatId: chat?.id, text, fileIds: files.map((f) => f.id), page, model }), [chat?.id, send]),
    decide: useCallback((ids: string[], approve: boolean, page: string) => send({ decide: { ids, approve }, page }), [send]),
  };
}
export type Swarmp = ReturnType<typeof useSwarmp>;
