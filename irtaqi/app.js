import * as C from "./core.js";
import * as mic from "./mic.js";
import { expect, follow } from "./recite.js";

const RECITERS = {
  dosary: { name: "إبراهيم الدوسري", dir: "warsh/warsh_ibrahim_aldosary_128kbps" },
  yassin: { name: "ياسين الجزائري", dir: "warsh/warsh_yassin_al_jazaery_64kbps" },
};
const STORE = "irtaqi.v1";
// "claude": the copy hosted as a claude.ai artifact (no remote audio, pop-ups, service worker or plain downloads)
const HOSTED = document.documentElement.dataset.host === "claude";
const $ = (s, r = document) => r.querySelector(s), app = $("#app");
let Q, counts, total, st, session = null, selected = null;

const today = () => C.dayNumber();
const surah = (n) => Q.surahs[n - 1];
const ayah = (k) => { const [s, a] = C.parseKey(k); return surah(s).ayahs[a - 1]; };
const place = (k) => { const [s, a] = C.parseKey(k); return `سورة ${surah(s).name}، الآية ${a}`; };
const ayat = (n) => n === 1 ? "آية واحدة" : n === 2 ? "آيتان" : n % 100 >= 3 && n % 100 <= 10 ? `${n} آيات` : `${n} آية`;
const days = (n) => n === 1 ? "يوم واحد" : n === 2 ? "يومان" : n % 100 >= 3 && n % 100 <= 10 ? `${n} أيام` : `${n} يومًا`;

function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 4000); }
/** A yes/no question inside the page: confirm() is blocked in some frames. */
function ask(text, yes) {
  return new Promise((done) => {
    const d = document.createElement("dialog"), p = document.createElement("p"), r = document.createElement("div"); p.textContent = text; r.className = "row";
    for (const [t, v] of [[yes, "yes"], ["إلغاء", ""]]) { const b = document.createElement("button"); b.className = "btn"; b.textContent = t; b.onclick = () => d.close(v); r.append(b); }
    d.append(p, r); d.onclose = () => { d.remove(); done(d.returnValue === "yes"); };
    document.body.append(d); d.showModal();
  });
}
function save() { st.at = Math.max(Date.now(), st.at + 1); keep(); push(); }

/* ---------- account copy (hosted version only) ---------- */
let remote = null, base = 0, busy = false, dirty = false, sync = "off"; // off | wait | ok | error
try { base = +localStorage.getItem(STORE + ".base") || 0; } catch {}
const setBase = (n) => { base = n; try { localStorage.setItem(STORE + ".base", n); } catch {} };
const clean = (doc) => C.validate(C.unpack(doc), counts, Object.keys(RECITERS));
async function push() {
  dirty = true; if (!remote || sync === "wait" || busy) return;
  busy = true;
  while (dirty) {
    dirty = false; const at = st.at, doc = C.pack(st);
    try { await remote.set(doc); setBase(at); sync = "ok"; }
    catch {
      await new Promise((r) => setTimeout(r, 1500 + Math.random() * 1500));
      try { await remote.set(C.pack(st)); setBase(st.at); sync = "ok"; }
      catch { if (sync !== "error") toast("تعذّر حفظ تقدّمك في حسابك. هو محفوظ مؤقتًا في هذا المتصفح."); sync = "error"; break; }
    }
  }
  busy = false;
}
/** Resolves once the account copy has been read, or after ten seconds. */
async function connect() {
  sync = "wait";
  let open; const ready = new Promise((r) => (open = r)); setTimeout(() => { if (sync === "wait") toast("لم يصل تقدّمك المحفوظ في حسابك بعد. سيُدمج عند وصوله."); open(); }, 10000);
  (async () => {
    const [db, user] = await Promise.all([window.claude?.use("db"), window.claude?.use("user")]), id = await user?.id();
    if (!db || !id) { sync = "off"; return open(); }
    const ref = db.doc(`data/users/${id}/state`);
    ref.onSnapshot((snap) => {
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites || busy) return;
      let r = null; try { if (snap.exists) r = clean(snap.data()); } catch { sync = "error"; toast("تعذّرت قراءة النسخة المحفوظة في حسابك، ولم نغيّرها."); return open(); }
      remote = ref; const next = C.reconcile(st, r, base), changed = next !== st; sync = "ok"; st = next;
      if (changed) { keep(); applySize(); if (!session && shown) route(); }
      if (r && st.at === r.at) setBase(r.at); else if (st.at) push();
      open();
    }, () => { sync = "error"; open(); });
  })().catch(() => { sync = "error"; open(); });
  return ready;
}
function keep() {
  try { localStorage.setItem(STORE, JSON.stringify(st)); }
  catch { if (!HOSTED) toast("تعذّر حفظ تقدّمك على هذا الجهاز. تحقّق من أن المتصفح ليس في وضع التصفح الخفي."); }
}
function load() {
  let raw = null;
  try { raw = localStorage.getItem(STORE); if (raw) return C.validate(JSON.parse(raw), counts, Object.keys(RECITERS)); }
  catch { try { if (raw) localStorage.setItem(STORE + ".damaged", raw); } catch {} toast("تعذّرت قراءة التقدّم المحفوظ. إن كانت لديك نسخة احتياطية فاسترجعها من الإعدادات."); }
  const f = C.freshState(); if (HOSTED) f.settings.reciter = "yassin"; return f;
}

