import Anthropic from "@anthropic-ai/sdk";
import type { BetaContentBlockParam, BetaMessageParam, BetaToolUnion } from "@anthropic-ai/sdk/resources/beta/messages/messages";

import { asText, base64, IMAGES, parts, type AiMessage, type Ask, type Provider, type Turn } from "./types";

const content = (m: AiMessage): string | BetaContentBlockParam[] =>
  typeof m.content === "string"
    ? m.content
    : parts(m.content).map((p): BetaContentBlockParam => {
        if (p.type === "text") return { type: "text", text: p.text };
        const text = asText(p);
        if (text !== null) return { type: "text", text };
        if (IMAGES.includes(p.mediaType)) return { type: "image", source: { type: "base64", media_type: p.mediaType as "image/png", data: base64(p.data) } };
        return { type: "document", title: p.name, source: { type: "base64", media_type: "application/pdf", data: base64(p.data) } };
      });

export const anthropic: Provider = {
  id: "anthropic",
  company: "Anthropic",
  available: () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
  models: () => [
    { id: "claude-opus-5-5", name: "Claude Opus 5.5", note: "Best for longer jobs", price: { input: 4, output: 20, read: 0.2, write: 5 } },
    { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", note: "Quicker", price: { input: 2, output: 10, read: 0.1, write: 2.5 } },
  ],
  start(ask: Ask): Turn {
    const client = new Anthropic({ maxRetries: 2, timeout: ask.onText ? 120_000 : 30_000 });
    const messages: BetaMessageParam[] = ask.messages.map((m) => ({ role: m.role, content: content(m) }));
    const tools = ask.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema }) as BetaToolUnion);
    return {
      async next(results) {
        if (results) messages.push({ role: "user", content: results.map((r) => ({ type: "tool_result", tool_use_id: r.call.id, content: r.content, ...(r.isError ? { is_error: true } : {}) })) });
        const body = {
          model: ask.model,
          max_tokens: ask.maxTokens,
          output_config: { effort: "low" as const },
          betas: ["server-side-fallback-2026-07-01" as const],
          fallbacks: "default" as const,
          // The tools and this are the same from one step to the next, so they're only read in full once.
          system: [{ type: "text" as const, text: ask.system, cache_control: { type: "ephemeral" as const } }],
          tools,
          messages,
        };
        const message = ask.onText ? await client.beta.messages.stream(body, { signal: ask.signal }).on("text", ask.onText).finalMessage() : await client.beta.messages.create(body, { signal: ask.signal });
        messages.push({ role: "assistant", content: message.content as BetaContentBlockParam[] });
        return {
          text: message.content.flatMap((b) => (b.type === "text" && b.text.trim() ? [b.text.trim()] : [])).join(" "),
          calls: message.content.flatMap((b) => (b.type === "tool_use" ? [{ id: b.id, name: b.name, input: b.input }] : [])),
          stop: message.stop_reason === "refusal" ? "refused" : message.stop_reason === "max_tokens" ? "cut" : "done",
          tokens: { input: message.usage.input_tokens, output: message.usage.output_tokens, read: message.usage.cache_read_input_tokens ?? 0, write: message.usage.cache_creation_input_tokens ?? 0 },
        };
      },
    };
  },
};
