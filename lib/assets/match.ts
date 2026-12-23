import { sameName } from "@/lib/walkthroughs/rules";

// Whether two records are the same thing. When it isn't clear, it's nobody's
// guess to make: null, and a person chooses.

export interface Thing {
  name: string;
  room: string;
  brand: string;
  model: string;
}

/** The asset a walkthrough's item is, if only one fits. */
export function sameThing<A extends Thing & { id: string }>(item: Thing, assets: A[], taken: ReadonlySet<string> = new Set()): A | null {
  const free = assets.filter((a) => !taken.has(a.id));
  const only = (list: A[]) => (list.length === 1 ? list[0]! : null);
  const here = (list: A[]) => only(list) ?? only(list.filter((a) => sameName(a.room, item.room)));
  if (item.model) {
    const model = here(free.filter((a) => a.model && sameName(a.model, item.model) && (!a.brand || !item.brand || sameName(a.brand, item.brand))));
    if (model) return model;
  }
  const clash = (a: A) => (["brand", "model"] as const).some((k) => a[k] && item[k] && !sameName(a[k], item[k]));
  const named = free.filter((a) => sameName(a.name, item.name) && !clash(a));
  // The same name in another room is only the same thing when one of them doesn't say which room.
  return only(named.filter((a) => sameName(a.room, item.room))) ?? only(named.filter((a) => !a.room || !item.room));
}

const words = (s: string): string[] => s.toLowerCase().match(/[a-z]+/g) ?? [];
/** "Combi boiler" → "boiler": the word that says what it is. */
const kindOf = (name: string) => words(name.split(/[(,]| with | in /i)[0]!).at(-1) ?? "";
/** The asset a repair is about, from its title: "Boiler won't light". Null unless exactly one fits. */
export function aboutAsset<A extends { name: string }>(title: string, assets: A[]): A | null {
  const said = words(title);
  const fits = assets.filter((a) => {
    const kind = kindOf(a.name);
    return kind.length > 2 && (said.includes(kind) || said.includes(`${kind}s`));
  });
  return fits.length === 1 ? fits[0]! : null;
}
