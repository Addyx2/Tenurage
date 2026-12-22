import { getSessionUser } from "@/lib/auth";
import { talkToSwarmp } from "@/lib/swarmp/chat";
import type { Ask, ChatEvent } from "@/lib/swarmp/types";

export const dynamic = "force-dynamic";
/** Several look-ups and a long answer can take a few minutes. */
export const maxDuration = 300;

/** Sends something to Swarmp. The answer comes back a line of JSON at a time, as it's written. */
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in again to carry on." }, { status: 401 });
  const ask = (await request.json().catch(() => null)) as Ask | null;
  if (!ask || typeof ask !== "object") return Response.json({ error: "That didn't come through. Try again." }, { status: 400 });
  const stop = new AbortController();
  request.signal.addEventListener("abort", () => stop.abort());
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: ChatEvent) => {
        // They may have closed the page: what's said is still saved.
        if (!stop.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      await talkToSwarmp(user, ask, emit, stop.signal);
      if (!stop.signal.aborted) controller.close();
    },
    cancel: () => stop.abort(),
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
