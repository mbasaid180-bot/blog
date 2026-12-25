import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { expect, follow, norm } from "../recite.js";
const load = (f) => JSON.parse(readFileSync(new URL("../data/" + f, import.meta.url)));
const Q = load("warsh.json").surahs, P = load("plain.json");
const words = (s, a) => Q[s - 1].ayahs[a - 1].w.map((w, i) => expect([w, P[s - 1][a - 1].split(" ")[i]], i < 2 && a <= 2));
const say = (s, a) => P[s - 1][a - 1].split(" ").map((p, i) => p || norm(Q[s - 1].ayahs[a - 1].w[i])).join(" ");

test("plain spelling lines up with every word and mostly shares its letters", () => {
  let far = 0, n = 0, empty = 0;
  Q.forEach((s, i) => s.ayahs.forEach((a, k) => { const p = P[i][k].split(" "); assert.equal(p.length, a.w.length);
    a.w.forEach((w, x) => { if (!p[x]) { empty++; return; } n++; const c = expect([w]), h = expect([p[x]]); if (c[0]?.[0] !== h[0]?.[0] && c[0]?.at(-1) !== h[0]?.at(-1)) far++; }); }));
  assert.ok(far / n < 0.005, `${far} of ${n}`); assert.equal(empty, 77);
});
test("a correct recitation of any ayah reveals every word", () => {
  Q.forEach((s) => s.ayahs.forEach((_, i) => { const r = follow(words(s.n, i + 1), say(s.n, i + 1)); assert.ok(r.every((x) => x === "ok"), `${s.n}:${i + 1} ${r}`); }));
});
test("words appear as they are said", () => {
  assert.deepEqual(follow(words(112, 1), "قل هو"), ["ok", "ok", null, null]);
  assert.deepEqual(follow(words(112, 1), ""), [null, null, null, null]);
});
test("a wrong word and a skipped word are marked once the reciter moves on", () => {
  const w = words(67, 1); // تبارك الذي بيده الملك وهو على كل شيء قدير
  const t = say(67, 1).split(" "), swap = [...t]; swap[3] = "السماء";
  assert.equal(follow(w, swap.slice(0, 4).join(" "))[3], null);
  assert.deepEqual(follow(w, swap.join(" ")).map((x) => x === "ok"), t.map((_, i) => i !== 3)); assert.equal(follow(w, swap.join(" "))[3], "bad");
  assert.equal(follow(w, t.filter((_, i) => i !== 3).join(" "))[3], "bad");
});
test("going back and correcting clears the mistake", () => {
  const t = say(67, 1).split(" "), h = [...t.slice(0, 3), "السماء", ...t.slice(4, 6), ...t.slice(3)];
  assert.ok(follow(words(67, 1), h.join(" ")).every((x) => x === "ok"));
});
test("isti'adha and basmala before the ayah are not mistakes", () => {
  assert.ok(follow(words(112, 1), "أعوذ بالله من الشيطان الرجيم بسم الله الرحمن الرحيم قل هو الله أحد").every((x) => x === "ok"));
});
test("opening letters said by name, and words joined or split by the recogniser", () => {
  assert.equal(follow(words(2, 1), "الف لام ميم ذلك الكتاب")[0], "ok");
  assert.equal(follow(words(19, 1), "كاف ها يا عين صاد")[0], "ok"); assert.equal(follow(words(68, 1), "نون والقلم")[0], "ok");
});
test("one letter off is flagged for checking, not accepted", () => {
  const t = say(2, 2).split(" "), i = t.indexOf("يؤمنون"); t[i] = "تؤمنون"; assert.ok(i > 0);
  assert.equal(follow(words(2, 2), t.join(" "))[i], "near");
});
test("another ayah altogether reveals almost nothing", () => {
  const r = follow(words(67, 1), say(2, 8), true); assert.ok(r.filter((x) => x === "ok").length <= 1, String(r));
});
test("a skipped word shows even in a very short ayah", () => {
  assert.deepEqual(follow(words(112, 2), "الصمد", true), ["bad", "ok"]);
});
test("any single skipped word is marked, and no other", () => {
  let n = 0, wrong = 0;
  Q.slice(66).forEach((s) => s.ayahs.forEach((x, i) => { const t = say(s.n, i + 1).split(" "); if (t.length < 5) return;
    const k = (i * 7) % (t.length - 3), r = follow(words(s.n, i + 1), t.filter((_, j) => j !== k).join(" "), true); n++;
    if (r.filter((x) => x === "bad").length !== 1 || r.some((x) => !x)) wrong++; }));
  assert.ok(n > 300 && wrong / n < 0.02, `${wrong} of ${n}`);
});
test("fast enough for a long passage", () => {
  const keys = Array.from({ length: 20 }, (_, i) => i + 1), w = keys.flatMap((a) => words(2, a)), h = keys.map((a) => say(2, a)).join(" ");
  const t = performance.now(); follow(w, h); assert.ok(performance.now() - t < 400, String(performance.now() - t));
});
