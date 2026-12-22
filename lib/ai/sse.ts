import { AiError } from "./types";

const TIMEOUT_MS = 120_000;
const RETRY = new Set([408, 409, 429, 500, 502, 503, 504, 529]);

/** Posts JSON and reads the events that come back, one parsed object at a time. A busy provider is asked once more. */
export async function* events(company: string, url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): AsyncGenerator<Record<string, unknown>> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const post = () => fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...headers }, body: JSON.stringify(body), signal: stop });
  let res = await post();
  if (RETRY.has(res.status)) {
    await res.body?.cancel();
    await new Promise((r) => setTimeout(r, 1000));
    res = await post();
  }
  if (!res.ok || !res.body) throw new AiError(company, res.status, (await res.text().catch(() => "")).slice(0, 500));
  let waiting = "";
  const decoder = new TextDecoder();
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    waiting += decoder.decode(chunk, { stream: true });
    const lines = waiting.split(/\r?\n/);
    waiting = lines.pop() ?? "";
    for (const line of lines) {
      const event = parse(line);
      if (event) yield event;
    }
  }
  const last = parse(waiting);
  if (last) yield last;
}

function parse(line: string): Record<string, unknown> | null {
  if (!line.startsWith("data:")) return null;
  const data = line.slice(5).trim();
  return data && data !== "[DONE]" ? (JSON.parse(data) as Record<string, unknown>) : null;
}

/** A call's arguments. Broken JSON goes on as text, so the tool's own check refuses it and the AI hears why. */
export function args(json: string): unknown {
  try {
    return JSON.parse(json || "{}");
  } catch {
    return json;
  }
}
