import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as C from "../core.js";
const Q = JSON.parse(readFileSync(new URL("../data/warsh.json", import.meta.url)));
const counts = Q.surahs.map((s) => s.ayahs.length);

test("data: Warsh has 114 surahs, 6214 ayahs, none empty, each with a recording", () => {
  assert.equal(Q.surahs.length, 114);
  assert.equal(counts.reduce((a, b) => a + b), 6214);
  for (const s of Q.surahs) for (const a of s.ayahs) { assert.ok(a.w.length); assert.ok(a.f.length); assert.ok(a.j >= 1 && a.j <= 30); }
});
test("data: recording numbers follow Hafs", () => {
  assert.deepEqual(Q.surahs[0].ayahs[0].f, [2]);
  assert.equal(counts[1], 285);
  assert.deepEqual(Q.surahs[1].ayahs[0].f, [1, 2]);
  assert.deepEqual(Q.surahs[1].ayahs[284].f, [286]);
});
test("intervals grow, hesitation holds, forgetting restarts", () => {
  let c = C.learned(100); assert.equal(c.due, 101);
  c = C.grade(c, 2, 101); assert.equal(c.due, 104);
  c = C.grade(c, 1, 104); assert.equal(c.due, 107);
  c = C.grade(c, 0, 107); assert.deepEqual([c.step, c.due, c.lapses], [0, 108, 1]);
  for (let i = 0; i < 20; i++) c = C.grade(c, 2, 200); assert.equal(c.due, 320);
});
test("backlog is capped, most overdue first, shown in mushaf order", () => {
  const st = C.freshState();
  for (let i = 1; i <= 50; i++) st.cards[C.keyOf(2, i)] = { step: 0, due: 100 - i };
  const r = C.dueReviews(st, 100);
  assert.equal(r.keys.length, 30); assert.equal(r.waiting, 20);
  assert.equal(r.keys[0], "2:21"); assert.equal(r.keys.at(-1), "2:50");
  assert.equal(C.dueReviews(st, 100, 30).keys.length, 0);
});
test("new ayahs stay in the chosen surah or thumn and skip known ones", () => {
  const surah = (s, n) => Array.from({ length: n }, (_, i) => C.keyOf(s, i + 1));
  const st = C.freshState(); assert.deepEqual(C.nextNew(st, 3, []), []);
  st.current = { s: 67, a: 5 }; st.cards["67:6"] = C.learned(1);
  assert.deepEqual(C.nextNew(st, 3, surah(67, 31)), ["67:5", "67:7", "67:8"]);
  st.current.a = 31; assert.deepEqual(C.nextNew(st, 3, surah(67, 31)), ["67:31"]);
  st.current = { s: 105, a: 4, t: 479 }; // crosses into the next surahs
  assert.deepEqual(C.nextNew(st, 3, ["105:3", "105:4", "105:5", "106:1"]), ["105:4", "105:5", "106:1"]);
  assert.deepEqual(C.validate(st, counts, []).current, st.current);
});
test("data: 480 thumns cover every ayah in order", () => {
  const all = Q.surahs.flatMap((s) => s.ayahs.map((_, i) => C.keyOf(s.n, i + 1)));
  assert.equal(Q.thumns.length, 480); let end = 0;
  for (const t of Q.thumns) {
    const i = all.indexOf(C.keyOf(t.s, t.a)); assert.equal(i, t.m ? end - 1 : end); end = i + t.n; assert.ok(t.n && t.o);
  }
  assert.equal(end, all.length); assert.equal(Q.thumns.filter((t) => t.m).length, 12);
  assert.deepEqual([Q.thumns[456].s, Q.thumns[456].a], [72, 1]); assert.deepEqual([Q.thumns[472].s, Q.thumns[472].a], [87, 1]);
});
test("marking known spreads reviews and keeps existing progress", () => {
  const st = C.freshState(); st.cards["2:1"] = { step: 5, due: 900 };
  const n = C.markKnown(st, Array.from({ length: 31 }, (_, i) => C.keyOf(2, i + 1)), 100);
  assert.equal(n, 30); assert.equal(st.cards["2:1"].due, 900);
  assert.equal(st.cards["2:2"].due, 101); assert.equal(st.cards["2:31"].due, 102);
});
test("streak survives until today ends", () => {
  assert.equal(C.streak({ 9: 1, 8: 1 }, 10), 2); assert.equal(C.streak({ 10: 1, 9: 1 }, 10), 2); assert.equal(C.streak({ 8: 1 }, 10), 0);
});
test("day number follows the local calendar", () => {
  assert.equal(C.dayNumber(new Date(2026, 0, 2, 0, 1)) - C.dayNumber(new Date(2026, 0, 1, 23, 59)), 1);
});
test("daily reminder starts at the next occurrence and repeats", () => {
  const now = new Date(2026, 11, 31, 21, 0);
  assert.deepEqual(C.slot("20:30", 20, now), ["20270101T203000", "20270101T205000"]);
  assert.deepEqual(C.slot("23:50", 20, now), ["20261231T235000", "20270101T001000"]);
  const ics = C.reminderIcs("20:30", 20, "x", now);
  assert.match(ics, /RRULE:FREQ=DAILY\r\n/); assert.match(ics, /DTSTAMP:\d{8}T\d{6}Z\r\n/); assert.match(ics, /BEGIN:VALARM/);
  for (const t of ["24:00", "7:00", null, "07:60"]) assert.equal(C.isTime(t), false);
});
test("backup round-trips and bad files are refused", () => {
  const st = C.freshState(); st.cards["2:285"] = C.learned(5); st.current = { s: 2, a: 3 }; C.bump(st, 5, "n");
  assert.deepEqual(C.validate(JSON.parse(JSON.stringify(st)), counts, ["dosary"]), st);
  for (const bad of [null, {}, { v: 1, cards: { "2:286": C.learned(1) } }, { v: 1, cards: { "<b>": {} } }, { v: 1, cards: { "1:1": { step: 99, due: 1 } } }])
    assert.throws(() => C.validate(bad, counts, ["dosary"]));
});

test("account copy: packs, unpacks, and a complete memorisation fits in one document", () => {
  const st = C.freshState(); st.at = 1766000000000;
  Q.surahs.forEach((s) => s.ayahs.forEach((_, i) => (st.cards[C.keyOf(s.n, i + 1)] = { step: 6, due: 20900, last: 20800, lapses: 12 })));
  for (let d = 0; d < 1500; d++) st.log[20000 + d] = { n: 20, r: 30 };
  const doc = JSON.stringify(C.pack(st)); assert.ok(doc.length < 200 * 1024, String(doc.length));
  assert.deepEqual(C.validate(C.unpack(JSON.parse(doc)), counts, ["dosary"]), st);
});
test("reconcile: newer side wins, both changed merge, nothing is lost", () => {
  const mk = (at, cards) => ({ ...C.freshState(), at, cards });
  const a = { step: 1, due: 9, last: 5 }, b = { step: 2, due: 12, last: 8 };
  const l = mk(10, { "1:1": a }), r = mk(20, { "1:1": b, "1:2": a });
  assert.equal(C.reconcile(l, null, 0), l); assert.equal(C.reconcile(l, r, 10), r); assert.equal(C.reconcile(r, l, 10), r);
  assert.equal(C.reconcile(mk(0, {}), r, 0), r);
  const m = C.reconcile(mk(30, { "1:1": a, "1:3": a }), r, 5);
  assert.deepEqual(m.cards, { "1:1": b, "1:2": a, "1:3": a }); assert.equal(m.at, 31);
});
