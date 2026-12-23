import { createHmac, timingSafeEqual } from "node:crypto";

// Twilio's REST API (2010-04-01), called with each agency's own account.

export interface TwilioSecrets {
  accountSid: string;
  /** Checks Twilio's signature on incoming texts; also signs requests when there's no API key. */
  authToken: string;
  /** A Twilio API key (SK...) and its secret: when set, requests to Twilio use it instead of the auth token. */
  apiKeySid?: string;
  apiKeySecret?: string;
}

export interface TwilioConfig {
  /** Sender: an E.164 number or a Messaging Service SID ("MG..."). */
  from: string;
  /** Send shift offers by text. */
  offers: boolean;
  /** Twilio account name, shown on the card. */
  accountName?: string;
  /** Whether Tenurage set the number's incoming-message webhook itself. */
  webhookSet?: boolean;
}

const base = () => (process.env.TWILIO_API_URL ?? "https://api.twilio.com").replace(/\/+$/, "");

/** Requests to Twilio sign in with the API key when there is one (revocable, scoped), else the auth token. */
export function twilioAuthHeader(s: TwilioSecrets) {
  const [user, pass] = s.apiKeySid && s.apiKeySecret ? [s.apiKeySid, s.apiKeySecret] : [s.accountSid, s.authToken];
  return `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
}
const auth = twilioAuthHeader;

export class TwilioError extends Error {
  constructor(message: string, readonly status: number, readonly code?: number) {
    super(message);
  }
}

async function call<T>(s: TwilioSecrets, method: "GET" | "POST", path: string, form?: Record<string, string>): Promise<T> {
  if (!s.accountSid) throw new TwilioError("There's no Twilio account", 400);
  const res = await fetch(`${base()}/2010-04-01/Accounts/${encodeURIComponent(s.accountSid)}${path}`, {
    method,
    headers: { Authorization: auth(s), ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as T & { message?: string; code?: number };
  if (!res.ok) {
    const reason = res.status === 401 ? "Twilio rejected the Account SID or Auth Token" : (json.message ?? `Twilio answered ${res.status}`);
    throw new TwilioError(reason, res.status, json.code);
  }
  return json;
}

export function looksLikeSid(sid: string) {
  return /^AC[0-9a-fA-F]{32}$/.test(sid);
}

/** Checks the credentials work; returns the account's name. */
export async function twilioAccount(s: TwilioSecrets): Promise<{ name: string; status: string }> {
  const json = await call<{ friendly_name?: string; status?: string }>(s, "GET", ".json");
  return { name: json.friendly_name ?? "Twilio account", status: json.status ?? "active" };
}

export async function sendSms(s: TwilioSecrets, from: string, to: string, body: string): Promise<{ sid: string }> {
  const sender: Record<string, string> = from.startsWith("MG") ? { MessagingServiceSid: from } : { From: from };
  const json = await call<{ sid: string }>(s, "POST", "/Messages.json", { To: to, Body: body, ...sender });
  return { sid: json.sid };
}

/** Rings someone. Twilio asks `url` what to say when they answer, and tells `statusUrl` how it ended. */
export async function placeCall(s: TwilioSecrets, from: string, to: string, opts: { url: string; statusUrl: string }): Promise<{ sid: string }> {
  // Rings for 25 seconds, so it usually stops before voicemail; half an hour at most, put through or not.
  const json = await call<{ sid: string }>(s, "POST", "/Calls.json", { To: to, From: from, Url: opts.url, Method: "POST", StatusCallback: opts.statusUrl, StatusCallbackMethod: "POST", Timeout: "25", TimeLimit: "1800" });
  return { sid: json.sid };
}

/**
 * Buys a UK mobile number that can text and, when there's one to be had, call,
 * with its incoming texts and calls already pointed at `smsUrl` and `voiceUrl`. UK numbers need a regulatory bundle
 * (proof of address) approved on the account: pass its SID, and the address
 * SID if Twilio asks for one.
 */
export async function buyUkMobile(
  s: TwilioSecrets,
  opts: { friendlyName: string; smsUrl: string; voiceUrl: string; bundleSid?: string; addressSid?: string; /** Only a number that takes calls will do. */ mustRing?: boolean },
): Promise<{ sid: string; number: string }> {
  const available = async (query: string) =>
    (await call<{ available_phone_numbers?: { phone_number: string }[] }>(s, "GET", `/AvailablePhoneNumbers/GB/Mobile.json?${query}&PageSize=5`)).available_phone_numbers?.[0]?.phone_number;
  const number = (await available("SmsEnabled=true&VoiceEnabled=true")) ?? (opts.mustRing ? undefined : await available("SmsEnabled=true"));
  if (!number) throw new TwilioError("Twilio has no UK mobile numbers available to buy right now", 404);
  const bought = await call<{ sid: string; phone_number: string }>(s, "POST", "/IncomingPhoneNumbers.json", {
    PhoneNumber: number,
    FriendlyName: opts.friendlyName.slice(0, 64),
    SmsUrl: opts.smsUrl,
    SmsMethod: "POST",
    VoiceUrl: opts.voiceUrl,
    VoiceMethod: "POST",
    ...(opts.bundleSid ? { BundleSid: opts.bundleSid } : {}),
    ...(opts.addressSid ? { AddressSid: opts.addressSid } : {}),
  });
  return { sid: bought.sid, number: bought.phone_number };
}

const numbersBase = () => (process.env.TWILIO_NUMBERS_API_URL ?? process.env.TWILIO_API_URL ?? "https://numbers.twilio.com").replace(/\/+$/, "");

async function numbersCall<T>(s: TwilioSecrets, path: string): Promise<T> {
  const res = await fetch(`${numbersBase()}/v2/RegulatoryCompliance${path}`, { headers: { Authorization: auth(s) }, signal: AbortSignal.timeout(15_000) });
  const json = (await res.json().catch(() => ({}))) as T & { message?: string; code?: number };
  if (!res.ok) throw new TwilioError(res.status === 401 ? "Twilio rejected the Account SID or Auth Token" : (json.message ?? `Twilio answered ${res.status}`), res.status, json.code);
  return json;
}

/**
 * The account's approved UK mobile regulatory bundle and the address in it,
 * found through Twilio's API so nobody copies SIDs into settings. Settings
 * TWILIO_BUNDLE_SID / TWILIO_ADDRESS_SID still win if they're set.
 * Null when the account has no approved UK mobile bundle yet.
 */
export async function ukMobileBundle(s: TwilioSecrets): Promise<{ bundleSid: string; addressSid?: string } | null> {
  const setBundle = process.env.TWILIO_BUNDLE_SID?.trim();
  const setAddress = process.env.TWILIO_ADDRESS_SID?.trim() || undefined;
  if (setBundle) return { bundleSid: setBundle, addressSid: setAddress };
  const list = await numbersCall<{ results?: { sid: string }[] }>(s, "/Bundles?Status=twilio-approved&IsoCountry=GB&NumberType=mobile&PageSize=20");
  const bundleSid = list.results?.[0]?.sid;
  if (!bundleSid) return null;
  let addressSid = setAddress;
  if (!addressSid) {
    const items = await numbersCall<{ results?: { object_sid: string }[] }>(s, `/Bundles/${bundleSid}/ItemAssignments?PageSize=50`).catch(() => ({ results: [] }));
    addressSid = items.results?.find((i) => i.object_sid.startsWith("AD"))?.object_sid;
  }
  if (!addressSid) {
    const addresses = await call<{ addresses?: { sid: string }[] }>(s, "GET", "/Addresses.json?IsoCountry=GB&PageSize=20").catch(() => ({ addresses: [] }));
    addressSid = addresses.addresses?.[0]?.sid;
  }
  return { bundleSid, addressSid };
}

/** Points a number Tenurage already owns (by its SID) at a new address. */
export async function pointNumber(s: TwilioSecrets, numberSid: string, smsUrl: string, voiceUrl: string): Promise<void> {
  await call(s, "POST", `/IncomingPhoneNumbers/${numberSid}.json`, { SmsUrl: smsUrl, SmsMethod: "POST", VoiceUrl: voiceUrl, VoiceMethod: "POST" });
}

/**
 * Points the sending number's incoming texts and calls at Tenurage, so replies reach
 * the app. Returns false when the sender isn't a number on this account.
 */
export async function setIncomingWebhook(s: TwilioSecrets, number: string, url: string, voiceUrl: string): Promise<boolean> {
  if (!number.startsWith("+")) return false;
  const list = await call<{ incoming_phone_numbers?: { sid: string }[] }>(
    s,
    "GET",
    `/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(number)}`,
  );
  const sid = list.incoming_phone_numbers?.[0]?.sid;
  if (!sid) return false;
  await call(s, "POST", `/IncomingPhoneNumbers/${sid}.json`, { SmsUrl: url, SmsMethod: "POST", VoiceUrl: voiceUrl, VoiceMethod: "POST" });
  return true;
}

/**
 * Twilio signs each webhook: base64 HMAC-SHA1, keyed with the auth token, of
 * the full URL followed by every POST parameter's name and value, sorted by name.
 */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

export function validTwilioSignature(authToken: string, signature: string | null, urls: string[], params: Record<string, string>): boolean {
  if (!signature) return false;
  const given = Buffer.from(signature);
  return urls.some((url) => {
    const expected = Buffer.from(twilioSignature(authToken, url, params));
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}

export interface OfferReply {
  accept: boolean;
  code: string | null;
}

const YES = new Set(["YES", "Y", "YEAH", "YEP", "ACCEPT", "OK", "OKAY"]);
const NO = new Set(["NO", "N", "NOPE", "DECLINE", "PASS"]);

/** Reads "YES", "yes 4821", "No, 4821" and so on. Null when it isn't an answer. */
export function parseOfferReply(body: string): OfferReply | null {
  const words = body.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 4) return null;
  const answer = words.find((w) => YES.has(w) || NO.has(w));
  if (!answer) return null;
  const code = words.find((w) => /^\d{4}$/.test(w)) ?? null;
  return { accept: YES.has(answer), code };
}

const escapeXml = (t: string) => t.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
const xml = (inside: string) => new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${inside}</Response>`, { headers: { "Content-Type": "text/xml; charset=utf-8" } });

