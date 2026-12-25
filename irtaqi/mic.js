// Turns speech into text. Two ways: the claude.ai dictation service (hosted copy) or the browser's own recognition.
let dictation = null, cur = null;
const SR = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;

/** Resolves when the hosted service is known to be there or not; the browser's recognition needs no set-up. */
export async function find() {
  const d = await window.claude?.use("dictation"); if (!d) return;
  d.onFinal(({ text }) => { if (cur?.d) { cur.text += " " + text; cur.part = ""; cur.say(); } });
  d.onPartial(({ text }) => { if (cur?.d) { cur.part = text; cur.say(); } });
  d.onState(({ state, reason }) => { if (state === "idle" && cur?.d && cur.live) end(reason); });
  dictation = d;
}
export const available = () => !!(dictation || SR);

function end(reason) { const c = cur; if (!c) return; cur = null; c.done(reason); }
const CODES = { "not-allowed": "not_granted", "service-not-allowed": "not_granted", "audio-capture": "no_mic", "language-not-supported": "unavailable", network: "upstream_error" };

/** Call straight from a click. onText gets everything heard so far; onEnd gets a reason, once. */
export function start(onText, onEnd) {
  const c = cur = { text: "", part: "", say: () => onText(`${c.text} ${c.part}`), done: onEnd, live: false };
  if (dictation) {
    c.d = dictation;
    dictation.start({ language: "ar" }).then(() => { c.live = true; if (cur !== c && !cur) dictation.stop(); }, (e) => {
      if (e?.code === "unavailable" && SR) { dictation = null; if (cur === c) end("retry"); } // the next press uses the browser
      else if (cur === c) end(e?.code ?? "upstream_error");
    });
    return;
  }
  if (!SR) return end("unavailable");
  const r = c.r = new SR(); let quiet = 0, failed = null, got = false;
  r.lang = "ar-SA"; r.continuous = true; r.interimResults = true;
  r.onresult = (e) => {
    if (cur !== c) return; got = true;
    const all = [...e.results].map((x) => x[0].transcript.trim()).filter(Boolean);
    c.part = all.filter((t, i) => !all[i + 1]?.startsWith(t)).join(" "); c.say(); // Android repeats a growing phrase
  };
  r.onerror = (e) => { if (e.error !== "no-speech" && e.error !== "aborted") failed = CODES[e.error] ?? "upstream_error"; };
  r.onend = () => { // browsers stop after a pause: carry on until the reciter stops
    if (cur !== c) return; if (failed) return end(failed);
    c.text += " " + c.part; c.part = ""; quiet = got ? 0 : quiet + 1; got = false; if (quiet > 2) return end("silence");
    try { r.start(); } catch { end("upstream_error"); }
  };
  try { r.start(); } catch { end("upstream_error"); }
}
/** Stops listening. finish: wait for the last words and then report "stopped"; otherwise drop everything silently. */
export async function stop(finish = false) {
  const c = cur; if (!c) return;
  if (!finish) cur = null;
  if (c.d) { await c.d.stop().catch(() => {}); if (cur === c) end("stopped"); return; }
  if (!finish) return c.r?.abort();
  c.r.onend = () => { if (cur === c) end("stopped"); }; c.r.stop(); setTimeout(() => { if (cur === c) end("stopped"); }, 2500);
}