/* ---------- audio ---------- */
// The hosted copy ships some recitations: audio/067.mp3 holds the surah's files end to end, audio/index.json their byte offsets.
let shipped = {}; const buffers = new Map();
const local = (s) => HOSTED && st.settings.reciter === "yassin" && shipped[s];
const pad = (n) => String(n).padStart(3, "0");
const remoteUrl = (s, f) => `https://everyayah.com/data/${RECITERS[st.settings.reciter].dir}/${pad(s)}${pad(f)}.mp3`;
function fetchSurah(s) {
  if (!buffers.has(s)) buffers.set(s, fetch(`audio/${pad(s)}.mp3`).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).catch((e) => { buffers.delete(s); throw e; }));
  return buffers.get(s);
}
const warm = (s) => { if (local(s)) fetchSurah(s).catch(() => {}); };
/** A listen button, or links that open the recitation in a new page where the frame blocks remote audio. */
function listenBtn(act, label, keys) {
  if (!HOSTED || keys.every((k) => local(C.parseKey(k)[0]))) return `<button class="btn wide" data-do="${act}" data-play="${label}"></button>`;
  return `<div class="row">${keys.map((k) => ayah(k).f.map((f) => `<a class="btn" target="_blank" rel="noopener" href="${remoteUrl(C.parseKey(k)[0], f)}">${keys.length > 1 ? `استمع إلى الآية ${C.parseKey(k)[1]}` : "استمع في صفحة جديدة"}</a>`).join("")).join("")}</div>`;
}
const audio = new Audio(); let playing = null;
function stop() { playing = null; audio.pause(); paintPlay(); if (hearing) { hearing = null; clearTimeout(quietT); mic.stop(); } }
function play(keys, times) {
  if (playing) return stop();
  // one file can hold parts of two neighbouring ayahs: play it once per round
  const files = [...new Set(keys.flatMap((k) => ayah(k).f.map((f) => `${C.parseKey(k)[0]}:${f}`)))];
  playing = { files, i: 0, left: times }; step();
}
async function step() {
  const p = playing, [s, f] = C.parseKey(p.files[p.i]); paintPlay();
  let url = remoteUrl(s, f);
  if (local(s)) {
    try { const b = await fetchSurah(s); if (playing !== p) return; url = URL.createObjectURL(new Blob([b.slice(shipped[s][f - 1], shipped[s][f])], { type: "audio/mpeg" })); }
    catch { if (playing === p) fail(); return; }
  }
  if (audio.src.startsWith("blob:")) URL.revokeObjectURL(audio.src);
  audio.src = url;
  audio.play().catch((e) => { if (playing === p && e.name !== "AbortError") fail(); });
  paintPlay();
}
function fail() { stop(); toast("تعذّر تشغيل التلاوة. تحقّق من اتصالك بالإنترنت."); }
audio.onended = () => {
  if (!playing) return;
  if (++playing.i >= playing.files.length) { playing.i = 0; if (--playing.left < 1) return stop(); }
  step();
};
audio.onerror = () => { if (playing) fail(); };
function paintPlay() { document.querySelectorAll("[data-play]").forEach((b) => (b.textContent = playing ? "إيقاف التلاوة" : b.dataset.play)); }

/* ---------- Quran text ---------- */
const DIG = "٠١٢٣٤٥٦٧٨٩";
const end = (a) => `<span class="end">${String(a).replace(/\d/g, (d) => DIG[d])}</span>`;
const plain = (k) => ayah(k).w.join(" ") + " " + end(C.parseKey(k)[1]);
const basmala = () => surah(1).lead.join(" ");
/** hide(i): should word i start hidden? */
const masked = (keys, hide) => { let i = 0; return keys.map((k) => ayah(k).w.map((w) => hide(i++) ? `<span class="w hid" role="button" aria-label="كلمة مخفية">${w}</span>` : `<span class="w">${w}</span>`).join(" ") + " " + end(C.parseKey(k)[1])).join(" "); };
function reveal(el) { el.classList.remove("hid"); el.removeAttribute("role"); el.removeAttribute("aria-label"); }

/* ---------- what can be memorised as a unit: a surah or a thumn ---------- */
let ALL; // every ayah key in mushaf order
const ORD = ["الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن"];
const thumnName = (t) => `الثمن ${ORD[(t - 1) % 8]} من الحزب ${Math.ceil(t / 8)}`;
function scope(id) {
  const n = +id.slice(1);
  if (id[0] === "s") return { id, name: `سورة ${surah(n).name}`, keys: surah(n).ayahs.map((_, i) => C.keyOf(n, i + 1)), up: "surahs", upName: "كل السور" };
  const t = Q.thumns[n - 1], i = ALL.indexOf(C.keyOf(t.s, t.a));
  return { id, t: n, mid: t.m, name: thumnName(n), keys: ALL.slice(i, i + t.n), up: `hizb-${Math.ceil(n / 8)}`, upName: `الحزب ${Math.ceil(n / 8)}` };
}
const scopeOf = (c) => scope(c.t ? "t" + c.t : "s" + c.s);
const knownIn = (keys) => keys.filter((k) => st.cards[k]).length;
const bar = (k, n) => k ? `<div class="bar"><b style="width:${(k / n) * 100}%"></b></div>` : "";
const NOW = ` <span class="small now">تحفظه الآن</span>`;

