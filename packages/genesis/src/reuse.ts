/**
 * What already exists that might meet a need, before anything new is considered. Plain word
 * matching over what each part says it does: no model, no guess, and an empty answer is allowed.
 */
export interface Offer { kind: string; name: string; about: string; /** Extra words that mean the same thing. */ also?: readonly string[] }
export interface Match<T extends Offer> { offer: T; score: number; words: string[] }

const COMMON = new Set("a about all an and any are as at be can could do does find for from get give has have help how i in is it its me my need needs of on or our please site some something someone that the their them there these they thing this to us use want was we what when where which who will with would you your website tool tools".split(" "));
const stem = (w: string) => (w.length > 5 ? w.replace(/(ations?|ings?|ers?|ies|es|s|ed)$/, "") : w.length > 3 ? w.replace(/s$/, "") : w);
const bag = (t: string) => new Set(t.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !COMMON.has(w)).map(stem));

export function whatFits<T extends Offer>(need: string, offers: readonly T[], most = 4): Match<T>[] {
  const asked = bag(need.slice(0, 300)); if (!asked.size) return [];
  const texts = offers.map((o) => ({ offer: o, name: bag(o.name), all: bag([o.name, o.about, ...(o.also ?? [])].join(" ")) }));
  // A word every part uses says nothing about which one fits.
  const rarity = (w: string) => Math.log(1 + texts.length / (1 + texts.filter((t) => t.all.has(w)).length));
  return texts.map(({ offer, name, all }) => { const words = [...asked].filter((w) => all.has(w)); return { offer, words, score: Math.round((words.reduce((n, w) => n + rarity(w) * (name.has(w) ? 1.5 : 1), 0) / asked.size) * 100) / 100 }; })
    // One shared word out of many is a coincidence, not a fit.
    .filter((m) => m.words.length * 2 >= asked.size).sort((a, b) => b.score - a.score || (a.offer.name < b.offer.name ? -1 : 1)).slice(0, most);
}
