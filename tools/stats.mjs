/**
 * The one way in which every report here works out a middle and a slowest 5%.
 * Middle: the middle value, or the mean of the two middle ones when their number is even.
 * P95, by nearest rank: of n values from small to large, the one at place ceil(0.95 * n). It is always a value that was measured. With fewer than 20 values it is simply the largest.
 */
const sorted = (l) => l.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
export const middle = (l) => { const s = sorted(l), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
export const p95 = (l) => { const s = sorted(l); return s.length ? s[Math.ceil(s.length * 0.95) - 1] : null; };