/* ---------- today ---------- */
const doneToday = () => st.log[today()] ?? { n: 0, r: 0 };
function plan() {
  const d = doneToday(), rev = C.dueReviews(st, today(), d.r), keys = st.current ? scopeOf(st.current).keys : [];
  return { rev, d, fresh: C.nextNew(st, Math.max(0, st.settings.daily - d.n), keys), left: C.nextNew(st, 1, keys).length };
}
function stairs() {
  const all = Array(31).fill(0), got = Array(31).fill(0);
  Q.surahs.forEach((s) => s.ayahs.forEach((a, i) => { all[a.j]++; if (st.cards[C.keyOf(s.n, i + 1)]) got[a.j]++; }));
  const full = all.filter((n, j) => j && got[j] === n).length;
  return `<div class="stairs" role="img" aria-label="الأجزاء المكتملة: ${full} من 30">${all.slice(1).map((n, i) => {
    const p = got[i + 1] / n; return `<i class="${p === 1 ? "full" : ""}" style="height:${10 + (i * 90) / 29}%"><b style="height:${p ? Math.max(6, p * 100) : 0}%"></b></i>`; }).join("")}</div>
    <p class="dim small">كل درجة جزء من القرآن، من الأول إلى الثلاثين.</p>`;
}
function home() {
  const { rev, fresh, left, d } = plan(), cur = st.current && scopeOf(st.current), n = Object.keys(st.cards).length, s = C.streak(st.log, today());
  const work = rev.keys.length + fresh.length;
  let body;
  if (!n && !st.current) body = `<div class="panel"><h2>ابدأ من حيث تريد</h2><p>اختر أي ثمن أو سورة أو آية. لا يلزمك ترتيب معيّن، ويمكنك تغيير اختيارك متى شئت.</p><div class="row"><a href="#ahzab" class="btn main">اختر حزبًا وثمنًا</a><a href="#surahs" class="btn">اختر سورة</a></div></div>`;
  else {
    const newLine = !cur ? "لم تختر بعد" : fresh.length ? ayat(fresh.length) : left ? "تمّ" : "اكتمل";
    body = `<div class="panel"><h2>وِرد اليوم</h2>${st.settings.time ? `<p class="dim">موعدك اليوم ${st.settings.time}، لمدة ${mins(st.settings.minutes)}.</p>` : `<p><a href="#options">حدّد ساعة الحفظ والتذكير اليومي</a></p>`}<ul class="plan">
      <li><span>مراجعة</span><span>${rev.keys.length ? ayat(rev.keys.length) : d.r ? "تمّت" : "لا شيء اليوم"}</span></li>
      <li><span>حفظ جديد${cur ? `<br><a class="small" href="#${cur.t ? "thumn-" + cur.t : "surah-" + st.current.s}">${cur.name}</a>` : ""}</span><span>${newLine}</span></li></ul>
      ${rev.waiting ? `<p class="dim small">بقيت ${ayat(rev.waiting)} للمراجعة، ستوزَّع على الأيام القادمة.</p>` : ""}
      ${work ? `<button class="btn main wide" data-do="start">ابدأ الوِرد</button>` : `<p>${d.n + d.r ? "أتممت وِرد اليوم، بارك الله فيك." : "لا يوجد وِرد الآن."}</p>`}
      ${!work && left ? `<button class="btn wide" data-do="more">احفظ آية إضافية</button>` : ""}
      ${!left ? `<div class="row" style="margin-top:10px">${cur?.t && cur.t < 480 ? `<button class="btn" data-do="nextThumn">انتقل إلى ${thumnName(cur.t + 1)}</button>` : ""}<a class="btn" href="#${cur?.t || !cur ? "ahzab" : "surahs"}">اختر ما تحفظه</a></div>` : ""}</div>`;
  }
  app.innerHTML = `<h1>ارتقي</h1><p class="dim">برواية ورش عن نافع</p>${stairs()}
    <div class="facts"><div><strong>${n}</strong><span class="dim small">آية محفوظة من ${total}</span></div><div><strong>${s}</strong><span class="dim small">أيام متواصلة</span></div></div>${body}`;
}

