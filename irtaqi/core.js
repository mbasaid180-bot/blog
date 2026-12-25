// Pure scheduling logic: no DOM, no storage. Tested in tests/core.test.mjs.
export const LADDER = [1, 3, 7, 14, 30, 60, 120]; // days until the next review, per step
export const MAX_REVIEW = 30;

export const dayNumber = (d = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
export const keyOf = (s, a) => `${s}:${a}`;
export const parseKey = (k) => k.split(":").map(Number);
export const mushafOrder = (x, y) => { const [a, b] = parseKey(x), [c, d] = parseKey(y); return a - c || b - d; };

export const freshState = () => ({
  v: 1, at: 0, cards: {}, log: {}, current: null,
  settings: { daily: 3, reciter: "dosary", repeat: 3, size: 30, minutes: 20, time: null },
});

/** g: 0 forgot, 1 hesitated, 2 knew it. */
export function grade(card, g, today) {
  if (g === 0) return { step: 0, due: today + LADDER[0], last: today, lapses: (card.lapses ?? 0) + 1 };
  const step = g === 2 ? Math.min(card.step + 1, LADDER.length - 1) : card.step;
  return { step, due: today + LADDER[step], last: today, lapses: card.lapses ?? 0 };
}

export const learned = (today) => ({ step: 0, due: today + LADDER[0], last: today, lapses: 0 });

/** Ayahs due today. A backlog is served in portions, the most overdue first. */
export function dueReviews(state, today, done = 0) {
  const all = Object.keys(state.cards).filter((k) => state.cards[k].due <= today);
  const picked = all
    .sort((x, y) => state.cards[x].due - state.cards[y].due || mushafOrder(x, y))
    .slice(0, Math.max(0, MAX_REVIEW - done));
  return { keys: picked.sort(mushafOrder), waiting: all.length - picked.length };
}

/** The next ayahs to learn: only inside the surah or thumn the user picked (keys), from the ayah they picked. */
export function nextNew(state, count, keys) {
  if (!state.current) return [];
  const from = keyOf(state.current.s, state.current.a);
  return keys.filter((k) => mushafOrder(k, from) >= 0 && !state.cards[k]).slice(0, count);
}

/** Ayahs already memorised elsewhere: join the review, spread over the coming days. */
export function markKnown(state, keys, today, perDay = 15) {
  let i = 0;
  for (const k of keys) {
    if (state.cards[k]) continue;
    state.cards[k] = { step: 2, due: today + 1 + Math.floor(i++ / perDay), last: today, lapses: 0 };
  }
  return i;
}

export function streak(log, today) {
  let n = 0, d = log[today] ? today : today - 1; // today is not lost until it ends
  while (log[d]) { n++; d--; }
  return n;
}

export function bump(state, today, what) {
  const l = (state.log[today] ??= { n: 0, r: 0 });
  l[what]++;
}

export const MAX_MINUTES = 30;
export const isTime = (t) => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

/** Local start and end stamps of the next daily slot: no zone, so it follows the phone's clock. */
export function slot(time, minutes, now = new Date()) {
  const [h, m] = time.split(":").map(Number);
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
  if (from <= now) from.setDate(from.getDate() + 1);
  const p = (n) => String(n).padStart(2, "0");
  const f = (d) => `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
  return [f(from), f(new Date(+from + minutes * 6e4))];
}
/** A daily calendar event with an alarm. The fixed UID replaces the old event where the calendar supports it. */
export function reminderIcs(time, minutes, title, now = new Date()) {
  const [a, b] = slot(time, minutes, now);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//irtaqi//AR", "METHOD:PUBLISH", "BEGIN:VEVENT", "UID:daily@irtaqi",
    `SEQUENCE:${Math.floor(now / 6e4) % 1e9}`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, "")}`, `DTSTART:${a}`, `DTEND:${b}`, "RRULE:FREQ=DAILY",
    `SUMMARY:${title}`, "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${title}`, "TRIGGER:PT0S", "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
}

const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
/** Checks a backup file before it replaces anything. Returns a clean state or throws. */
export function validate(raw, counts, reciters) {
  if (!raw || raw.v !== 1 || typeof raw.cards !== "object" || !raw.cards) throw new Error("bad backup");
  const st = freshState();
  for (const [k, c] of Object.entries(raw.cards)) {
    const [s, a] = parseKey(k);
    if (k !== keyOf(s, a) || !int(s, 1, 114) || !int(a, 1, counts[s - 1])) throw new Error("bad ayah " + k);
    if (!c || !int(c.step, 0, LADDER.length - 1) || !int(c.due, 0, 1e6)) throw new Error("bad card " + k);
    st.cards[k] = { step: c.step, due: c.due, last: int(c.last, 0, 1e6) ? c.last : 0, lapses: int(c.lapses, 0, 1e6) ? c.lapses : 0 };
  }
  for (const [d, l] of Object.entries(raw.log ?? {}))
    if (/^\d+$/.test(d) && l && int(l.n, 0, 1e5) && int(l.r, 0, 1e5)) st.log[d] = { n: l.n, r: l.r };
  if (int(raw.at, 0, 1e15)) st.at = raw.at;
  const c = raw.current, o = raw.settings ?? {}, t = st.settings;
  if (c && int(c.s, 1, 114) && int(c.a, 1, counts[c.s - 1])) st.current = { s: c.s, a: c.a, ...(int(c.t, 1, 480) && { t: c.t }) };
  if (int(o.daily, 1, 20)) t.daily = o.daily;
  if (int(o.repeat, 1, 10)) t.repeat = o.repeat;
  if (int(o.size, 22, 44)) t.size = o.size;
  if (int(o.minutes, 5, 30)) t.minutes = o.minutes;
  if (isTime(o.time)) t.time = o.time;
  if (reciters.includes(o.reciter)) t.reciter = o.reciter;
  return st;
}

/* ---------- account copy: one document, at most 256 KiB, so cards are packed per surah ---------- */
export function pack(st) {
  const cards = {};
  for (const k of Object.keys(st.cards).sort(mushafOrder)) {
    const [s, a] = parseKey(k), c = st.cards[k];
    (cards[s] ??= []).push([a, c.step, c.due, c.last ?? 0, c.lapses ?? 0].join());
  }
  for (const s in cards) cards[s] = cards[s].join(";");
  return { v: st.v, at: st.at, current: st.current, settings: st.settings, log: st.log, cards };
}
export function unpack(doc) {
  const cards = {};
  for (const [s, t] of Object.entries(doc.cards ?? {}))
    for (const x of String(t).split(";")) { const [a, step, due, last, lapses] = x.split(",").map(Number); cards[keyOf(+s, a)] = { step, due, last, lapses }; }
  return { ...doc, cards };
}
/** base: the stamp both copies last agreed on. Only when both changed since are they merged. */
export function reconcile(local, remote, base) {
  if (!remote || remote.at === base || remote.at === local.at) return local;
  if (local.at === base || !local.at) return remote;
  const [newer, older] = local.at > remote.at ? [local, remote] : [remote, local];
  const out = { ...newer, at: Math.max(local.at, remote.at) + 1, cards: { ...older.cards }, log: { ...older.log }, current: newer.current ?? older.current };
  for (const [k, c] of Object.entries(newer.cards)) if (!out.cards[k] || (c.last ?? 0) >= (out.cards[k].last ?? 0)) out.cards[k] = c;
  for (const [d, l] of Object.entries(newer.log)) { const o = out.log[d]; out.log[d] = o ? { n: Math.max(o.n, l.n), r: Math.max(o.r, l.r) } : l; }
  return out;
}
