import type { Diet, Guest, Menu, Travel } from "./types.ts";

/** All people here are invented. */
const FIRST = "Amara Ben Chloe Dev Elena Femi Grace Hugo Imogen Jamal Kavya Leo Maya Noah Oluchi Priyanka Quentin Rosa Samir Tessa Uma Victor Wen Xanthe Yusuf Zadie Arlo Beatrix Cyrus Delphine".split(" ");
const LAST = "Adeyemi Barlow Chowdhury Drummond Ellery Fairweather Ghosh Hollis Iyer Jessop Kapoor Lindqvist Marlowe Nair Okafor Pemberton Quaye Rao Sutcliffe Thackeray".split(" ");

interface Segment { count: number; wave: number; travel: Travel; readyAt?: number[]; room: boolean; stepFree: number }

/** Wave 1: 80 say yes. Wave 2: 3 more. Wave 3: 250 in all, 75 needing rooms, 40 by air, 25 by train. */
const SEGMENTS: Segment[] = [
  { count: 4, wave: 1, travel: "air", readyAt: [605], room: true, stepFree: 0 },
  { count: 1, wave: 1, travel: "air", readyAt: [605], room: false, stepFree: 0 },
  { count: 2, wave: 1, travel: "train", readyAt: [672], room: true, stepFree: 1 },
  { count: 1, wave: 1, travel: "train", readyAt: [672], room: false, stepFree: 0 },
  { count: 72, wave: 1, travel: "drive", room: false, stepFree: 2 },
  { count: 3, wave: 2, travel: "drive", room: false, stepFree: 0 },
  { count: 26, wave: 3, travel: "air", readyAt: [560, 605, 650], room: true, stepFree: 2 },
  { count: 9, wave: 3, travel: "air", readyAt: [560, 605, 650], room: false, stepFree: 1 },
  { count: 16, wave: 3, travel: "train", readyAt: [612, 672], room: true, stepFree: 2 },
  { count: 6, wave: 3, travel: "train", readyAt: [612, 672], room: false, stepFree: 1 },
  { count: 27, wave: 3, travel: "drive", room: true, stepFree: 2 },
  { count: 83, wave: 3, travel: "drive", room: false, stepFree: 1 },
];
const DECLINES = 18;
/** One guest in nine needs something different, whatever their menu. */
const DIET: Array<Diet> = ["vegetarian", "gluten_free", "nut_free", "vegan", "dairy_free"];
const dietFor = (n: number, menu: Menu): Diet | null => (n % 9 !== 4 ? null : menu === "garden" ? "vegan" : DIET[Math.floor(n / 9) % 5]!);
const MENUS: Menu[] = ["beef", "garden", "trout", "beef", "trout", "garden", "beef", "children"];

/** A guest's reply once their wave has arrived. */
export interface SeedGuest extends Guest { reply: Pick<Guest, "status" | "menu" | "diet" | "travel" | "readyAt" | "needsRoom" | "stepFree"> }

export function seedGuests(): SeedGuest[] {
  const out: SeedGuest[] = [];
  let household = 0;
  const add = (wave: number, reply: SeedGuest["reply"], newHousehold: boolean) => {
    if (newHousehold) household++;
    const n = out.length;
    const live = wave === 1;
    const blank = { status: "pending" as const, menu: null, diet: null, travel: null, readyAt: null, needsRoom: false, stepFree: false };
    out.push({
      id: `g${String(n + 1).padStart(3, "0")}`,
      name: `${FIRST[(n * 7 + Math.floor(n / 30)) % FIRST.length]} ${LAST[(household * 3 + Math.floor(household / 20)) % LAST.length]}`,
      household: `h${String(household).padStart(3, "0")}`,
      wave, reply, ...(live ? reply : blank),
    });
  };
  for (const seg of SEGMENTS) {
    for (let i = 0; i < seg.count; i++) {
      // Households are pairs, and each pair arrives together.
      const pair = Math.floor(i / 2);
      const menu = MENUS[out.length % MENUS.length]!;
      add(seg.wave, {
        status: "yes", menu, diet: dietFor(out.length, menu), travel: seg.travel, needsRoom: seg.room,
        readyAt: seg.readyAt ? seg.readyAt[pair % seg.readyAt.length]! : null,
        stepFree: i % 2 === 0 && pair < seg.stepFree,
      }, i % 2 === 0);
    }
  }
  for (let i = 0; i < DECLINES; i++) add(3, { status: "no", menu: null, diet: null, travel: null, readyAt: null, needsRoom: false, stepFree: false }, i % 2 === 0);
  return out;
}

export interface WeddingProfile {
  partnerA: string; partnerB: string; date: string; ceremonyAt: number; arriveBy: number; endsAt: number;
  venue: string; place: string; /** Empty until the couple fill them in. */ address: string; dressCode: string; story: string[]; schedule: Array<{ at: number; what: string; where: string }>;
  style: "dusk" | "meadow" | "ink"; travelBudget: number;
  /** Choices sent to the caterer with a quote request. */
  menuExtras: string[];
  /** Mains the caterer withdrew, once the couple agreed what to do. Guests can no longer pick them. */
  menusGone: Menu[];
}

export function defaultProfile(over: Partial<WeddingProfile> = {}): WeddingProfile {
  return {
    partnerA: "Asha", partnerB: "Tom", date: "2027-06-12", ceremonyAt: 14 * 60, arriveBy: 13 * 60 + 30, endsAt: 24 * 60,
    venue: "Fennimore House", place: "Oxfordshire", address: "", dressCode: "", style: "dusk", travelBudget: 650_000, menuExtras: [], menusGone: [],
    story: [
      "We met on a delayed train, sharing the last two seats and one phone charger.",
      "Six years, two flats and a very opinionated cat later, Tom asked on the same platform.",
      "Now we would love you there for the next part.",
    ],
    schedule: [
      { at: 13 * 60 + 30, what: "Guests arrive", where: "The walled garden" },
      { at: 14 * 60, what: "Ceremony", where: "The orangery" },
      { at: 15 * 60, what: "Drinks and photographs", where: "The lake lawn" },
      { at: 17 * 60, what: "Dinner and speeches", where: "The long barn" },
      { at: 20 * 60, what: "Dancing", where: "The long barn" },
    ],
    ...over,
  };
}

export const BUDGET_LINES = [
  { id: "venue", label: "Venue", planned: 1_150_000, spent: 575_000 },
  { id: "catering", label: "Catering", planned: 1_350_000, spent: 0 },
  { id: "photography", label: "Photography", planned: 240_000, spent: 60_000 },
  { id: "flowers", label: "Flowers", planned: 160_000, spent: 0 },
  { id: "music", label: "Music", planned: 130_000, spent: 40_000 },
  { id: "travel", label: "Guest travel and rooms", planned: 650_000, spent: 0 },
];