/* ---------- session ---------- */
const mins = (n) => n === 1 ? "دقيقة واحدة" : n === 2 ? "دقيقتان" : n >= 3 && n <= 10 ? `${n} دقائق` : `${n} دقيقة`;
setInterval(() => { if (session && !document.hidden) { session.sec++; paintTime(); } }, 1000);
function paintTime() {
  const c = $("#clock"), n = $("#limit"); if (!c || !session) return;
  const m = Math.floor(session.sec / 60), goal = st.settings.minutes, left = session.q.length - session.i > 1;
  c.textContent = `${m}:${String(session.sec % 60).padStart(2, "0")}`;
  const t = m >= C.MAX_MINUTES ? "وصلت إلى نصف ساعة، وهذا حدّك اليومي. أنهِ هذه الآية ثم توقّف، فتقدّمك محفوظ." : m >= goal && left ? `أكملت ${mins(goal)}. يمكنك التوقف بعد هذه الآية أو المتابعة حتى نصف ساعة.` : "";
  if (n.textContent !== t) { n.textContent = t; n.hidden = !t; }
}
function start(extra = 0) {
  const p = plan(), fresh = extra ? C.nextNew(st, extra, scopeOf(st.current).keys) : p.fresh;
  const q = [...p.rev.keys.map((k) => ({ t: "review", k })), ...fresh.map((k) => ({ t: "learn", k, stage: 0 }))];
  if (fresh.length > 1) q.push({ t: "link", keys: fresh });
  if (q.length) { session = { q, i: 0, r: 0, n: 0, sec: 0 }; location.hash = "#session"; }
}
function advance() { stop(); session.i++; sessionView(); scrollTo(0, 0); }
const STAGES = ["استمع واقرأ من المصحف", "اقرأ وأكمل الكلمات المخفية", "اقرأ من حفظك"];
function sessionView() {
  if (!session) return void (location.hash = "#today");
  const it = session.q[session.i];
  if (!it) {
    const { r, n, sec } = session; session = null;
    app.innerHTML = `<h1>أتممت وِردك</h1><p>${[r && `راجعت ${ayat(r)}`, n && `حفظت ${ayat(n)}`].filter(Boolean).join("، و") || "بارك الله فيك"}${sec >= 60 ? ` في ${mins(Math.floor(sec / 60)).replace("دقيقتان", "دقيقتين")}` : ""}.</p>
      <p class="dim">«اقْرَأْ وَارْتَقِ وَرَتِّلْ كَمَا كُنْتَ تُرَتِّلُ فِي الدُّنْيَا»<br><span class="small">رواه أبو داود والترمذي</span></p>
      <a href="#today" class="btn main wide" style="text-align:center;text-decoration:none">العودة إلى البداية</a>`;
    return;
  }
  const keys = it.keys ?? [it.k], [s, a] = C.parseKey(keys[0]);
  const cue = a > 1 ? `<p class="quran cue">${plain(C.keyOf(s, a - 1))}</p>` : `<p class="dim" style="text-align:center">أول السورة</p>`;
  const hide = it.t === "learn" ? [() => false, (i) => i % 2 === 1, () => true][it.stage] : () => true;
  const title = it.t === "review" ? "مراجعة" : it.t === "link" ? "اربط آيات اليوم" : "حفظ جديد";
  const hint = it.t === "review" ? "اقرأ الآية من حفظك، ثم اكشفها وصحّح لنفسك." : it.t === "link" ? "اقرأ الآيات متتابعة من حفظك، ثم اكشفها." : STAGES[it.stage];
  app.innerHTML = `<div class="top"><span class="dim small">${session.i + 1} من ${session.q.length}</span><span id="clock" class="clock" aria-label="الوقت"></span><button class="btn" data-do="quit">خروج</button></div>
    <p id="limit" class="limit" role="status" hidden></p>
    <h1>${title}</h1><p class="dim">${it.keys ? C.parseKey(keys.at(-1))[0] === s ? `سورة ${surah(s).name}، من الآية ${a} إلى ${C.parseKey(keys.at(-1))[1]}` : `من ${place(keys[0])} إلى ${place(keys.at(-1))}` : place(it.k)}</p>
    ${it.t === "learn" ? `<div class="steps" aria-hidden="true">${STAGES.map((_, i) => `<i class="${i <= it.stage ? "on" : ""}"></i>`).join("")}</div>` : ""}
    <p>${hint}</p>
    <div class="panel">${cue}<p class="quran" id="text">${masked(keys, hide)}</p></div>
    <p id="said" class="said" role="status" hidden></p>
    <div class="stack" id="acts"></div>`;
  paintActs(); paintTime(); keys.forEach((k) => warm(C.parseKey(k)[0]));
}
/* ---------- reciting aloud: words appear as they are said ---------- */
let spoken = null, hearing = null, quietT = 0; // spoken: everyday spelling of each ayah, only for comparing
const WHY = {
  not_granted: "الميكروفون غير مسموح به هنا. اسمح به من إعدادات المتصفح أو من أذونات الصفحة، ثم أعد المحاولة.",
  unavailable: "المتابعة بالصوت لا تعمل هنا. إن كنت داخل تطبيق Claude فافتح رابط ارتقي في متصفح Chrome.",
  no_mic: "لم أجد ميكروفونًا في هذا الجهاز.", dismissed: "يلزم السماح بالميكروفون لأتابع قراءتك.", retry: "اضغط مرة أخرى لأبدأ الاستماع.",
  silence: "لم أسمع شيئًا. اقترب من الميكروفون ثم أعد المحاولة.", rate_limited: "خدمة الاستماع مشغولة. أعد المحاولة بعد قليل.",
};
const wordsOf = (keys) => keys.flatMap((k) => { const [s, a] = C.parseKey(k), p = spoken?.[s - 1][a - 1].split(" ") ?? []; return ayah(k).w.map((w, i) => expect([w, p[i] ?? ""], a <= 2 && i < 2)); });
const say = (t) => { const e = $("#said"); if (e) { e.textContent = t; e.hidden = !t; } };
function recite() {
  stop(); const it = session.q[session.i], els = [...document.querySelectorAll("#text .w")], words = wordsOf(it.keys ?? [it.k]);
  els.forEach((e) => e.classList.remove("bad", "near", "ok"));
  const h = hearing = { text: "" }, got = new Set();
  const paint = (done) => {
    const res = follow(words, h.text, done);
    res.forEach((x, i) => { const e = els[i]; if (got.has(i)) return;
      e.classList.remove("bad", "near"); if (!x) return; e.classList.add(x);
      if (x !== "bad") reveal(e); if (x === "ok") got.add(i); });
    return res;
  };
  mic.start((text) => {
    if (hearing !== h) return; h.text = text; const res = paint(false); clearTimeout(quietT);
    if (res.at(-1) === "ok") quietT = setTimeout(() => mic.stop(true), got.size === els.length ? 600 : 3000);
  }, (reason) => {
    if (hearing !== h) return; hearing = null; clearTimeout(quietT); if (h.text.trim()) paint(true); paintActs();
    const n = (c) => els.filter((e) => e.classList.contains(c)).length, bad = n("bad"), near = n("near"), rest = els.length - n("ok") - bad - near;
    if (!h.text.trim()) return say(WHY[reason] ?? (reason === "stopped" || reason === "viewer_stopped" || reason === "hidden" ? WHY.silence : "تعذّر الاستماع. أعد المحاولة، أو اكشف الكلمات بنفسك."));
    say(got.size === els.length ? "قرأتها كاملة. راجع التشكيل والتجويد مع التلاوة." : [`سمعت ${got.size} من ${els.length} كلمة صحيحة.`,
      bad && "الأحمر: كلمة أخرى أو كلمة ناقصة. اضغط عليها لتراها.", near && "البرتقالي: قريبة، فتأكّد منها.", rest && !bad && "لم تكتمل القراءة بعد."].filter(Boolean).join(" "));
  });
  if (hearing === h) { paintActs(); say("أسمعك، اقرأ على مهل…"); }
}
function paintActs() {
  const it = session.q[session.i], keys = it.keys ?? [it.k], hidden = document.querySelectorAll(".w.hid").length;
  const listen = listenBtn("listen", keys.length > 1 || it.t === "review" || st.settings.repeat < 3 ? "استمع" : `استمع (${st.settings.repeat} مرات)`, keys)
    + (keys.some((k) => ayah(k).x) ? `<p class="dim small">يتضمن التسجيل هنا جزءًا من آية مجاورة.</p>` : "");
  const show = `<button class="btn main wide" data-do="recite">اقرأ بصوتك وسأتابعك</button><div class="row"><button class="btn" data-do="word">اكشف كلمة</button><button class="btn" data-do="all">اكشف الكل</button></div>`;
  if (hearing) { $("#acts").innerHTML = `<button class="btn main wide live" data-do="hush">توقّف</button>`; return; }
  let h;
  if (it.t === "learn" && it.stage < 2) h = listen + (hidden ? show : "") + `<button class="btn ${hidden ? "" : "main"} wide" data-do="next">التالي</button>`;
  else if (hidden) h = show + listen;
  else if (it.t === "review") h = `<div class="grades">${[["نسيتها", 0], ["تردّدت", 1], ["أتقنتها", 2]].map(([t, g]) => {
      const c = st.cards[it.k], n = it.again && g ? 1 : C.grade(c, g, today()).due - today();
      return `<button class="btn" data-do="grade" data-g="${g}">${t}<small>${g ? `بعد ${n === 1 ? "يوم" : n === 2 ? "يومين" : days(n)}` : "تعاد الآن"}</small></button>`; }).join("")}</div>` + listen;
  else if (it.t === "link") h = `<div class="row"><button class="btn" data-do="redo">أعِد</button><button class="btn main" data-do="linked">أتممت الربط</button></div>` + listen;
  else h = `<div class="row"><button class="btn" data-do="redo">أعِد من البداية</button><button class="btn main" data-do="learned">حفظتها</button></div>` + listen;
  $("#acts").innerHTML = h; paintPlay();
}

