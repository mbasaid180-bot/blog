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
test("new ayahs stay in the chosen surah and skip known ones", () => {
  const st = C.freshState(); assert.deepEqual(C.nextNew(st, 3, 7), []);
  st.current = { s: 67, a: 5 }; st.cards["67:6"] = C.learned(1);
  assert.deepEqual(C.nextNew(st, 3, 30), ["67:5", "67:7", "67:8"]);
  st.current.a = 30; assert.deepEqual(C.nextNew(st, 3, 30), ["67:30"]);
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
