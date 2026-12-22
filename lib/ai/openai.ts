import { args, events } from "./sse";
import { AiError, asText, base64, IMAGES, parts, type AiMessage, type Ask, type Call, type Provider, type Turn } from "./types";

// OpenAI's Responses API. Nothing is stored at OpenAI: its reasoning comes back
// sealed and goes with the next step.

const COMPANY = "OpenAI";
type Item = Record<string, unknown>;
interface Response {
  output?: Item[];
  status?: string;
  error?: { message?: string } | null;
  incomplete_details?: { reason?: string } | null;
  usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } } | null;
}

const input = (m: AiMessage): Item => ({
  role: m.role,
  content:
    typeof m.content === "string" || m.role === "assistant"
      ? parts(m.content).flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n")
      : m.content.map((p) => {
          if (p.type === "text") return { type: "input_text", text: p.text };
          const text = asText(p);
          if (text !== null) return { type: "input_text", text };
          const url = `data:${p.mediaType};base64,${base64(p.data)}`;
          return IMAGES.includes(p.mediaType) ? { type: "input_image", detail: "auto", image_url: url } : { type: "input_file", filename: p.name, file_data: url };
        }),
});

export const openai: Provider = {
  id: "openai",
  company: COMPANY,
  available: () => Boolean(process.env.OPENAI_API_KEY),
  models: () => [
    { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", note: "Best for longer jobs", price: { input: 8, output: 40, read: 0.4, write: 10 } },
    { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", note: "Quicker", price: { input: 2, output: 10, read: 0.1, write: 2.5 } },
  ],
  start(ask: Ask): Turn {
    const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
    const items: Item[] = ask.messages.map(input);
    const tools = ask.tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.schema, strict: false }));
    return {
      async next(results) {
        for (const r of results ?? []) items.push({ type: "function_call_output", call_id: r.call.id, output: r.isError ? `Error: ${r.content}` : r.content });
        const body = { model: ask.model, instructions: ask.system, input: items, tools, max_output_tokens: ask.maxTokens, reasoning: { effort: "low" }, store: false, include: ["reasoning.encrypted_content"], stream: true };
        const ended: Response[] = [];
        let refused = false;
        for await (const e of events(COMPANY, `${base}/responses`, { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body, ask.signal)) {
          if (e.type === "response.output_text.delta") ask.onText?.(String(e.delta));
          else if (e.type === "response.refusal.delta") refused = true;
          else if (e.type === "error") throw new AiError(COMPANY, 500, String(e.message));
          else if (e.type === "response.completed" || e.type === "response.incomplete" || e.type === "response.failed") ended.push(e.response as Response);
        }
        const response = ended.at(-1);
        if (!response || response.status === "failed") throw new AiError(COMPANY, 500, response?.error?.message ?? "the answer stopped part way");
        const output = response.output ?? [];
        items.push(...output);
        const text = output
          .flatMap((o) => (o.type === "message" ? (o.content as Item[]) : []))
          .flatMap((c) => (c.type === "output_text" && String(c.text).trim() ? [String(c.text).trim()] : []))
          .join(" ");
        const calls = output.flatMap((o): Call[] => (o.type === "function_call" ? [{ id: String(o.call_id), name: String(o.name), input: args(String(o.arguments)) }] : []));
        const why = response.incomplete_details?.reason;
        const { cached_tokens: read = 0, cache_write_tokens: write = 0 } = response.usage?.input_tokens_details ?? {};
        const tokens = response.usage ? { input: Math.max(0, (response.usage.input_tokens ?? 0) - read - write), output: response.usage.output_tokens ?? 0, read, write } : undefined;
        return { text, calls, stop: refused || why === "content_filter" ? "refused" : response.status === "incomplete" ? "cut" : "done", tokens };
      },
    };
  },
};