/* ---------- surahs ---------- */
const bare = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").replace(/ـ/g, "").replace(/ٱ/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");
function surahs() {
  app.innerHTML = `<h1>السور</h1>${switcher("surahs")}<p class="dim">اختر سورة لتحفظ منها أو لتسجّل ما تحفظه.</p>
    <input class="search" type="search" placeholder="ابحث باسم السورة أو رقمها" aria-label="ابحث عن سورة"><ul class="list"></ul>`;
  const draw = (q) => {
    const t = bare(q.trim());
    const l = Q.surahs.filter((s) => !t || bare(s.name).includes(t) || String(s.n) === t);
    $(".list").innerHTML = l.map((s) => {
      const k = s.ayahs.filter((_, i) => st.cards[C.keyOf(s.n, i + 1)]).length;
      return `<li><a href="#surah-${s.n}"><span class="num">${s.n}</span><span>${s.name}${!st.current?.t && st.current?.s === s.n ? NOW.replace("تحفظه", "تحفظها") : ""}${k ? `<div class="bar"><b style="width:${(k / s.ayahs.length) * 100}%"></b></div>` : ""}</span><span class="dim small">${k ? `${k} من ${s.ayahs.length}` : ayat(s.ayahs.length)}</span></a></li>`;
    }).join("") || `<li class="dim">لا توجد سورة بهذا الاسم.</li>`;
  };
  draw(""); $(".search").oninput = (e) => draw(e.target.value);
}
const switcher = (on) => `<div class="switch">${[["ahzab", "الأحزاب"], ["surahs", "السور"]].map(([h, x]) => `<a href="#${h}" ${h === on ? 'aria-current="page"' : ""}>${x}</a>`).join("")}</div>`;
function ahzab() {
  app.innerHTML = `<h1>الأحزاب</h1>${switcher("ahzab")}<p class="dim">اختر الحزب، ثم اختر الثمن الذي تريده منه.</p><ul class="list">${Array.from({ length: 60 }, (_, i) => {
    const h = i + 1, first = Q.thumns[i * 8], keys = [...new Set(ORD.flatMap((_, j) => scope("t" + (i * 8 + j + 1)).keys))], k = knownIn(keys);
    return `<li><a href="#hizb-${h}"><span class="num">${h}</span><span><span class="open">${first.o}</span>${st.current?.t && Math.ceil(st.current.t / 8) === h ? NOW : ""}${bar(k, keys.length)}</span><span class="dim small">${k ? `${k} من ${keys.length}` : surah(first.s).name}</span></a></li>`; }).join("")}</ul>`;
}
function hizb(h) {
  app.innerHTML = `<a class="back" href="#ahzab">كل الأحزاب</a><h1>الحزب ${h}</h1><p class="dim">اختر الثمن.</p><ul class="list">${ORD.map((o, j) => {
    const t = (h - 1) * 8 + j + 1, x = Q.thumns[t - 1], { keys } = scope("t" + t), k = knownIn(keys);
    return `<li><a class="thumn" href="#thumn-${t}"><span><strong>الثمن ${o}</strong>${st.current?.t === t ? NOW : ""}<br><span class="open">${x.o}</span>${bar(k, keys.length)}</span><span class="dim small">${surah(x.s).name}، ${x.a}<br>${k ? `${k} من ${keys.length}` : ayat(keys.length)}</span></a></li>`; }).join("")}</ul>
    <div class="row" style="margin-top:16px">${h > 1 ? `<a class="btn" href="#hizb-${h - 1}">الحزب ${h - 1}</a>` : ""}${h < 60 ? `<a class="btn" href="#hizb-${h + 1}">الحزب ${h + 1}</a>` : ""}</div>`;
}
let here = null; // the surah or thumn on screen
function reader(id) {
  here = scope(id); selected = null; const { keys, name, t, mid } = here, known = knownIn(keys), [it, all] = t ? ["هذا الثمن", "أحفظه من قبل"] : ["هذه السورة", "أحفظها من قبل"];
  new Set(keys.map((k) => C.parseKey(k)[0])).forEach(warm);
  const text = keys.map((k, i) => { const [s, a] = C.parseKey(k);
    return (a === 1 || (t && !i) ? `${i ? "</div>" : ""}${t ? `<h2 class="sname">سورة ${surah(s).name}</h2>` : ""}${a === 1 && surah(s).bsm ? `<p class="bsm">${basmala()}</p>` : ""}<div class="quran reader">` : "")
      + `<span class="ay ${st.cards[k] ? "known" : ""}" tabindex="0" role="button" data-k="${k}">${plain(k)}</span> `; }).join("") + "</div>";
  app.innerHTML = `<a class="back" href="#${here.up}">${here.upName}</a><h1>${name}</h1><p class="dim">${known} من ${ayat(keys.length)} محفوظة. اضغط على أي آية لتستمع إليها أو لتبدأ الحفظ منها.</p>
    ${mid ? `<p class="dim small">يبدأ هذا الثمن من وسط الآية ${C.parseKey(keys[0])[1]}، عند «<span class="open">${Q.thumns[t - 1].o}</span>»، وتظهر الآية هنا كاملة.</p>` : ""}
    <div class="row"><button class="btn main" data-do="pick" data-id="${id}" data-k="${keys[0]}">احفظ ${it}</button><button class="btn" data-do="known">${all}</button></div>
    <div class="panel" style="margin-top:16px">${text}</div>
    ${known ? `<button class="btn danger wide" data-do="forget">احذف تقدّمي في ${it}</button>` : ""}`;
}
function sheet(k) {
  closeSheet(); selected = k; const [s, a] = C.parseKey(k), c = st.cards[k];
  document.querySelector(`.ay[data-k="${k}"]`)?.classList.add("sel");
  const due = c && c.due - today();
  const e = document.createElement("div"); e.className = "sheet"; e.innerHTML = `<div class="stack"><div class="top"><strong>${place(k)}</strong><button class="btn" data-do="close">إغلاق</button></div>
    <p class="dim small">${c ? `محفوظة. المراجعة القادمة ${due <= 0 ? "اليوم" : due === 1 ? "غدًا" : due === 2 ? "بعد يومين" : `بعد ${days(due)}`}.` : "لم تُحفظ بعد."}${ayah(k).x ? " يتضمن تسجيلها جزءًا من آية مجاورة." : ""}</p>
    <div class="row"><button class="btn main" data-do="pick" data-id="${here.id}" data-k="${k}">احفظ من هنا</button></div>${listenBtn("hear", "استمع", [k])}
    <button class="btn wide" data-do="toggle">${c ? "أزِلها من محفوظاتي" : "أحفظها من قبل"}</button></div>`;
  document.body.append(e); paintPlay();
}
function closeSheet() { $(".sheet")?.remove(); $(".ay.sel")?.classList.remove("sel"); selected = null; }

