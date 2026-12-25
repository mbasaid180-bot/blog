// Builds data/warsh.json from the quran-text dataset (https://github.com/quran-ws/quran-text).
// The Quran text is copied codepoint for codepoint. Never edit it by hand.
// Usage: node build-data.mjs <warsh.json> <ayah-map.json> <out.json>
import { readFileSync, writeFileSync } from "node:fs";
const [src, map, out] = process.argv.slice(2);
const d = JSON.parse(readFileSync(src)), m = JSON.parse(readFileSync(map));
const marks = new Map();
for (const [pos, t] of d.marks) marks.set(pos, [...(marks.get(pos) ?? []), d.mark_types[t]]);
const word = (p) => {
  let before = "", after = "";
  for (const k of marks.get(p) ?? []) k.side === "before" ? (before += k.sign + " ") : (after += k.sign);
  return before + d.words[p] + after;
};
const run = (a, b) => Array.from({ length: b - a }, (_, i) => word(a + i));

// Warsh recordings are cut by the Hafs numbering: collect the files that hold each Warsh ayah.
const files = new Map(), covers = new Map();
for (const e of m.ayahs) {
  const w = e.warsh;
  if (w.relation === "unnumbered") continue;
  for (let a = w.ayah; a <= (w.ayah_last ?? w.ayah); a++) {
    const k = `${w.surah}:${a}`, f = `${e.surah}:${e.ayah}`;
    files.set(k, [...(files.get(k) ?? []), e.ayah]);
    covers.set(f, [...(covers.get(f) ?? []), k]);
  }
}
const juzOf = (p) => d.juz_starts.filter((x) => x <= p).length;
const surahs = d.surahs.map((s) => {
  const start = d.surah_starts[s.number - 1];
  const ayahs = Array.from({ length: s.ayah_count }, (_, i) => {
    const k = s.first_ayah + i, from = d.ayah_starts[k], to = d.ayah_starts[k + 1] ?? d.words.length;
    const f = files.get(`${s.number}:${i + 1}`);
    // x: the recording also contains words of a neighbouring ayah
    const x = f.some((h) => covers.get(`${s.number}:${h}`).length > 1);
    return { w: run(from, i + 1 < s.ayah_count ? to : (d.surah_starts[s.number] ?? d.words.length)), f, j: juzOf(from), ...(x && { x: 1 }) };
  });
  const lead = run(start, d.ayah_starts[s.first_ayah]);
  return { n: s.number, name: s.name_ar, bsm: s.has_basmalah, ...(lead.length && { lead }), ayahs };
});
// 480 thumns, 8 to a hizb: first ayah (s:a), number of ayahs, opening words. m: starts inside its first ayah,
// which then belongs to the previous thumn too.
const starts = d.ayah_starts, at = (p) => { let k = starts.findLastIndex((x) => x <= p); return k; };
const thumns = d.thumn_starts.map((p, i) => {
  if (d.surah_starts.includes(p) && !starts.includes(p)) p = starts.find((x) => x > p); // unnumbered basmalah
  const next = d.thumn_starts[i + 1] ?? d.words.length, k = at(p), last = at(next - 1);
  const s = d.surahs.findLast((x) => x.first_ayah <= k);
  const mid = starts[k] !== p;
  return { s: s.number, a: k - s.first_ayah + 1, n: last - k + 1, o: d.words.slice(p, Math.min(p + 4, starts[k + 1] ?? d.words.length)).join(" "), ...(mid && { m: 1 }) };
});
writeFileSync(out, JSON.stringify({ source: "quran-ws/quran-text, KFGQPC UthmanicWarsh v3.0", surahs, thumns }));
