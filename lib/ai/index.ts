import type { z } from "zod";

import { tokensCost, type TokenPrice, type Tokens } from "@/lib/plans/rates";
import { spend, spent, type SpentOn } from "@/lib/plans/usage";

import { anthropic } from "./anthropic";
import { compatible } from "./compatible";
import { google } from "./google";
import { openai } from "./openai";
import type { AiMessage, Model, Provider, Result, Step, Turn } from "./types";

// One tool-using turn with an AI, shared by Swarmp Push (applicants and
// office), Reception and Swarmp. Tools validate their input before they run;
// the caller decides what each tool may do. It works with whichever providers
// have a key: AI_MODEL chooses the usual one, a person can pick another in the
// chat, and if one is down the next answers.

export type { AiMessage, Part } from "./types";

const PROVIDERS: Provider[] = [anthropic, openai, google, compatible];

export interface Choice extends Model {
  /** "openai:gpt-6.3-astra": the provider and its own name for the model. */
  key: string;
  company: string;
}

/** Every model this deployment has a key for, with the usual one first. */
export function modelChoices(): Choice[] {
  const all = PROVIDERS.filter((p) => p.available()).flatMap((p) => p.models().map((m) => ({ ...m, key: `${p.id}:${m.id}`, company: p.company })));
  const usual = all.findIndex((m) => m.key === process.env.AI_MODEL || m.id === process.env.AI_MODEL);
  return usual > 0 ? [all[usual]!, ...all.filter((_, i) => i !== usual)] : all;
}

export const aiAvailable = (): boolean => PROVIDERS.some((p) => p.available());

/** The model asked for if there is one, then one from each other provider in case it's down. */
function line(key: string | null | undefined): { provider: Provider; model: string; price: TokenPrice }[] {
  const all = modelChoices();
  const first = all.find((m) => m.key === key) ?? all[0];
  if (!first) return [];
  const rest = all.filter((m, i) => m.company !== first.company && all.findIndex((o) => o.company === m.company) === i);
  return [first, ...rest].map((m) => ({ provider: PROVIDERS.find((p) => m.key.startsWith(`${p.id}:`))!, model: m.id, price: m.price }));
}

export interface Tool<C> {
  description: string;
  input: { zod: z.ZodTypeAny; json: Record<string, unknown> };
  run: (input: Record<string, unknown>, ctx: C) => Promise<unknown>;
}

/** This month's credits are used up, so nobody was asked. The message is for the person. */
export class OutOfCredits extends Error {}

export interface TurnOptions<C> {
  /** Whose credits pay for it, and what for. With `anyway`, it goes ahead when they've run out, for work already started with someone waiting. */
  pays: { agencyId: string; on: SpentOn; anyway?: boolean };
  system: string;
  messages: AiMessage[];
  tools: Record<string, Tool<C>>;
  ctx: C;
  maxCalls?: number;
  maxTokens?: number;
  /** A key from modelChoices. The usual one if it's left out or gone. */
  model?: string | null;
  /** Each piece of text as it's written. */
  onText?: (piece: string) => void;
  /** A step is starting, so what comes next is a new paragraph. */
  onStep?: () => void;
  onTool?: (name: string) => void;
  onToolResult?: (name: string, content: string, isError: boolean) => void;
  signal?: AbortSignal;
}

