// Follows a recitation: aligns recognised speech with the expected words. Pure logic, tested in tests/recite.test.mjs.
// It compares letters, not vowels or tajweed: speech recognition returns unvowelled text.
export const norm = (t) => t.normalize("NFD").replace(/[ٱࡰ-ࢇ]/g, "ا").replace(/ے|ۑ|ى/g, "ي").replace(/ة/g, "ه").replace(/ـ/g, "").replace(/[^\u0621-\u064A]/g, "").replace(/ء/g, "");
const skel = (t) => { const n = norm(t); return n.replace(/ا/g, "") || n; };

const NAMES = { ا: "الف", ل: "لام", م: "ميم", ص: "صاد", ر: "را", ك: "كاف", ه: "ها", ي: "يا", ع: "عين", ط: "طا", س: "سين", ح: "حا", ق: "قاف", ن: "نون" };
const OPENERS = new Set(["الم", "المص", "الر", "المر", "كهيعص", "طه", "طسم", "طس", "يس", "ص", "حم", "عسق", "ق", "ن"]);

/** One expected word: spellings lists the forms a recogniser may write for it. */
export function expect(spellings, opener = false) {
  const c = new Set(spellings.map(skel).filter(Boolean));
  for (const s of spellings) if (opener && OPENERS.has(norm(s))) c.add(skel([...norm(s)].map((l) => NAMES[l]).join("")));
  return [...c];
}
export const tokens = (t) => t.split(/\s+/).map(skel).filter(Boolean);

function oneOff(a, b) { // edit distance of exactly one
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return a.length === b.length ? a.slice(i + 1) === b.slice(i + 1) : a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
// a match is rewarded, so one skipped word followed by a right one beats "said nothing relevant"
const HIT = -0.5, NEAR = 0.4, SUB = 1, SKIP = 1, INS = 0.6;
/** 0 same letters, NEAR one letter apart, null otherwise */
function cost(cands, h) {
  if (cands.includes(h)) return 0;
  return h.length >= 3 && cands.some((c) => c.length >= 3 && oneOff(c, h)) ? NEAR : null;
}

/**
 * words: expect() results. heard: recognised text so far. done: the reciter has stopped.
 * Returns a status per word: "ok", "near" (one letter apart), "bad" (another word, or skipped), or null (not reached or not sure yet).
 */
export function follow(words, heard, done = false) {
  const H = tokens(heard), n = H.length, m = words.length, W = m + 1, D = new Float64Array((n + 1) * W).fill(Infinity), B = Array((n + 1) * W);
  D[0] = 0;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    const at = i * W + j, d = D[at];
    const go = (di, dj, c, how) => { const to = (i + di) * W + j + dj; if (d + c < D[to] - 1e-9) { D[to] = d + c; B[to] = [di, dj, how]; } };
    if (d === Infinity) continue;
    if (j < m) {
      if (i < n) {
        for (let k = 1, s = ""; k <= 5 && i + k <= n; k++) { // one word may be heard as several, e.g. the opening letters
          s += H[i + k - 1]; const c = cost(words[j], s);
          if (c === 0 || (k === 1 && c !== null)) go(k, 1, c || HIT, c ? "near" : "ok");
        }
        if (j + 1 < m && words[j].some((a) => words[j + 1].some((b) => a + b === H[i]))) go(1, 2, 2 * HIT, "ok");
        go(1, 1, SUB, "bad");
      }
      go(0, 1, SKIP, "bad");
    }
    if (i < n) go(1, 0, INS, null);
  }
  let j = 0; for (let x = 1; x <= m; x++) if (D[n * W + x] < D[n * W + j] - 1e-9) j = x;
  const out = Array(m).fill(null);
  for (let i = n; i || j;) { const [di, dj, how] = B[i * W + j]; for (let x = 1; x <= dj; x++) out[j - x] = how; i -= di; j -= dj; }
  // a mistake counts only once the reciter has clearly moved past it
  let after = 0;
  for (let x = m - 1; x >= 0; x--) { if (out[x] === "ok" || out[x] === "near") after++; else if (out[x] === "bad" && after < (done ? 1 : 2)) out[x] = null; }
  return out;
}
