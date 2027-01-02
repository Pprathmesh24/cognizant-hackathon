import type { Capability } from "../../genesis/src/index.ts";

export type Menu = "beef" | "trout" | "garden" | "children";
/** Dietary needs are shared as counts only. */
export const DIETS = ["vegetarian", "vegan", "gluten_free", "dairy_free", "nut_free"] as const;
export type Diet = (typeof DIETS)[number];
export type Travel = "drive" | "air" | "train";
export type Rsvp = "pending" | "yes" | "no";

export interface Guest {
  id: string;
  name: string;
  household: string;
  status: Rsvp;
  menu: Menu | null;
  diet: Diet | null;
  travel: Travel | null;
  /** Minutes after midnight when the guest is ready to be collected. */
  readyAt: number | null;
  needsRoom: boolean;
  stepFree: boolean;
  /** Which simulated wave of replies this guest belongs to. Demo only. */
  wave: number;
}

/** Requests carry counts only: never names, contacts or notes. */
export interface RoomRequest { event_ref: string; version: number; check_in: string; nights: number; doubles: number; singles: number; step_free: number; guests: number; /** What matters most to the couple when rooms are chosen. */ prefer?: "price" | "nearest" }
export interface Pickup { place: "airport" | "station"; ready_at: number; passengers: number; step_free: number }
export interface TravelRequest { event_ref: string; version: number; date: string; arrive_by: number; /** When the same vehicles take everyone home. */ leave_at?: number; pickups: Pickup[] }
export interface MealTotals { event_ref: string; version: number; as_of: string; date: string; confirmed_meals: number; by_menu: Record<Menu, number> }
export type DietTotals = Partial<Record<Diet, number>>;
/** What a venue or photographer needs to price a day. */
export interface EventRequest { event_ref: string; version: number; date: string; guests: number; starts: number; ends: number }

export interface Result { ok: boolean; reason?: string; sly_data?: Record<string, unknown>; [key: string]: unknown }
export type Catalogue = Record<string, Capability>;

/** Written out by hand. The built-in formatter loads its language data on first use, which alone took a new Worker past the free plan's 10 ms. */
export const money = (pence: number) => {
  const p = Math.round(Math.abs(pence));
  return `£${pence < 0 && p ? "-" : ""}${String(Math.floor(p / 100)).replace(/\B(?=(\d{3})+$)/g, ",")}.${String(p % 100).padStart(2, "0")}`;
};
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** 2027-06-12 as "Saturday, 12 June 2027", by hand for the same reason. */
export const longDate = (date: string) => { const d = new Date(`${date}T12:00:00Z`); return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
export const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export const obj = (properties: Record<string, unknown> = {}, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
export const int = (description: string, minimum: number, maximum: number) => ({ type: "integer", minimum, maximum, description });
export const str = (description: string, maxLength = 200) => ({ type: "string", maxLength, description });
export const pick = (description: string, values: readonly string[]) => ({ type: "string", enum: [...values], description });
export const date = (description: string) => ({ type: "string", format: "date", description });