export function twiml(message?: string): Response {
  return xml(message ? `<Message>${escapeXml(message)}</Message>` : "");
}

// What a call does next, in order. Words are always escaped here.
export const say = (words: string) => `<Say voice="Polly.Amy-Neural" language="en-GB">${escapeXml(words)}</Say>`;
export const pause = (seconds = 1) => `<Pause length="${seconds}"/>`;
/** Says something and waits for one key; with `speech`, for a key or an answer in words. */
export const ask = (action: string, words: string, opts: { speech?: boolean; seconds: number }) =>
  `<Gather action="${escapeXml(action)}" method="POST" numDigits="1" timeout="${opts.seconds}"${opts.speech ? ' input="dtmf speech" language="en-GB" speechTimeout="3"' : ' input="dtmf"'}>${say(words)}</Gather>`;
export const dial = (number: string, callerId: string, action: string, statusUrl?: string) =>
  `<Dial answerOnBridge="true" timeout="25" callerId="${escapeXml(callerId)}" action="${escapeXml(action)}" method="POST"><Number${statusUrl ? ` statusCallback="${escapeXml(statusUrl)}" statusCallbackEvent="completed"` : ""}>${escapeXml(number)}</Number></Dial>`;
/** Puts them through to someone who talks over the internet. `action` says what's next when that side leaves; Twilio skips it if the caller hangs up first, so `statusUrl` hears either way. */
export const talkOn = (sip: string, opts: { seconds: number; action: string; statusUrl: string }) =>
  `<Dial answerOnBridge="true" timeout="15" timeLimit="${opts.seconds}" action="${escapeXml(opts.action)}" method="POST"><Sip statusCallback="${escapeXml(opts.statusUrl)}" statusCallbackEvent="completed" statusCallbackMethod="POST">${escapeXml(sip)}</Sip></Dial>`;
export const engaged = () => xml(`<Reject reason="busy"/>`);
export const redirectTo = (url: string) => `<Redirect method="POST">${escapeXml(url)}</Redirect>`;
export const voice = (...steps: string[]) => xml(`${steps.join("")}<Hangup/>`);