/* ---------- settings ---------- */
function settings() {
  const o = st.settings, opt = (l, v) => l.map(([x, t]) => `<option value="${x}" ${x === v ? "selected" : ""}>${t}</option>`).join("");
  app.innerHTML = `<h1>الإعدادات</h1>
    <label class="field"><span>الحفظ الجديد كل يوم</span><select data-set="daily">${opt([1, 2, 3, 5, 7, 10, 15, 20].map((n) => [n, ayat(n)]), o.daily)}</select></label>
    <label class="field"><span>مدة الوِرد</span><select data-set="minutes">${opt([10, 15, 20, 25, 30].map((n) => [n, mins(n)]), o.minutes)}</select></label>
    <h2>التذكير اليومي</h2><p class="dim">اختر ساعة ثابتة، ثم أضفها إلى تقويم هاتفك لينبّهك كل يوم حتى والتطبيق مغلق.</p>
    <label class="field"><span>ساعة الحفظ</span><input type="time" data-set="time" value="${o.time ?? ""}"></label>
    <div class="row" style="margin-top:12px"><a class="btn" id="gcal" target="_blank" rel="noopener">أضف إلى تقويم Google</a>${HOSTED ? "" : `<button class="btn" data-do="ics">تقويم iPhone أو غيره</button>`}</div>
    <p class="dim small" style="margin-top:8px">إذا غيّرت الساعة لاحقًا فأضف التذكير من جديد واحذف القديم من التقويم.</p>
    <h2>التلاوة والمصحف</h2>
    <label class="field"><span>القارئ</span><select data-set="reciter">${opt(Object.entries(RECITERS).map(([k, r]) => [k, r.name]), o.reciter)}</select></label>
    <label class="field"><span>تكرار الآية عند الحفظ</span><select data-set="repeat">${opt([1, 2, 3, 5, 7, 10].map((n) => [n, n === 1 ? "مرة واحدة" : n === 2 ? "مرتان" : `${n} مرات`]), o.repeat)}</select></label>
    <label class="field"><span>حجم خط المصحف</span><select data-set="size">${opt([[24, "صغير"], [30, "متوسط"], [36, "كبير"], [42, "كبير جدًا"]], o.size)}</select></label>
    ${HOSTED ? `<p class="dim small" style="margin-top:8px">بصوت ياسين الجزائري تعمل التلاوة داخل التطبيق للفاتحة ومن الملك إلى الناس. بقية السور، وكل سور القارئ الآخر، تُفتح في صفحة جديدة.</p>` : ""}
    <h2>النسخة الاحتياطية</h2><p class="dim">${sync === "ok" ? "تقدّمك محفوظ في حسابك على Claude، وتجده على أي جهاز تدخل منه." : "تقدّمك محفوظ في هذا المتصفح فقط. إذا مسحت بياناته أو غيّرت الهاتف فستحتاج إلى هذه النسخة."}</p>
    <div class="row"><button class="btn" data-do="export">احفظ نسخة</button><button class="btn" data-do="import">استرجع نسخة</button></div><input type="file" accept=".json,application/json" hidden id="file">
    <h2>المصادر</h2><p class="dim small">نص القرآن الكريم وخطه: مجمع الملك فهد لطباعة المصحف الشريف، برواية ورش عن نافع، من بيانات <a href="https://github.com/quran-ws/quran-text">Quran.ws</a>. التلاوات: <a href="https://everyayah.com">EveryAyah</a>.</p>
    <p class="dim small">عند القراءة بصوتك تحوّل خدمة التعرّف على الكلام صوتك إلى نص، ولا يحفظ ارتقي الصوت. وهي تقارن الحروف فقط، فلا تكشف أخطاء التشكيل والتجويد، وقد تخطئ في السماع.</p><p class="dim small">هذا التطبيق يعينك على الحفظ والمراجعة، ولا يغني عن عرض حفظك على شيخ متقن.</p>`;
  paintCal();
}

