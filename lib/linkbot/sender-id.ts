// The name a text comes from, instead of a number. Networks allow 11 letters,
// digits, spaces and a few signs. Nobody can reply to a name, so a text sent
// this way says which number to text.
//
// Anyone can sign up, and a text from "HMRC" is how people are robbed. So the
// name has to be made from the agency's own, and well-known ones are refused.

export const MAX_SENDER = 11;
const ENDINGS = new Set(["lettings", "letting", "estates", "estate", "agents", "agent", "agency", "property", "properties", "homes", "residential", "management", "group", "ltd", "limited", "llp", "plc", "co", "and", "&", "sales"]);
/** Networks block the general ones; the rest belong to someone else. */
const REFUSED = new Set(["SMS", "TEXT", "INFO", "VERIFY", "NOTIFY", "ALERT", "ALERTS", "MESSAGE", "MSG", "NOTICE", "SUPPORT", "SECURITY", "DELIVERY", "PARCEL", "BANK", "POLICE", "COURT", "COUNCIL", "SANTANDER", "HALIFAX", "MONZO", "STARLING", "REVOLUT", "BARCLAYS", "LLOYDS", "NATWEST", "RBS", "TSB", "NATIONWIDE", "VISA", "AMAZON", "APPLE", "GOOGLE", "MICROSOFT", "WHATSAPP", "EVRI", "DPD", "DHL", "UPS", "DVLA", "BT", "EE", "O2", "VODAFONE", "SKY", "TWILIO"]);
const REFUSED_START = /^(HMRC|GOVUK|NHS|HSBC|PAYPAL|ROYALMAIL|TENURAGE)/;

const clean = (name: string) => name.normalize("NFKD").replace(/[^A-Za-z0-9 &.\-_]/g, "").replace(/\s+/g, " ").trim();
const squash = (s: string) => clean(s).toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Whether every letter of `short` comes from `long`, in order, starting the same way. */
function madeFrom(short: string, long: string): boolean {
  if (short[0] !== long[0]) return false;
  let at = 0;
  for (const c of short) {
    at = long.indexOf(c, at) + 1;
    if (!at) return false;
  }
  return true;
}

/** Why an agency can't use a name, in words for whoever typed it, or null when it can. */
export function senderProblem(id: string, agency: string): string | null {
  const s = squash(id);
  if (id !== clean(id) || id.length > MAX_SENDER) return `Use up to ${MAX_SENDER} letters, numbers and spaces.`;
  if (s.length < 3 || !/[A-Z]/.test(s)) return "Use at least three letters or numbers, and not only numbers.";
  if (REFUSED.has(s) || REFUSED_START.test(s)) return `Texts can't come from "${id}".`;
  if (!madeFrom(s, squash(agency))) return `Use your agency's name, or a shorter version of it. Yours is ${agency}.`;
  return null;
}

/** The agency's name, cut down to fit: "Demo Lettings" is "Demo", "Bright & Sons Estates" is "BrightSons". Null when there's nothing usable. */
export function senderFrom(agency: string): string | null {
  const words = clean(agency).split(" ").filter(Boolean);
  const tries = [words.join(" "), words.join("")];
  while (words.length > 1 && ENDINGS.has(words.at(-1)!.toLowerCase().replace(/\.$/, ""))) {
    words.pop();
    tries.push(words.join(" "), words.filter((w) => w !== "&").join(""));
  }
  tries.push(words.filter((w) => w !== "&").join("").slice(0, MAX_SENDER));
  return tries.map((t) => t.trim()).find((t) => !senderProblem(t, agency)) ?? null;
}

/** The name an agency's texts come from: the one it chose while that still fits its name, or one made from it. */
export const senderOf = (chosen: string | null, agency: string) => (chosen && !senderProblem(chosen, agency) ? chosen : senderFrom(agency));

const CANT_MAKE_IT = " Reply if you can't make it.";
/** Whether a text asks for a reply, which a name can't get. A reminder's is reworded instead. */
export const wantsReply = (body: string) => /\brepl(y|ies)\b/i.test(body.replace(CANT_MAKE_IT, ""));

/** The same text for sending from a name: it needn't say who it's from first, but has to say where to answer. */
export function fromName(body: string, agency: string, number: string): string {
  const said = body.startsWith(`${agency}: `) ? body.slice(agency.length + 2) : body;
  if (said.endsWith(CANT_MAKE_IT)) return `${said.charAt(0).toUpperCase()}${said.slice(1, -CANT_MAKE_IT.length)}\nIf you can't make it, text ${number}. Text it STOP to opt out.`;
  return `${said.charAt(0).toUpperCase()}${said.slice(1).replace(/ Text STOP to opt out\.$/, "")}\nTo reply, text ${number}, or text it STOP to opt out.`;
}
