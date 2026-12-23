import { events } from "./sse";
import { asText, base64, parts, type AiMessage, type Ask, type Call, type Provider, type Turn } from "./types";

// Google's Gemini API. Each part it sends is kept and sent back as it came, in
// order: it signs its reasoning on them and refuses a call whose signature is missing.

const COMPANY = "Google";
type GPart = { text?: string; thought?: boolean; functionCall?: { id?: string; name?: string; args?: Record<string, unknown> }; [k: string]: unknown };
type Content = { role: string; parts: GPart[] };

const content = (m: AiMessage): Content => ({
  role: m.role === "assistant" ? "model" : "user",
  parts: parts(m.content).map((p) => {
    if (p.type === "text") return { text: p.text };
    const text = asText(p);
    return text !== null ? { text } : { inlineData: { mimeType: p.mediaType, data: base64(p.data) } };
  }),
});

const REFUSED = new Set(["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "MODEL_ARMOR"]);

export const google: Provider = {
  id: "google",
  company: COMPANY,
  available: () => Boolean(process.env.GEMINI_API_KEY),
  models: () => [{ id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", note: "Quick", price: { input: 1.5, output: 7.5, read: 0.15, write: 1.5 } }],
  start(ask: Ask): Turn {
    const base = (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
    const contents = ask.messages.map(content);
    const tools = ask.tools.length ? [{ functionDeclarations: ask.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.schema })) }] : undefined;
    let step = 0;
    return {
      async next(results) {
        step += 1;
        if (results) contents.push({ role: "user", parts: results.map((r) => ({ functionResponse: { ...(r.call.id.startsWith("local-") ? {} : { id: r.call.id }), name: r.call.name, response: r.isError ? { error: r.content } : { result: r.content } } })) });
        const body = { systemInstruction: { parts: [{ text: ask.system }] }, contents, tools, generationConfig: { maxOutputTokens: ask.maxTokens, thinkingConfig: { thinkingLevel: "LOW" } } };
        const said: GPart[] = [];
        let finish = "";
        let used: { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } | undefined;
        for await (const e of events(COMPANY, `${base}/models/${encodeURIComponent(ask.model)}:streamGenerateContent?alt=sse`, { "x-goog-api-key": process.env.GEMINI_API_KEY ?? "" }, body, ask.signal)) {
          if ((e.promptFeedback as { blockReason?: string } | undefined)?.blockReason) finish = "SAFETY";
          // Each piece carries the count so far, so the last one is the whole.
          if (e.usageMetadata) used = e.usageMetadata as typeof used;
          const candidate = (e.candidates as { content?: { parts?: GPart[] }; finishReason?: string }[] | undefined)?.[0];
          for (const p of candidate?.content?.parts ?? []) {
            said.push(p);
            if (p.text && !p.thought) ask.onText?.(p.text);
          }
          if (candidate?.finishReason) finish = candidate.finishReason;
        }
        if (said.length) contents.push({ role: "model", parts: said });
        const calls = said.flatMap((p, i): Call[] => (p.functionCall ? [{ id: p.functionCall.id ?? `local-${step}-${i}`, name: p.functionCall.name ?? "", input: p.functionCall.args ?? {} }] : []));
        const text = said.map((p) => (p.thought ? "" : (p.text ?? ""))).join("").trim();
        const read = used?.cachedContentTokenCount ?? 0;
        const tokens = used && { input: Math.max(0, (used.promptTokenCount ?? 0) - read), output: (used.candidatesTokenCount ?? 0) + (used.thoughtsTokenCount ?? 0), read, write: 0 };
        return { text, calls, stop: REFUSED.has(finish) ? "refused" : finish === "MAX_TOKENS" ? "cut" : "done", tokens };
      },
    };
  },
};
