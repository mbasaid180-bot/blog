// Builds data/plain.json: everyday spelling of every Warsh word, used only to compare with recognised speech, never displayed.
// Usage: node build-plain.mjs <warsh.json> <hafs.json> <out.json>. Words are matched by the dataset's shared numbering.
import { readFileSync, writeFileSync } from "node:fs";
const [w, h] = process.argv.slice(2, 4).map((f) => JSON.parse(readFileSync(f)));
const numbers = (d) => { const miss = new Set(d.numbering.missing), join = new Map(d.numbering.written_joined.map((x) => [x.position, x.numbers])), out = [];
  for (let n = 1, p = 0; p < d.words.length; p++) { while (miss.has(n)) n++; const j = join.get(p); out.push(n); n = j ? j.at(-1) + 1 : n + 1; } return out; };
const plain = new Map(numbers(h).map((n, p) => [n, h.rasm_imlai[p]])), wn = numbers(w);
const out = w.surahs.map((s) => Array.from({ length: s.ayah_count }, (_, i) => {
  const k = s.first_ayah + i, from = w.ayah_starts[k], to = i + 1 < s.ayah_count ? w.ayah_starts[k + 1] : w.surah_starts[s.number] ?? w.words.length;
  return Array.from({ length: to - from }, (_, x) => (plain.get(wn[from + x]) ?? "" /* the source lacks a few words: the Warsh spelling is used alone */).replace(/\s+/g, "")).join(" ");
}));
writeFileSync(process.argv[4], JSON.stringify(out));
