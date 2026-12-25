// Builds the claude.ai artifact copy. Usage: node build-hosted.mjs <folder of SSSAAA.mp3 files> <out>
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
const [src, out] = process.argv.slice(2), app = new URL("../", import.meta.url).pathname;
mkdirSync(`${out}/audio`, { recursive: true });
for (const f of ["app.js", "core.js", "mic.js", "recite.js", "data/plain.json", "style.css", "data/warsh.json", "fonts/UthmanicWarsh-v-3.0.ttf", "fonts/readex-pro-arabic-wght-normal.woff2", "fonts/readex-pro-latin-wght-normal.woff2"]) cpSync(app + f, `${out}/${f}`);
const search = "تطبيق لحفظ القرآن الكريم ومراجعته برواية ورش عن نافع. يختار المستخدم أي سورة وآية، فيحفظ بإخفاء الكلمات تدريجيًا، ثم يراجع على فترات متباعدة، مع مؤقّت للوِرد اليومي وتذكير وتلاوة. Quran memorization (hifz) app with spaced repetition, Warsh.";
writeFileSync(`${out}/index.html`, readFileSync(app + "index.html", "utf8")
  .replace('<html lang="ar" dir="rtl">', '<html lang="ar" dir="rtl" data-host="claude">')
  .replace("</title>", `</title>\n<meta name="claude:search" content="${search}">`)
  .replace(/<link rel="(manifest|icon|apple-touch-icon)".*\n/g, ""));
const by = {};
for (const f of readdirSync(src).filter((f) => /^\d{6}\.mp3$/.test(f)).sort()) (by[+f.slice(0, 3)] ??= []).push(f);
const index = {};
for (const [s, fs] of Object.entries(by)) {
  if (fs.some((f, i) => +f.slice(3, 6) !== i + 1)) throw new Error("missing recitation in surah " + s);
  const bufs = fs.map((f) => readFileSync(`${src}/${f}`)); let at = 0;
  index[s] = [0, ...bufs.map((b) => (at += b.length))];
  writeFileSync(`${out}/audio/${String(s).padStart(3, "0")}.mp3`, Buffer.concat(bufs));
}
writeFileSync(`${out}/audio/index.json`, JSON.stringify(index));
