// What Swarmp says to an AI, whichever company made it. Each provider turns
// this into its own format and keeps its own record of the turn while it runs
// (reasoning and signatures that have to be sent back exactly as they came), so
// nothing outside lib/ai knows which one is answering.

import type { TokenPrice, Tokens } from "@/lib/plans/rates";

export type Part = { type: "text"; text: string } | { type: "file"; name: string; mediaType: string; data: Uint8Array };

export interface AiMessage {
  role: "user" | "assistant";
  content: string | Part[];
}

export interface ToolSpec {
  name: string;
  description: string;
  schema: Record<string, unknown>;
}

export interface Call {
  id: string;
  name: string;
  input: unknown;
}

export interface Result {
  call: Call;
  content: string;
  isError: boolean;
}

export interface Step {
  text: string;
  calls: Call[];
  /** refused: the AI wouldn't answer. cut: it ran out of room, so its last call may be incomplete. */
  stop: "done" | "refused" | "cut";
  /** What it was billed for, when the provider says. */
  tokens?: Tokens;
}

export interface Ask {
  model: string;
  system: string;
  messages: AiMessage[];
  tools: ToolSpec[];
  maxTokens: number;
  /** Called with each piece of text as it's written. */
  onText?: (piece: string) => void;
  signal?: AbortSignal;
}

/** One turn in progress: next() asks for a step, with the results of the calls in the last one. */
export interface Turn {
  next: (results?: Result[]) => Promise<Step>;
}

export interface Model {
  id: string;
  name: string;
  note: string;
  /** What the provider charges us. */
  price: TokenPrice;
}

export interface Provider {
  id: string;
  /** Who runs it, as the privacy page names them. */
  company: string;
  available: () => boolean;
  /** Best first. */
  models: () => Model[];
  start: (ask: Ask) => Turn;
}

const READS_AS_TEXT = /^(text\/|application\/(json|xml|csv))/;
export const IMAGES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/** Files an AI can read: pictures, PDFs and plain text. */
export const canRead = (mediaType: string) => IMAGES.includes(mediaType) || mediaType === "application/pdf" || READS_AS_TEXT.test(mediaType);
export const base64 = (data: Uint8Array) => Buffer.from(data).toString("base64");
const TEXT_LIMIT = 200_000;

/** A file as words, for text files and ones the AI can't open. Null when it has to go as itself. */
export function asText(file: Extract<Part, { type: "file" }>): string | null {
  if (READS_AS_TEXT.test(file.mediaType)) {
    const text = new TextDecoder().decode(file.data);
    return `The file "${file.name}":\n\n${text.slice(0, TEXT_LIMIT)}${text.length > TEXT_LIMIT ? "\n\n(the rest is left out: it's too long)" : ""}`;
  }
  return canRead(file.mediaType) ? null : unread(file.name);
}
export const unread = (name: string) => `(They attached "${name}", which can't be opened here. Say so if it matters.)`;

export const parts = (content: AiMessage["content"]): Part[] => (typeof content === "string" ? [{ type: "text", text: content }] : content);

export class AiError extends Error {
  constructor(
    readonly company: string,
    readonly status: number,
    detail: string,
  ) {
    super(`${company} ${status}: ${detail}`);
  }
}
