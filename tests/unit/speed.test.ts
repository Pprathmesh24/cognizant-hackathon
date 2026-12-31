import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { london } from "../../apps/edge/src/workspace.ts";
import { longDate, money } from "../../packages/vow/src/types.ts";
// @ts-expect-error plain JavaScript, kept apart from our types on purpose
import { pounds } from "../../partners/juniper/src/kitchen.mjs";

const root = new URL("../../", import.meta.url).pathname, DAY = 86_400_000;
const code = ["apps/edge/src", "packages/genesis/src", "packages/vow/src", "partners/juniper/src"].flatMap((d) => readdirSync(root + d, { recursive: true }).map((f) => `${d}/${f}`).filter((f) => /\.m?[jt]s$/.test(f)));

describe("a new Worker answers its first request quickly", () => {
  it("no server code loads the runtime's language and time zone data, which took most of the free plan's 10 ms", () => {
    expect(code.length).toBeGreaterThan(40);
    const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code.filter((f) => /\.toLocale\w*\(|\bIntl\.|\.localeCompare\(/.test(strip(readFileSync(root + f, "utf8"))))).toEqual([]);
  });
  it("only the used part of the schema library is imported", () => {
    expect(code.filter((f) => /import \{[^}]*\bz\b[^}]*\} from "zod/.test(readFileSync(root + f, "utf8")))).toEqual([]);
  });
});

describe("what is written by hand reads exactly as the built-in formatters did", () => {
  it("money, in both businesses' code and ours", () => {
    const was = (p: number) => `£${(p / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const amounts = [0, 1, 99, 100, 99_999, 100_000, 123_456_789, 99_999_999_999, -1, -50, -123_456, ...Array.from({ length: 5000 }, (_, i) => i * 739)];
    expect(amounts.map(money)).toEqual(amounts.map(was)); expect(amounts.map(pounds)).toEqual(amounts.map(was));
  });
  it("dates", () => {
    expect(longDate("2027-06-12")).toBe("Saturday, 12 June 2027"); expect(longDate("2028-02-29")).toBe("Tuesday, 29 February 2028");
    for (let t = Date.UTC(2027, 0, 1, 12); t < Date.UTC(2036, 0, 1); t += DAY) {
      const d = new Date(t), part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
      expect(longDate(d.toISOString().slice(0, 10))).toBe(`${part({ weekday: "long" })}, ${part({ day: "numeric" })} ${part({ month: "long" })} ${part({ year: "numeric" })}`);
    }
  });
  it("London time, on every day and through both clock changes", () => {
    const zone = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    const was = (day: string, time: string) => { const guess = Date.parse(`${day}T${time}:00Z`), p = Object.fromEntries(zone.formatToParts(guess).map((x) => [x.type, x.value])); return guess - (Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`) - guess); };
    for (let t = Date.UTC(2026, 11, 1); t < Date.UTC(2036, 0, 1); t += DAY) { const day = new Date(t).toISOString().slice(0, 10); for (const time of ["00:00", "00:30", "01:00", "01:30", "02:00", "14:00", "23:30"]) expect(london(day, time).getTime(), `${day} ${time}`).toBe(was(day, time)); }
  });
});
