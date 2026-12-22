// What Swarmp's work costs Tenurage, and what an agency's credits pay for it.
// Suppliers charge in dollars. Prices were read from their own pages on 22
// December 2026; check them there before changing one:
//   AI: platform.claude.com, developers.openai.com and ai.google.dev, under pricing
//   Texts and calls: twilio.com/en-us/sms/pricing/gb and /voice/pricing/gb
//   Price searches: serpapi.com/pricing

/** Pounds to the dollar. A little dearer than the market (0.78), so a swing doesn't cost us. */
const GBP_PER_USD = 0.8;
/** An agency's credits pay this many times what the work costs. £10 of credits costs Tenurage £5. */
export const MARKUP = 2;

/** Credits are counted in millionths of a pound, because one step of an AI's work costs a fraction of a penny. */
export const POUND = 1_000_000;
/** What to take from an agency's credits for something that costs us this many dollars, rounded up. */
export const credits = (usd: number): number => Math.ceil(Number((usd * GBP_PER_USD * MARKUP * POUND).toFixed(3)));

/** Dollars per million tokens. */
export interface TokenPrice {
  input: number;
  output: number;
  /** Read again from the provider's memory, and kept there. */
  read: number;
  write: number;
}

export interface Tokens {
  /** Read in full, at the usual price. */
  input: number;
  output: number;
  read: number;
  write: number;
}

export const tokensCost = (p: TokenPrice, t: Tokens): number => (t.input * p.input + t.output * p.output + t.read * p.read + t.write * p.write) / 1_000_000;

const TEXT_PART = 0.056;
/** To a UK mobile, which costs more than a landline. */
const CALL_MINUTE = 0.0305;
const ANSWERED_MINUTE = 0.01;
/** Reading a message out and writing down an answer. */
const CALL_VOICE = 0.05;
/** OpenAI's voice, and the line to it. */
const TALK_MINUTE = 0.055;

const GSM = /^[\n\r !"#$%&'()*+,\-./0-9:;<=>?@A-Z_a-z£¥èéùìòÇØøÅåΔΦΓΛΩΠΨΣΘΞÆæßÉ¤¡ÄÖÑÜ§¿äöñüà^{}\\[\]~|€]*$/;
/** How many texts a message is sent and paid for as. One curly quote or emoji more than halves what fits. */
export function textParts(body: string): number {
  if (!GSM.test(body)) return body.length <= 70 ? 1 : Math.ceil(body.length / 67);
  const length = body.length + (body.match(/[\^{}\\[\]~|€]/g)?.length ?? 0);
  return length <= 160 ? 1 : Math.ceil(length / 153);
}

const minutes = (ms: number) => Math.max(0, Math.ceil(ms / 60_000));
export const textCost = (body: string) => textParts(body) * TEXT_PART;
/** A message read out over the phone, and the time they were through to the office on a second line. */
export const callCost = (ms: number, throughMs = 0) => (minutes(ms) ? CALL_VOICE : 0) + (minutes(ms) + minutes(throughMs)) * CALL_MINUTE;
/** Someone who rang in, put through to the office. */
export const forwardCost = (ms: number) => minutes(ms) * (ANSWERED_MINUTE + CALL_MINUTE);
/** Someone talking with Swarmp, and then the office if they were put through. `rang` when Swarmp Push rang them, which counts their own line. What Swarmp thinks while they talk is counted as AI. */
export const talkCost = (ms: number, throughMs: number, rang: boolean) => minutes(ms) * TALK_MINUTE + minutes(throughMs) * CALL_MINUTE + (rang ? 0 : minutes(ms + throughMs) * ANSWERED_MINUTE);
export const PRICE_SEARCH = 0.025;

const pounds = (usd: number) => credits(usd) / POUND;
/** What the commonest things take from an agency's credits, in pounds, for people deciding what to spend them on. */
export const PRICE_LIST = [
  { what: "A text", pounds: pounds(TEXT_PART), per: "each, for up to 160 characters" },
  { what: "Swarmp ringing someone with a message", pounds: pounds(CALL_VOICE + CALL_MINUTE), per: "for a one-minute call" },
  { what: "Swarmp answering your phone", pounds: pounds(TALK_MINUTE + ANSWERED_MINUTE), per: "a minute, plus what it looks up" },
  { what: "Putting a caller through to you", pounds: pounds(ANSWERED_MINUTE + CALL_MINUTE), per: "a minute" },
];
