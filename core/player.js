/* Плеер сценариев Аниматора: текст со сценарной разметкой в квадратных скобках превращается в шаги
 * (речь, пауза, отсчёт дыхания, музыка-таймер, звук ачивки, переход к точке) и проигрывается по шагам.
 * Голос берётся из озвучки Gemini (заранее записанной в кэше), паузы и отсчёт идут по таймеру.
 * Музыки и фоновых звуков пока нет: на месте музыки звучит тишина с таймером и мягкий сигнал в конце.
 * Работает в браузере (window.VP_PLAYER) и в Node для проверок (module.exports). */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.VP_PLAYER = api;
})(typeof self !== "undefined" ? self : this, function () {
  const NUM = { одн: 1, один: 1, одна: 1, две: 2, два: 2, три: 3, четыр: 4, пять: 5, шест: 6, сем: 7, восем: 8, девят: 9, десят: 10, тридцат: 30, сорок: 40, шестьдесят: 60 };
  const num = (s) => { const m = String(s).match(/\d+/); if (m) return +m[0]; for (const [k, v] of Object.entries(NUM)) if (String(s).toLowerCase().startsWith(k)) return v; return null; };

  // Фразы до ~260 знаков: так же режет приложение, поэтому заранее записанный голос совпадает с кэшем
  function split(t) {
    const p = String(t).match(/[^.!?…]+[.!?…]*\s*/g) || [String(t)];
    const o = []; let c = "";
    for (const s of p) { if (c && (c + s).length > 260) { o.push(c.trim()); c = s; } else c += s; }
    if (c.trim()) o.push(c.trim());
    return o;
  }
  const sentences = (t) => String(t).match(/[^.!?…]+[.!?…]*\s*/g) || [String(t)];

  // Разбор сценарного текста в шаги
  function parse(text) {
    const steps = [];
    for (const raw of String(text).split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      const m = line.match(/^\[(.*)\]$/);
      if (!m) {
        // пометки внутри строки («[Придумано для демо] …») голос не читает
        const said = line.replace(/\[[^\]]*\]\s*/g, "").trim();
        if (said) steps.push({ type: "speech", text: said });
        continue;
      }
      const note = m[1].toLowerCase();
      let g;
      if ((g = note.match(/дыхание\s+(\d+(?:-\d+)+)/))) {
        const cycles = num((note.match(/(\d+|\S+)\s+цикл/) || [])[1] || "") || 4;
        steps.push({ type: "breath", pattern: g[1].split("-").map(Number), cycles, note: m[1] });
      } else if ((g = note.match(/^паузы по (\d+) секунд/))) {
        // паузы между фразами предыдущей речи: «между частями тела» — после каждой фразы, «после каждого вопроса» — после вопросов
        const prev = steps.length && steps[steps.length - 1].type === "speech" ? steps.pop() : null;
        if (prev) {
          const onlyQ = /вопрос/.test(note);
          for (const s of sentences(prev.text)) {
            steps.push({ type: "speech", text: s.trim() });
            if (!onlyQ || /\?\s*$/.test(s)) steps.push({ type: "pause", seconds: +g[1], note: m[1] });
          }
        }
      } else if ((g = note.match(/пауза\s+(\d+)\s+секунд/))) {
        steps.push({ type: "pause", seconds: +g[1], note: m[1] });
      } else if (/^музыка/.test(note)) {
        const sec = /(\d+|\S+)\s+секунд/.test(note) ? num(note.match(/(\d+|\S+)\s+секунд/)[1]) : (num((note.match(/(\d+|\S+)\s+минут/) || [])[1] || "") || 1) * 60;
        steps.push({ type: "music", seconds: sec || 60, chime: /сигнал/.test(note), note: m[1] });
      } else if (/ачивк/.test(note)) {
        steps.push({ type: "chime", note: m[1] });
      } else if (/переход к/.test(note)) {
        steps.push({ type: "point", note: m[1] });
      } else {
        steps.push({ type: "cue", note: m[1] }); // диалог объектов, фон и прочие пометки режиссёру: не звучат
      }
    }
    return steps;
  }

  // Все фразы, которые надо записать голосом: речь по кускам и слова отсчёта
  const BREATH_WORDS = ["Вдох.", "Задержите дыхание.", "Выдох."]; // одно слово «Задержка» голос Gemini не озвучивает
  function phrases(text) {
    const out = [];
    for (const s of parse(text)) if (s.type === "speech") out.push(...split(s.text));
    if (parse(text).some((s) => s.type === "breath")) out.push(...BREATH_WORDS);
    return out;
  }
  // Длительность в секундах: речь примерно 13 знаков в секунду
  function duration(text) {
    let sec = 0;
    for (const s of parse(text)) {
      if (s.type === "speech") sec += s.text.length / 13;
      else if (s.type === "pause" || s.type === "music") sec += s.seconds;
      else if (s.type === "breath") sec += s.cycles * s.pattern.reduce((a, b) => a + b, 0);
      else if (s.type === "chime") sec += 1;
    }
    return Math.round(sec);
  }

  // ---------- голос заранее: статичные файлы на сайте ----------
  // voice/index.json: { "текст фразы": "имя файла без .mp3" }. Фраза из списка звучит из файла (работает без сети,
  // файл кеширует service worker), остальное идёт в fallback (голос Gemini через n8n).
  const srcOf = (j) => j.url || `data:${j.audioMime || "audio/wav"};base64,${j.audioBase64}`;
  function localVoice(base, fallback) {
    let idx = null;
    const load = () => idx || (idx = (typeof fetch === "function" ? fetch(base + "voice/index.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})) : Promise.resolve({})));
    let downUntil = 0; // голос Gemini не ответил: 10 минут не ждём его и сразу говорим голосом телефона
    const tts = async (text) => {
      const m = await load(); const h = m && m[text];
      if (h) return { url: base + "voice/" + h + ".mp3", audioMime: "audio/mpeg" };
      if (!fallback || Date.now() < downUntil) return null;
      const j = await fallback(text);
      if (!j) downUntil = Date.now() + 10 * 60 * 1000;
      return j;
    };
    tts.index = load;
    // скачать весь голос заранее (кнопка в тестовом режиме): service worker кладёт файлы в кеш
    tts.prefetch = async (onProgress) => { const m = await load(); const files = [...new Set(Object.values(m || {}))]; let n = 0;
      for (const m of ["calm", "lively"]) { try { await fetch(base + "music/" + m + ".mp3"); } catch (e) {} }
      for (const h of files) { try { await fetch(base + "voice/" + h + ".mp3"); } catch (e) {} n++; if (onProgress) onProgress(n, files.length); }
      return files.length; };
    return tts;
  }

  // Анонимная оценка сценария (решение 31.12): только сценарий, вариант, балл и курорт, без имени, почты и входа.
  // Основной путь: n8n «04 Компаньон · Оценки сценариев» (cfg.ratingUrl) пишет строку в лист «Оценки».
  // Запасной: Apps Script (cfg.gasUrl), действие rating, а без него строка в «Пробелы».
  async function rate(cfg, d) {
    cfg = typeof cfg === "string" ? { gasUrl: cfg } : cfg || {};
    const gasUrl = cfg.gasUrl;
    if ((!gasUrl && !cfg.ratingUrl) || typeof fetch !== "function") return false;
    const score = Math.max(1, Math.min(5, Math.round(+d.score || 0)));
    const base = { resortId: String(d.resortId || "").slice(0, 40), scenarioId: String(d.scenarioId || "").slice(0, 40), variant: String(d.variant || "").slice(0, 40), score, where: String(d.where || "").slice(0, 20) };
    const post = (b) => fetch(gasUrl, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify(b) }).then((r) => r.json()).catch(() => null);
    if (cfg.ratingUrl) {
      const r = await fetch(cfg.ratingUrl, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify(base) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (r && r.updates && r.updates.updatedRows) return true;
    }
    if (!gasUrl) return false;
    const j = await post({ action: "rating", ...base });
    if (j && j.ok) return true;
    const g = await post({ action: "gap", resortId: base.resortId, question: `${base.scenarioId}${base.variant ? " · " + base.variant : ""}: ${score} из 5 (${base.where})`, reason: "Оценка сценария, анонимно" });
    return !!(g && g.ok);
  }

  // музыка по пометке сценария: «бодрая» — живая петля, остальное — спокойная
  const musicFor = (base) => (note) => base + "music/" + (/бодр|энерг|весел/i.test(note || "") ? "lively" : "calm") + ".mp3";

  // ---------- проигрывание в браузере ----------
  // deps: { tts(text) → Promise<{audioBase64, audioMime}|null>, onState(state, info) }
  function create(deps) {
    const audio = deps.audio || (typeof Audio !== "undefined" ? new Audio() : null);
    const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
    // iPhone пускает звук только в элемент, который уже играл по нажатию: вызывать прямо в обработчике нажатия
    // голос телефона: запасной голос для фраз, которых нет в записи и которые не озвучил Gemini
    const synth = deps.speech !== undefined ? deps.speech : (typeof window !== "undefined" && window.speechSynthesis) || null;
    const Utter = deps.Utterance || (typeof window !== "undefined" && window.SpeechSynthesisUtterance) || null;
    let ruVoice = null;
    const pickVoice = () => { try { if (!ruVoice && synth && synth.getVoices) ruVoice = synth.getVoices().find((v) => /^ru/i.test(v.lang)) || null; } catch (e) {} return ruVoice; };
    function unlock() {
      try { if (audio && !audio.src) { audio.src = SILENT; audio.play().catch(() => {}); } } catch (e) {}
      // iPhone разрешает голос телефона только после первой фразы, сказанной прямо по нажатию
      try { if (synth && Utter && !run.synthUnlocked) { run.synthUnlocked = true; const u = new Utter(" "); u.volume = 0; synth.speak(u); } } catch (e) {}
    }
    let ctx = null;
    const run = { id: 0, paused: false, steps: [], i: 0, resume: null, cache: new Map(), state: "idle", skip: 0 };
    const state = (s, info) => { run.state = s; deps.onState && deps.onState(s, info || {}); };
    const clip = (t) => { if (!run.cache.has(t)) run.cache.set(t, deps.tts(t)); return run.cache.get(t); };
    const tone = (freq, ms, vol = 0.08) => new Promise((res) => {
      try {
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = freq; g.gain.setValueAtTime(0, ctx.currentTime);
        g.gain.linearRampToValueAtTime(vol, ctx.currentTime + 0.05); g.gain.linearRampToValueAtTime(0, ctx.currentTime + ms / 1000);
        o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + ms / 1000 + 0.05);
        setTimeout(res, ms + 60);
      } catch (e) { setTimeout(res, ms); }
    });
    const waitWhilePaused = (my) => new Promise((res) => { if (!run.paused) return res(); run.resume = () => { run.resume = null; res(); }; });
    // ожидание с таймером, которое понимает паузу и остановку
    const sleep = async (my, sec, onTick) => {
      let left = sec * 1000;
      const sk = run.skip;
      while (left > 0) {
        if (my !== run.id) return false;
        if (run.skip !== sk) return true;
        await waitWhilePaused(my);
        const step = Math.min(250, left);
        await new Promise((r) => setTimeout(r, step));
        if (my !== run.id) return false;
        if (run.skip !== sk) return true;
        left -= step; if (!run.paused) onTick && onTick(Math.ceil(left / 1000));
      }
      return my === run.id;
    };
    const say = (my, text) => new Promise(async (res) => {
      const sk = run.skip;
      const j = await clip(text);
      if (my !== run.id) return res(false);
      await waitWhilePaused(my);
      if (run.skip !== sk) return res(true); // шаг пропущен
      if (!j || !audio) {
        // нет записи и нет голоса Gemini: говорим голосом телефона, а без него показываем фразу и выдерживаем её время
        const ms = Math.min(30000, 1500 + String(text).length * 70);
        let done = false; const fin = () => { if (done) return; done = true; clearTimeout(t); run.endSay = null; res(true); };
        const t = setTimeout(fin, synth && Utter ? ms + 6000 : ms);
        run.endSay = () => { try { synth && synth.cancel(); } catch (e) {} fin(); };
        state("speaking", { text, phone: !!(synth && Utter) });
        if (synth && Utter) {
          try { const u = new Utter(text); u.lang = "ru-RU"; const v = pickVoice(); if (v) u.voice = v; u.rate = 1; u.onend = fin; u.onerror = fin; synth.cancel(); synth.speak(u); } catch (e) { fin(); }
        }
        return;
      }
      state("speaking", { text, phone: false });
      run.endSay = () => res(true);
      audio.onended = () => res(true); audio.onerror = () => res(true);
      audio.src = srcOf(j);
      audio.play().catch(() => res(true));
    });

    async function play(text, opts = {}) {
      halt();
      const my = ++run.id;
      run.steps = parse(text); run.i = opts.from || 0; run.paused = false;
      // заранее просим голос для первых фраз, остальные по ходу
      phrases(text).slice(0, 6).forEach(clip);
      state("playing", { total: run.steps.length });
      for (; run.i < run.steps.length; run.i++) {
        if (my !== run.id) return;
        const s = run.steps[run.i];
        const sk = run.skip;
        const skipped = () => run.skip !== sk;
        state("playing", { step: run.i, total: run.steps.length, type: s.type, note: s.note });
        if (s.type === "speech") {
          const parts = split(s.text);
          parts.slice(1).forEach(clip);
          for (const p of parts) { if (!(await say(my, p))) return; if (skipped()) break; }
        } else if (s.type === "pause") {
          if (!(await sleep(my, s.seconds, (left) => state("waiting", { left, note: s.note })))) return;
        } else if (s.type === "music") {
          // фоновая музыка CC0 (решение 31.12) на время упражнения: петля в том же звуковом элементе, в конце затухание
          const url = deps.music ? deps.music(s.note) : null;
          if (url && audio) { try { audio.onended = null; audio.loop = true; audio.volume = 0.6; audio.src = url; audio.play().catch(() => {}); } catch (e) {} }
          const ok = await sleep(my, s.seconds, (left) => state("waiting", { left, note: s.note, music: true, playing: !!url }));
          if (url && audio && my === run.id) {
            for (let v = 0.6; v > 0.05 && my === run.id; v -= 0.1) { try { audio.volume = v; } catch (e) {} await new Promise((r) => setTimeout(r, 200)); }
            try { audio.pause(); } catch (e) {}
          }
          if (audio) { audio.loop = false; try { audio.volume = 1; } catch (e) {} }
          if (!ok) return;
          if (s.chime && !skipped()) await tone(660, 600);
        } else if (s.type === "breath") {
          const [inh, hold, exh] = s.pattern.length === 3 ? s.pattern : [s.pattern[0], 0, s.pattern[1]];
          for (let c = 0; c < s.cycles && !skipped(); c++) {
            if (!(await say(my, "Вдох."))) return;
            if (!(await sleep(my, Math.max(0.5, inh - 0.8), (left) => state("breath", { phase: "вдох", cycle: c + 1, cycles: s.cycles, left })))) return;
            if (hold) { if (!(await say(my, "Задержите дыхание."))) return; if (!(await sleep(my, Math.max(0.5, hold - 0.8), (left) => state("breath", { phase: "задержка", cycle: c + 1, cycles: s.cycles, left })))) return; }
            if (!(await say(my, "Выдох."))) return;
            if (!(await sleep(my, Math.max(0.5, exh - 0.8), (left) => state("breath", { phase: "выдох", cycle: c + 1, cycles: s.cycles, left })))) return;
          }
        } else if (s.type === "chime") {
          await tone(880, 180); await tone(1320, 320);
        } else if (s.type === "point" && opts.stopAtPoint) {
          run.i++; state("point", { next: run.i, note: s.note }); return;
        }
      }
      if (my === run.id) state("done");
    }
    function halt() { run.id++; run.paused = false; try { synth && synth.cancel(); } catch (e) {} if (audio) { audio.onended = null; audio.loop = false; audio.pause(); } if (run.endSay) { const f = run.endSay; run.endSay = null; f(); } if (run.resume) run.resume(); }
    function stop() { halt(); state("idle"); }
    function pause() { if (run.state === "idle" || run.state === "done") return; run.paused = true; if (audio) audio.pause(); try { synth && synth.speaking && synth.pause(); } catch (e) {} state("paused"); }
    function resume() { if (!run.paused) return; run.paused = false; if (audio && audio.src && !audio.ended && audio.currentTime > 0) audio.play().catch(() => {}); try { synth && synth.paused && synth.resume(); } catch (e) {} if (run.resume) run.resume(); state("playing"); }
    // «дальше»: прервать текущий шаг (фразу, паузу, музыку, отсчёт) и перейти к следующему
    function next() {
      if (run.state === "idle" || run.state === "done") return;
      run.skip++;
      if (audio) { audio.pause(); }
      if (run.endSay) { const f = run.endSay; run.endSay = null; f(); }
      if (run.paused) resume();
    }
    return { play, stop, pause, resume, next, unlock, get state() { return run.state; } };
  }

  return { parse, split, phrases, duration, create, localVoice, srcOf, musicFor, rate, BREATH_WORDS };
});