/** Runs the turn and gives back what the AI said last, or null if it wouldn't answer. */
export async function aiTurn<C>(opts: TurnOptions<C>): Promise<string | null> {
  const tools = Object.entries(opts.tools).map(([name, t]) => ({ name, description: t.description, schema: t.input.json }));
  const choices = line(opts.model);
  if (!choices.length) throw new Error("No AI is set up on this deployment.");
  const out = opts.pays.anyway ? null : await spent(opts.pays.agencyId);
  if (out) throw new OutOfCredits(out);
  let price = choices[0]!.price;
  let sent = roughTokens(opts.system) + roughTokens(JSON.stringify(tools)) + opts.messages.reduce((n, m) => n + (typeof m.content === "string" ? roughTokens(m.content) : m.content.reduce((k, p) => k + (p.type === "text" ? roughTokens(p.text) : FILE_TOKENS), 0)), 0);
  let heard = "";
  let paid = false;
  /** Asks for a step and counts what it cost, even when the person stops it part way: the provider still charges for that. */
  const next = async (t: Turn, results?: Result[]): Promise<Step> => {
    sent += results?.reduce((n, r) => n + roughTokens(r.content), 0) ?? 0;
    heard = "";
    // However many steps it takes, it's one answer.
    const pay = async (tokens: Tokens) => {
      await spend(opts.pays.agencyId, opts.pays.on, tokensCost(price, tokens), paid ? 0 : 1);
      paid = true;
    };
    try {
      const s = await t.next(results);
      await pay(s.tokens ?? { input: sent, output: roughTokens(s.text + JSON.stringify(s.calls)), read: 0, write: 0 });
      return s;
    } catch (error) {
      if (opts.signal?.aborted) await pay({ input: sent, output: roughTokens(heard), read: 0, write: 0 });
      throw error;
    }
  };
  let shown = false;
  const onText = opts.onText && ((piece: string) => {
    shown = true;
    heard += piece;
    opts.onText!(piece);
  });
  let turn: Turn | null = null;
  let step: Step | null = null;
  for (const [i, { provider, model, price: its }] of choices.entries()) {
    price = its;
    turn = provider.start({ model, system: opts.system, messages: opts.messages, tools, maxTokens: opts.maxTokens ?? 4000, onText, signal: opts.signal });
    try {
      opts.onStep?.();
      step = await next(turn);
      break;
    } catch (error) {
      // Only before anything was said or done: after that, starting again would repeat it.
      if (shown || opts.signal?.aborted || i === choices.length - 1) throw error;
      console.error(JSON.stringify({ event: "ai_provider_failed", company: provider.company, error: String(error).slice(0, 300) }));
    }
  }
  let said: string | null = null;
  for (let call = 1; turn && step; call++) {
    if (step.stop === "refused") return null;
    if (step.text) said = step.text;
    if (!step.calls.length || step.stop === "cut" || call >= (opts.maxCalls ?? 5)) break;
    const results: Result[] = [];
    for (const c of step.calls) {
      opts.onTool?.(c.name);
      const r = await runTool(opts, c.name, c.input);
      opts.onToolResult?.(c.name, r.content, r.isError);
      results.push({ call: c, ...r });
    }
    opts.onStep?.();
    step = await next(turn, results);
  }
  return said;
}

/** About how many tokens some words are, for when the provider doesn't say. */
const roughTokens = (text: string) => Math.ceil(text.length / 4);
/** A photo or a few pages of a PDF, about. */
const FILE_TOKENS = 2_000;

async function runTool<C>(opts: TurnOptions<C>, name: string, input: unknown): Promise<{ content: string; isError: boolean }> {
  const tool = Object.hasOwn(opts.tools, name) ? opts.tools[name] : undefined;
  if (!tool) return { content: `${name} can't be used here.`, isError: true };
  // Some AIs send null for a field they mean to leave out.
  const given = input && typeof input === "object" && !Array.isArray(input) ? Object.fromEntries(Object.entries(input).filter(([, v]) => v !== null)) : (input ?? {});
  const parsed = tool.input.zod.safeParse(given);
  if (!parsed.success) return { content: `Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`.trim()).join("; ")}`, isError: true };
  try {
    return { content: JSON.stringify((await tool.run(parsed.data as Record<string, unknown>, opts.ctx)) ?? null).slice(0, 20_000), isError: false };
  } catch (error) {
    console.error("tool failed", name, error);
    return { content: "That didn't work.", isError: true };
  }
}

/** Recent texts or chat lines as alternating turns, starting with the person. */
export function asTurns(lines: { fromPerson: boolean; body: string }[]): AiMessage[] {
  const turns: { role: "user" | "assistant"; content: string }[] = [];
  for (const l of lines) {
    const role = l.fromPerson ? "user" : "assistant";
    const last = turns.at(-1);
    if (last && last.role === role) last.content = `${last.content}\n${l.body}`;
    else turns.push({ role, content: l.body });
  }
  while (turns[0]?.role === "assistant") turns.shift();
  return turns;
}