/* ---------- actions ---------- */
const REMIND = "ساعة الحفظ، ارتقي";
const needTime = () => st.settings.time || (toast("اختر ساعة الحفظ أولًا."), $('[data-set="time"]').focus(), false);
function paintCal() {
  const a = $("#gcal"); if (!a) return;
  if (!st.settings.time) { a.removeAttribute("href"); a.setAttribute("role", "button"); a.tabIndex = 0; a.onclick = needTime; return; }
  a.onclick = null; a.removeAttribute("role");
  a.href = "https://calendar.google.com/calendar/render?" + new URLSearchParams({ action: "TEMPLATE", text: REMIND, dates: C.slot(st.settings.time, st.settings.minutes).join("/"), recur: "RRULE:FREQ=DAILY" });
}
async function download(name, text, type) {
  if (HOSTED) {
    try { const d = await window.claude?.use("downloads"); if (!d) throw 0; await d.save({ filename: name, data: text }); }
    catch { toast("لم تُحفظ النسخة على جهازك."); }
    return;
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
}
function choose(id, k) {
  const [s, a] = C.parseKey(k), c = scope(id); st.current = { s, a, ...(c.t && { t: c.t }) }; save(); closeSheet(); location.hash = "#today";
  const next = C.nextNew(st, 1, c.keys)[0]; toast(next ? `ستبدأ من ${place(next)}` : "كل الآيات من هذا الموضع محفوظة عندك.");
}
const acts = {
  start: () => start(), more: () => start(1),
  recite, hush() { say("لحظة…"); mic.stop(true); },
  quit() { stop(); session = null; location.hash = "#today"; },
  listen() { const it = session.q[session.i]; play(it.keys ?? [it.k], it.t === "learn" ? st.settings.repeat : 1); },
  word() { const e = $(".w.hid"); if (e) reveal(e); if (!$(".w.hid")) paintActs(); },
  all() { document.querySelectorAll(".w.hid").forEach(reveal); paintActs(); },
  next() { stop(); session.q[session.i].stage++; sessionView(); },
  redo() { stop(); const it = session.q[session.i]; if (it.t === "learn") it.stage = 0; sessionView(); },
  linked: advance,
  learned() { const k = session.q[session.i].k; st.cards[k] = C.learned(today()); C.bump(st, today(), "n"); session.n++; save(); advance(); },
  grade(b) {
    const it = session.q[session.i], g = +b.dataset.g;
    // a forgotten ayah comes back in the same session, and stays due tomorrow
    if (!it.again) { st.cards[it.k] = C.grade(st.cards[it.k], g, today()); C.bump(st, today(), "r"); session.r++; save(); }
    if (g === 0) session.q.splice(Math.min(session.i + 4, session.q.length), 0, { t: "review", k: it.k, again: true });
    advance();
  },
  pick(b) { choose(b.dataset.id, b.dataset.k); },
  nextThumn() { const t = st.current.t + 1; choose("t" + t, scope("t" + t).keys[0]); home(); scrollTo(0, 0); },
  async known() {
    const h = here; if (!(await ask(`هل تحفظ ${h.name} ${h.t ? "كاملًا؟ ستدخل آياته" : "كاملة؟ ستدخل آياتها"} في المراجعة على مدى الأيام القادمة.`, "نعم، أحفظ"))) return;
    C.markKnown(st, h.keys, today()); save(); reader(h.id);
  },
  async forget() {
    const h = here; if (!(await ask(`هل تحذف تقدّمك في ${h.name}؟ لا يمكن التراجع.`, "احذف"))) return;
    h.keys.forEach((k) => delete st.cards[k]); save(); reader(h.id);
  },
  toggle() { const k = selected, y = scrollY; if (st.cards[k]) delete st.cards[k]; else C.markKnown(st, [k], today()); save(); reader(here.id); scrollTo(0, y); sheet(k); },
  hear() { play([selected], 1); },
  close() { stop(); closeSheet(); },
  ics() { if (needTime()) download("irtaqi.ics", C.reminderIcs(st.settings.time, st.settings.minutes, REMIND), "text/calendar"); },
  export() {
    const d = new Date();
    download(`irtaqi-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.json`, JSON.stringify(st), "application/json");
  },
  import() { $("#file").click(); },
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-do]"); if (b) return acts[b.dataset.do](b);
  const w = e.target.closest(".w.hid"); if (w) { reveal(w); if (!$(".w.hid")) paintActs(); return; }
  const a = e.target.closest(".ay"); if (a) { stop(); sheet(a.dataset.k); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { stop(); closeSheet(); } if ((e.key === "Enter" || e.key === " ") && e.target.matches?.(".ay")) { e.preventDefault(); e.target.click(); } });
