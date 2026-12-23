import { args, events } from "./sse";
import { asText, base64, IMAGES, parts, unread, type AiMessage, type Ask, type Call, type Provider, type Turn } from "./types";

// Any other AI that speaks the widely copied "chat completions" format, such as
// Mistral, Groq, OpenRouter or a model the agency runs itself. Set by
// AI_COMPATIBLE_URL, _KEY, _MODEL and _NAME.

type Msg = Record<string, unknown>;
/** Dollars per million tokens, as "input/output". Without it, as dear as the dearest here, so it's never counted as cheaper than it is. */
const price = () => {
  const [input = 8, output = 40] = (process.env.AI_COMPATIBLE_PRICE ?? "").split("/").map((p) => (p.trim() && Number(p) >= 0 ? Number(p) : undefined));
  return { input, output, read: input, write: input };
};
const name = () => process.env.AI_COMPATIBLE_NAME || process.env.AI_COMPATIBLE_MODEL || "Another AI";

const message = (m: AiMessage): Msg => ({
  role: m.role,
  content:
    typeof m.content === "string"
      ? m.content
      : m.content.map((p) => {
          if (p.type === "text") return { type: "text", text: p.text };
          if (IMAGES.includes(p.mediaType)) return { type: "image_url", image_url: { url: `data:${p.mediaType};base64,${base64(p.data)}` } };
          return { type: "text", text: asText(p) ?? unread(p.name) };
        }),
});

export const compatible: Provider = {
  id: "other",
  get company() {
    return name();
  },
  available: () => Boolean(process.env.AI_COMPATIBLE_URL && process.env.AI_COMPATIBLE_MODEL),
  models: () => [{ id: process.env.AI_COMPATIBLE_MODEL ?? "", name: name(), note: "Set up for this deployment", price: price() }],
  start(ask: Ask): Turn {
    const base = (process.env.AI_COMPATIBLE_URL ?? "").replace(/\/+$/, "");
    const key = process.env.AI_COMPATIBLE_KEY;
    const messages: Msg[] = [{ role: "system", content: ask.system }, ...ask.messages.map((m) => (m.role === "assistant" ? { role: "assistant", content: parts(m.content).map((p) => (p.type === "text" ? p.text : "")).join("\n") } : message(m)))];
    const tools = ask.tools.length ? ask.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } })) : undefined;
    return {
      async next(results) {
        for (const r of results ?? []) messages.push({ role: "tool", tool_call_id: r.call.id, content: r.isError ? `Error: ${r.content}` : r.content });
        let text = "";
        let finish = "";
        let used: { prompt_tokens?: number; completion_tokens?: number } | undefined;
        const calls: { id: string; name: string; json: string }[] = [];
        for await (const e of events(name(), `${base}/chat/completions`, key ? { Authorization: `Bearer ${key}` } : {}, { model: ask.model, messages, tools, max_tokens: ask.maxTokens, stream: true }, ask.signal)) {
          if (e.usage) used = e.usage as typeof used;
          const choice = (e.choices as { delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[] | undefined)?.[0];
          if (choice?.delta?.content) {
            text += choice.delta.content;
            ask.onText?.(choice.delta.content);
          }
          for (const c of choice?.delta?.tool_calls ?? []) {
            const at = (calls[c.index ?? 0] ??= { id: "", name: "", json: "" });
            if (c.id) at.id = c.id;
            if (c.function?.name) at.name = c.function.name;
            at.json += c.function?.arguments ?? "";
          }
          if (choice?.finish_reason) finish = choice.finish_reason;
        }
        messages.push({ role: "assistant", content: text || null, ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.json || "{}" } })) } : {}) });
        return { text: text.trim(), calls: calls.map((c): Call => ({ id: c.id, name: c.name, input: args(c.json) })), stop: finish === "content_filter" ? "refused" : finish === "length" ? "cut" : "done", tokens: used && { input: used.prompt_tokens ?? 0, output: used.completion_tokens ?? 0, read: 0, write: 0 } };
      },
    };
  },
};
