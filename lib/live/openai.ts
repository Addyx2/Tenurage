import { createHmac, timingSafeEqual } from "node:crypto";

import { aiAvailable } from "@/lib/ai";

// OpenAI's voice on a phone call (GPT-Live). The phone network rings OpenAI
// for us; OpenAI asks this app whether to answer (its webhook), then carries
// the conversation. We listen in over a socket, and when the caller needs
// something looked up or booked, OpenAI asks us and says what we send back.

const base = () => (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
const project = () => process.env.OPENAI_PROJECT_ID?.trim();
const secret = () => process.env.OPENAI_WEBHOOK_SECRET?.trim();

/** Whether this deployment can talk on the phone. */
export const liveReady = () => Boolean(process.env.OPENAI_API_KEY && project() && secret() && aiAvailable());

/**
 * Where the phone network rings OpenAI, with our call's id so the two can be matched up.
 * secure=true encrypts the sound as well as the signalling, which transport=tls alone doesn't. OpenAI only takes calls with both.
 */
export const sipAddress = (callId: string) => `sip:${project()}@${process.env.OPENAI_SIP_HOST?.trim() || "sip.api.openai.com"};secure=true?x-call=${encodeURIComponent(callId)}`;

const TOLERANCE_S = 5 * 60;

/** OpenAI signs its webhooks: HMAC-SHA256 over "id.timestamp.body". */
export function webhookSignature(id: string, timestamp: string, body: string, key = secret() ?? ""): string {
  return createHmac("sha256", Buffer.from(key.replace(/^whsec_/, ""), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");
}

export function validWebhook(headers: Headers, body: string, now = Date.now()): boolean {
  const [id, at, given] = ["webhook-id", "webhook-timestamp", "webhook-signature"].map((h) => headers.get(h));
  if (!secret() || !id || !at || !given || !(Math.abs(now / 1000 - Number(at)) <= TOLERANCE_S)) return false;
  const expected = Buffer.from(webhookSignature(id, at, body));
  return given.split(" ").some((s) => {
    const sent = Buffer.from(s.replace(/^v1,/, ""));
    return s.startsWith("v1,") && sent.length === expected.length && timingSafeEqual(sent, expected);
  });
}

async function post(sessionId: string, what: string, body?: unknown): Promise<void> {
  const res = await fetch(`${base()}/live/sessions/${encodeURIComponent(sessionId)}/${what}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`OpenAI ${what} ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
}

export const accept = (sessionId: string, instructions: string) =>
  post(sessionId, "accept", {
    session: {
      type: "live",
      model: process.env.OPENAI_LIVE_MODEL?.trim() || "gpt-live-1.2",
      instructions,
      audio: { output: { voice: process.env.OPENAI_LIVE_VOICE?.trim() || "marin" } },
      delegation: { type: "client" },
    },
  });
export const reject = (sessionId: string) => post(sessionId, "reject", { status_code: 486 });
/** Ends OpenAI's side only. The phone network then asks us what the caller hears next. */
export const hangUp = (sessionId: string) => post(sessionId, "hangup");

export type LiveEvent = { type: string; event_id?: string; [k: string]: unknown };

export interface LiveSocket {
  send: (event: Record<string, unknown>) => void;
  close: () => void;
}

/** Listens in on a call. Every new listener is first sent the last three seconds again. */
export function attach(sessionId: string, on: { event: (e: LiveEvent) => void; closed: () => void }): Promise<LiveSocket> {
  // Node's own WebSocket takes headers, which the browser's type doesn't know about.
  const Socket = WebSocket as unknown as new (url: string, opts: { headers: Record<string, string> }) => WebSocket;
  const ws = new Socket(`${base().replace(/^http/, "ws")}/live/sessions/${encodeURIComponent(sessionId)}/attach`, { headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` } });
  ws.addEventListener("message", (m) => {
    try {
      on.event(JSON.parse(String(m.data)) as LiveEvent);
    } catch (error) {
      console.error("live event failed", error);
    }
  });
  return new Promise((done, fail) => {
    const timer = setTimeout(() => {
      ws.close();
      fail(new Error("OpenAI didn't open the call's socket"));
    }, 8_000);
    ws.addEventListener("open", () => {
      clearTimeout(timer);
      done({ send: (e) => void (ws.readyState === ws.OPEN && ws.send(JSON.stringify(e))), close: () => ws.close() });
    });
    ws.addEventListener("close", () => {
      clearTimeout(timer);
      fail(new Error("OpenAI closed the call's socket"));
      on.closed();
    });
    ws.addEventListener("error", () => undefined);
  });
}