document.addEventListener("change", async (e) => {
  const k = e.target.dataset?.set;
  if (k) { st.settings[k] = k === "reciter" ? e.target.value : k === "time" ? (C.isTime(e.target.value) ? e.target.value : null) : +e.target.value; save(); applySize(); paintCal(); return; }
  if (e.target.id === "file" && e.target.files[0]) {
    try {
      const n = C.validate(JSON.parse(await e.target.files[0].text()), counts, Object.keys(RECITERS));
      if (await ask(`في النسخة ${ayat(Object.keys(n.cards).length)} محفوظة. هل تستبدل بها تقدّمك الحالي؟`, "استبدل")) { n.at = st.at; st = n; save(); applySize(); settings(); toast("تم استرجاع النسخة."); }
    } catch { toast("هذا الملف ليس نسخة صالحة من تطبيق ارتقي. لم يتغيّر شيء."); }
    e.target.value = "";
  }
});
const applySize = () => document.documentElement.style.setProperty("--size", st.settings.size + "px");

function route() {
  stop(); closeSheet(); const h = location.hash.slice(1) || "today", m = h.match(/^(surah|thumn|hizb)-(\d+)$/), n = m && +m[2], max = { surah: 114, thumn: 480, hizb: 60 }[m?.[1]];
  if (h !== "session") session = null;
  if (m && n >= 1 && n <= max) m[1] === "hizb" ? hizb(n) : reader(m[1][0] + n); else if (h === "ahzab") ahzab(); else if (h === "surahs") surahs(); else if (h === "options") settings(); else if (h === "session") sessionView(); else home();
  $("#tabs").hidden = h === "session";
  const tab = m || h === "ahzab" ? "surahs" : h; document.querySelectorAll("nav a").forEach((a) => a.getAttribute("href") === "#" + tab ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  scrollTo(0, 0);
}
let shown = 0;
document.addEventListener("visibilitychange", () => { if (document.hidden && hearing) mic.stop(true); if (!document.hidden && !session && shown !== today()) { shown = today(); route(); } });

try {
  const r = await fetch("data/warsh.json"); if (!r.ok) throw new Error(r.status);
  Q = await r.json(); counts = Q.surahs.map((s) => s.ayahs.length); total = counts.reduce((a, b) => a + b); ALL = Q.surahs.flatMap((s) => s.ayahs.map((_, i) => C.keyOf(s.n, i + 1)));
  st = load();
  if (HOSTED) { await Promise.all([connect(), fetch("audio/index.json").then((r) => r.json()).then((j) => (shipped = j)).catch(() => {})]); }
  fetch("data/plain.json").then((r) => r.json()).then((j) => (spoken = j)).catch(() => {}); mic.find().catch(() => {});
  shown = today(); applySize(); addEventListener("hashchange", route); route();
  navigator.storage?.persist?.();
  if (!HOSTED && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
} catch (e) { console.error(e); app.innerHTML = `<h1>تعذّر تحميل المصحف</h1><p>تحقّق من اتصالك بالإنترنت ثم أعد فتح التطبيق.</p><button class="btn main" onclick="location.reload()">أعد المحاولة</button>`; }
