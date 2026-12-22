import type { FileInfo } from "@/lib/files/types";

// What the Swarmp chat's page and server say to each other.

export type ChatFile = Pick<FileInfo, "id" | "name" | "kind" | "href">;

export interface ChatMessage {
  id: string;
  role: "user" | "bot";
  body: string;
  files: ChatFile[];
  /** A change waiting for approval, or what came of it. */
  proposal?: { status: "pending" | "approved" | "declined"; result?: { ok: boolean; message: string; href?: string } };
}

export interface ChatInfo {
  id: string;
  title: string;
}

/** What someone sends: something to say, or an answer to what Swarmp proposed. */
export interface Ask {
  chatId?: string;
  text?: string;
  fileIds?: string[];
  decide?: { ids: string[]; approve: boolean };
  model?: string;
  /** The page they're on. */
  page?: string;
}

/** One line of the answer as it comes in. */
export type ChatEvent =
  | { t: "chat"; chat: ChatInfo }
  | { t: "said"; message: ChatMessage }
  | { t: "decided"; message: ChatMessage }
  | { t: "text"; piece: string }
  | { t: "working"; on: string }
  /** Saved: takes the place of the text that came in bit by bit. */
  | { t: "answer"; messages: ChatMessage[] }
  | { t: "error"; error: string };

export const MAX_ASK = 8000;
export const MAX_FILES = 10;
