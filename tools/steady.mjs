/** How often each case was solved out of `repeat`, and the range the true share may lie in (Wilson, 95 percent). Few repetitions give a wide range, and it is shown, not hidden. */
export function range(solved, n, z = 1.96) { if (!n) return null; const p = solved / n, d = 1 + z * z / n, mid = (p + z * z / (2 * n)) / d, half = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d; return [Math.max(0, mid - half), Math.min(1, mid + half)].map((x) => Math.round(x * 100) / 100); }
export function steady(rows, repeat) {
  const by = {}; for (const r of rows) (by[r.id] ??= []).push(r.ok); const all = Object.entries(by), solved = rows.filter((r) => r.ok).length;
  return { solved, of: rows.length, range: range(solved, rows.length), always: all.filter(([, x]) => x.length === repeat && x.every(Boolean)).map(([id]) => id), sometimes: all.filter(([, x]) => x.some(Boolean) && !x.every(Boolean)).map(([id, x]) => `${id} ${x.filter(Boolean).length} of ${x.length}`), never: all.filter(([, x]) => !x.some(Boolean)).map(([id]) => id) };
}
