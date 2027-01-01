/* Оболочка PWA: чат, голос, карточка плана. Вся логика ответа — в core/engine.js и работает без сети.
 * Если рядом есть наш сервер (server/server.mjs) с ключом Gemini, ответ перефразируется моделью
 * и озвучивается голосом Gemini; иначе — голос браузера. */
const CFG = window.VP_CONFIG || {};
(() => {
  "use strict";
  const E = window.VPEngine;
  const $ = (s) => document.querySelector(s);
  const chat = $("#chat"), input = $("#input"), micBtn = $("#micBtn"), ttsBtn = $("#ttsBtn");
  const params = new URLSearchParams(location.search);
  // ---------- встраивание (iframe на сайте партнёра: Wowphygital, Героигор, сайт курорта) ----------
  const EMBED = params.get("embed") === "1" || window.parent !== window;
  const LOCK_RESORT = params.get("lock") === "1";
  if (EMBED) document.documentElement.classList.add("embed");
  function emit(type, data) {
    if (window.parent === window) return;
    // Хосту уходят только ответы и план гостя; почта, имя и токен входа не передаются.
    try { window.parent.postMessage(Object.assign({ source: "mixarpark-companion", version: 1, type }, data || {}), "*"); } catch (e) {}
  }
  const S = { resortId: params.get("resort") || "ergaki", state: null, server: null, tts: localStorage.getItem("vp.tts") !== "off", today: params.get("today") || null, history: [] };

  const CHIPS = [
    "Хочу на выходные с дочкой 12 лет покататься",
    "Сколько стоит подъёмник в выходные?",
    "Где поесть?",
    "А если мороз?",
    "Мы вдвоём на один день: баня и спа",
    "Дешевле",
  ];

  function snap() { return window.SNAPSHOTS[S.resortId]; }

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function scroll() { chat.scrollTop = chat.scrollHeight; }

  function say(text, who, meta, restoring) {
    const m = el("div", "msg " + who, text);
    if (meta) m.appendChild(el("div", "meta", meta));
    chat.appendChild(m); scroll();
    if (!restoring) logPush({ who, text, meta: meta || null });
    return m;
  }

  // ---------- память разговора ----------
  // Разговор хранится только на этом устройстве (localStorage), отдельно для каждого гостя и курорта.
  // На сервер он не уходит. Стирается по кнопке «Очистить» или по словам «очисти разговор».
  const LOG_MAX = 80, LOG_PLANS = 3;
  let LOG = [];
  const chatKey = () => "vp.chat." + ((S.guest && (S.guest.id || S.guest.email)) || "anon") + "." + S.resortId;
  function logSave() {
    let plans = 0;
    for (let i = LOG.length - 1; i >= 0; i--) if (LOG[i].plan && ++plans > LOG_PLANS) LOG.splice(i, 1);
    if (LOG.length > LOG_MAX) LOG = LOG.slice(-LOG_MAX);
    const rec = { v: 1, savedAt: new Date().toISOString(), log: LOG, state: S.state, history: S.history.slice(-16) };
    try { localStorage.setItem(chatKey(), JSON.stringify(rec)); }
    catch (e) { LOG = LOG.filter((x) => !x.plan).slice(-40); try { localStorage.setItem(chatKey(), JSON.stringify({ ...rec, log: LOG })); } catch (e2) {} }
  }
  function logPush(entry) { LOG.push(entry); logSave(); }
  function restoreChat() {
    let rec = null;
    try { rec = JSON.parse(localStorage.getItem(chatKey()) || "null"); } catch (e) {}
    LOG = [];
    if (!rec || !Array.isArray(rec.log) || !rec.log.length) return false;
    LOG = rec.log;
    for (const x of LOG) { if (x.plan) planCard(x.plan, true); else say(x.text, x.who, x.meta, true); }
    if (rec.state) S.state = rec.state;
    S.history = Array.isArray(rec.history) ? rec.history : [];
    const when = rec.savedAt ? new Date(rec.savedAt).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "";
    chat.appendChild(el("div", "divider", "Продолжаем разговор" + (when ? " от " + when : ""))); scroll();
    return true;
  }
  function clearChat(silent) {
    try { localStorage.removeItem(chatKey()); } catch (e) {}
    LOG = []; S.state = null; S.history = []; stopSpeaking();
    chat.innerHTML = "";
    if (S.token && CFG.gasUrl) gas({ action: "planSave", token: S.token, resortId: S.resortId, state: null }).catch(() => {});
    greet();
    if (!silent) say("Разговор очищен. На этом устройстве он больше не хранится.", "bot");
    LOG = [];
    try { localStorage.removeItem(chatKey()); } catch (e) {}
  }

  function planCard(plan, restoring) {
    const card = el("div", "plan");
    card.appendChild(el("h3", null, `План: ${plan.days.length === 1 ? "1 день" : plan.days.length + " дня"}, ${plan.totals.people} чел.`));
    for (const d of plan.days) {
      const day = el("div", "day");
      day.appendChild(el("h4", null, d.label + (d.holiday ? " · праздник" : "")));
      for (const it of d.items) {
        const r = el("div", "row" + (it.attached ? " attached" : "") + (it.kind === "animator" || it.animatorId ? " animator" : ""));
        r.appendChild(el("span", "t", it.end ? `${it.time}–${it.end}` : it.time));
        const name = el("span", null, it.name);
        if (it.note && (it.confidence !== "site" || it.kind === "animator")) name.title = it.note;
        r.appendChild(name);
        r.appendChild(el("span", "c " + (it.confidence || ""), it.cost == null ? (it.confidence === "unknown" ? "уточнить" : "") : E.rub(it.cost)));
        const sc = scenarioFor(it);
        if (sc) { const b = el("button", "listen", "▶"); b.type = "button"; b.title = "Слушать: " + sc.title; b.onclick = () => startScenario(sc); r.appendChild(b); }
        day.appendChild(r);
      }
      card.appendChild(day);
    }
    if (plan.lodging) {
      const day = el("div", "day");
      const r = el("div", "row");
      r.appendChild(el("span", "t", `${plan.lodging.nights} ноч.`));
      r.appendChild(el("span", null, plan.lodging.name));
      r.appendChild(el("span", "c " + plan.lodging.confidence, plan.lodging.cost == null ? "уточнить" : E.rub(plan.lodging.cost)));
      day.appendChild(r); card.appendChild(day);
    }
    const t = plan.totals;
    const tot = el("div", "totals");
    tot.innerHTML = `<span>Всего <b>${E.rub(t.total)}</b></span><span>по тарифам курорта ${E.rub(t.confirmed)}</span>${t.estimated ? `<span>оценка ${E.rub(t.estimated)} ≈</span>` : ""}`;
    card.appendChild(tot);
    if ((plan.discoveries || []).length) {
      const disc = el("div", "disc");
      for (const d of plan.discoveries.slice(0, 4)) {
        const x = el("div", null, d.text);
        x.appendChild(el("small", null, d.title + " · " + d.reason));
        disc.appendChild(x);
      }
      card.appendChild(disc);
    }
    chat.appendChild(card); scroll();
    if (!restoring) logPush({ plan });
  }

  // ---------- сценарии Аниматора: плеер с паузами, отсчётом дыхания и точками курса ----------
  const SC = window.VP_SCENARIOS || null;
  function scenarioFor(it) {
    if (!SC || !window.VP_PLAYER) return null;
    if (it.roomProgram) {
      const p = SC.room.find((x) => x.id === it.roomProgram);
      const v = p && (p.variants.find((x) => x.minutes === it.roomLength) || p.variants[0]);
      return v ? { kind: "room", id: "ANI-ROOM-01", program: p.id, title: `${p.title}, ≈${v.minutes} мин`, minutes: v.minutes, text: v.text } : null;
    }
    if (it.animatorId === "ANI-COURSE-01") return { kind: "course", id: it.animatorId, title: SC.course.title, points: SC.course.points, at: 0 };
    if (it.animatorId === "ANI-GASTRO-01") return SC.gastro.points ? { kind: "gastro", id: it.animatorId, title: SC.gastro.title, points: SC.gastro.points, at: 0 } : { kind: "gastro", id: it.animatorId, title: SC.gastro.title, text: SC.gastro.text };
    return null;
  }
  let scBar = null, scCur = null;
  let scPlayer = null; // создаётся при первом сценарии: ему нужен общий с голосом элемент звука (iPhone)
  const SC_OPTS = {
    get audio() { return player; },
    tts: window.VP_PLAYER ? VP_PLAYER.localVoice("./", (t) => geminiVoice(t)) : (t) => geminiVoice(t),
    music: window.VP_PLAYER ? VP_PLAYER.musicFor("./") : null,
    onState(st, info) {
      if (!scBar) return;
      const line = scBar.querySelector(".scl"), pz = scBar.querySelector(".scpz"), go = scBar.querySelector(".scgo");
      const mm = (x) => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, "0")}`;
      if (scCur && scCur.points && scCur.cur && !scCur.cur.told && (st === "point" || st === "done")) earnBadge(scCur, scCur.cur);
      if (st === "done" && scCur && !scCur.told && !(scCur.points && scCur.at < scCur.points.length)) { scCur.told = true; emit("scenario", { resortId: S.resortId, state: "done", id: scCur.id || null, kind: scCur.kind, title: scCur.title }); }
      if (st === "idle" && scCur && !scCur.told) emit("scenario", { resortId: S.resortId, state: "stopped", id: scCur.id || null, kind: scCur.kind, title: scCur.title });
      if (st === "idle") { scBar.hidden = true; scCur = null; if (V.on) resumeAfterScenario(); return; }
      scBar.hidden = false;
      pz.textContent = st === "paused" ? "Продолжить" : "Пауза";
      go.hidden = !(scCur && scCur.points && scCur.at < scCur.points.length && (st === "point" || st === "done"));
      go.textContent = scCur && scCur.kind === "gastro" ? "Подали блюдо" : "Я на точке";
      if (st === "done") {
        const mid = scCur && scCur.points && scCur.at < scCur.points.length;
        line.textContent = mid ? (scCur.kind === "gastro" ? "Когда принесут следующее блюдо, нажмите «Подали блюдо»" : "Точка пройдена") : "Сценарий закончен. Как вам? Оценка анонимная:";
        if (!mid && scCur) askScenarioRating(scCur);
        return;
      }
      if (st === "point") { line.textContent = scCur && scCur.kind === "gastro" ? "Когда принесут следующее блюдо, нажмите «Подали блюдо»" : "Дойдите до следующей точки и нажмите «Я на точке»"; return; }
      line.textContent = st === "paused" ? "Пауза. Скажите «продолжить» или нажмите" : st === "waiting" ? (info.music ? "Музыка: " : "Пауза: ") + mm(info.left) : st === "breath" ? `Дыхание: ${info.phase}, ${info.cycle} из ${info.cycles}` : "Звучит";
    },
  };
  // Знак за точку курса: хранится только на устройстве, хозяин встраивания получает событие companion:achievement
  function earnBadge(sc, pt) {
    pt.told = true;
    const badge = ((pt.text || "").match(/Знак\s+«([^»]+)»/) || [])[1] || null;
    const k = "vp.badges." + S.resortId;
    let list = []; try { list = JSON.parse(localStorage.getItem(k) || "[]"); } catch (e) {}
    if (badge && !list.some((b) => b.badge === badge)) { list.push({ scenarioId: sc.id || null, point: pt.n, badge, at: new Date().toISOString() }); try { localStorage.setItem(k, JSON.stringify(list)); } catch (e) {} }
    emit("achievement", { resortId: S.resortId, scenarioId: sc.id || null, point: pt.n, pointTitle: pt.title, badge, total: sc.points.length, earned: list.length });
  }
  // анонимная оценка в конце сценария: пять кнопок в полосе плеера, без имени, почты и входа
  function askScenarioRating(sc) {
    const row = scBar.querySelector(".scb");
    const keep = [...row.children];
    keep.forEach((b) => (b.hidden = true));
    const box = el("span", "scrate");
    box.innerHTML = [1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}">${n}</button>`).join("");
    row.appendChild(box);
    const close = () => { box.remove(); keep.forEach((b) => (b.hidden = false)); if (scPlayer.state === "done") scPlayer.stop(); };
    const t = setTimeout(close, 20000);
    box.querySelectorAll("button").forEach((b) => (b.onclick = async () => {
      clearTimeout(t); box.textContent = "Отправляю…";
      const ok = await VP_PLAYER.rate(CFG.gasUrl, { resortId: S.resortId, scenarioId: (sc.id || sc.kind) + (sc.kind === "room" && sc.program ? " " + sc.program : ""), variant: sc.minutes ? sc.minutes + " мин" : sc.points ? "все " + sc.points.length + " точек" : "", score: +b.dataset.n, where: "plan" });
      scBar.querySelector(".scl").textContent = ok ? `Спасибо, оценка ${b.dataset.n} из 5 записана без имени и почты` : "Не получилось отправить оценку";
      setTimeout(close, 1800);
    }));
  }
  function resumeAfterScenario() { if (V.on && V.state === "speaking" && !V.busy) startListening(); }
  function startScenario(sc) {
    if (!scPlayer && window.VP_PLAYER) scPlayer = VP_PLAYER.create(SC_OPTS);
    if (!scPlayer) return;
    scPlayer.unlock(); unlockAudio();
    S.turn = (S.turn || 0) + 1; stopSpeaking();
    if (!scBar) {
      scBar = el("div", "scbar"); scBar.hidden = true;
      scBar.innerHTML = '<div class="sct"></div><div class="scl"></div><div class="scb"><button type="button" class="scgo">Я на точке</button><button type="button" class="scpz">Пауза</button><button type="button" class="scnx">Дальше</button><button type="button" class="scsp">Стоп</button></div>';
      document.querySelector("footer").before(scBar);
      scBar.querySelector(".scpz").onclick = () => (scPlayer.state === "paused" ? scPlayer.resume() : scPlayer.pause());
      scBar.querySelector(".scnx").onclick = () => scPlayer.next();
      scBar.querySelector(".scsp").onclick = () => scPlayer.stop();
      scBar.querySelector(".scgo").onclick = () => playCoursePoint();
    }
    if (scCur && scCur !== sc && !scCur.told) emit("scenario", { resortId: S.resortId, state: "stopped", id: scCur.id || null, kind: scCur.kind, title: scCur.title });
    scCur = sc; sc.told = false;
    emit("scenario", { resortId: S.resortId, state: "start", id: sc.id || null, program: sc.program || null, kind: sc.kind, title: sc.title, minutes: sc.minutes || null, points: sc.points ? sc.points.length : null });
    scBar.querySelector(".sct").textContent = sc.title;
    if (V.on) setVoice("speaking"); // в беседе на время сценария микрофон слушает только команды
    if (sc.points) sc.at = sc.at >= sc.points.length ? 0 : sc.at;
    if (sc.kind === "gastro" && sc.points) { playCoursePoint(); return; }
    if (sc.kind === "course") { scBar.hidden = false; scBar.querySelector(".scl").textContent = "Подойдите к первой точке и нажмите «Я на точке»"; scBar.querySelector(".scgo").hidden = false; return; }
    scPlayer.play(sc.text);
  }
  function playCoursePoint() {
    if (!scCur || !scCur.points) return;
    scPlayer.unlock();
    const pt = scCur.points[scCur.at];
    if (!pt) return scPlayer.stop();
    scCur.at++; scCur.cur = pt;
    scBar.querySelector(".sct").textContent = scCur.kind === "gastro" ? `${scCur.title}: ${pt.title}, ${pt.n} из ${scCur.points.length}` : `${scCur.title}: точка ${pt.n} из ${scCur.points.length}, ${pt.title}`;
    scBar.querySelector(".scgo").hidden = true;
    scPlayer.play(pt.text);
  }
  // голосовые команды, пока идёт сценарий: «пауза», «продолжить» или «дальше», «стоп»
  function scenarioCommand(cmd) {
    if (!scPlayer || !scCur) return false;
    if (cmd === "pause") { scPlayer.pause(); return true; }
    if (cmd === "start") { if (scPlayer.state === "paused") scPlayer.resume(); else if (scCur.points && (scPlayer.state === "point" || scPlayer.state === "done")) playCoursePoint(); else scPlayer.next(); return true; }
    if (cmd === "stop") { scPlayer.stop(); return true; }
    return false;
  }

  // ---------- сервер (необязателен) ----------
  async function probeServer() {
    if (CFG.wikiUrl) { S.server = { gemini: true, tts: true, wiki: true }; $("#modeLine").textContent = "голос Gemini · данные курорта"; return; }
    try {
      const r = await fetch("api/health", { cache: "no-store" });
      if (r.ok) S.server = await r.json();
    } catch (e) { S.server = null; }
    $("#modeLine").textContent = S.server && S.server.gemini ? "голос Gemini · данные курорта" : "офлайн-режим · данные на устройстве";
  }

  async function withTimeout(promise, ms) {
    let t; const timer = new Promise((_, rej) => (t = setTimeout(() => rej(new Error("timeout")), ms)));
    try { return await Promise.race([promise, timer]); } finally { clearTimeout(t); }
  }

  async function rephrase(question, result) {
    if (!(S.server && S.server.gemini) || result.intent === "injection" || result.clarify) return null;
    const body = { resortId: S.resortId, question, intent: result.intent, draft: result.answer, context: result.context || [], history: S.history.slice(-8), plan: result.plan ? { totals: result.plan.totals, days: result.plan.days.map((d) => ({ label: d.label, items: d.items.map((i) => [i.time, i.name, i.cost]) })), discoveries: (result.plan.discoveries || []).slice(0, 3).map((x) => x.text) } : null };
    if (S.server.wiki) {
      // n8n «Wiki · Компаньон»: text для экрана и speech для голоса (рассказ с объяснением, а не чтение экрана).
      // Тело text/plain, чтобы браузер не делал предварительный запрос.
      const r = await withTimeout(fetch(CFG.wikiUrl, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ ...body, mode: "answer", textQuery: question, engineDraft: result.answer }) }), 22000);
      if (!r.ok) return null;
      const j = await r.json();
      if (!j.answerText || j.status === "DRAFT") return null;
      return { text: j.answerText, speech: j.speechText || j.answerText };
    }
    const r = await withTimeout(fetch("api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), 6000);
    if (!r.ok) return null;
    const j = await r.json();
    return j.answer ? { text: j.answer, speech: j.answer } : null;
  }

  // ---------- голос ----------
  // Озвучка: устный рассказ (speechText) режем на фразы до ~260 знаков, просим голос Gemini
  // для всех сразу и играем по порядку, поэтому первая фраза звучит через 2–4 с, а не после
  // синтеза всего рассказа. Нет ответа за 25 с — эту фразу говорит голос телефона.
  const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
  const player = new Audio();
  let unlocked = false;
  function unlockAudio() {
    // iPhone пускает звук без нажатия только в элемент, который уже играл после нажатия гостя.
    if (unlocked) return;
    unlocked = true;
    try { player.src = SILENT_WAV; player.play().catch(() => {}); } catch (e) {}
    try { if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch (e) {}
  }
  let playDone = null;
  function stopSpeaking() {
    S.speakSeq = (S.speakSeq || 0) + 1;
    try { player.pause(); } catch (e) {}
    if (playDone) { const d = playDone; playDone = null; d(); }
    if (window.speechSynthesis) speechSynthesis.cancel();
  }
  function splitSpeech(text) {
    const parts = String(text).match(/[^.!?…]+[.!?…]*\s*/g) || [String(text)];
    const out = []; let cur = "";
    for (const p of parts) { if (cur && (cur + p).length > 260) { out.push(cur.trim()); cur = p; } else cur += p; }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function geminiVoice(text) {
    return withTimeout(fetch(CFG.wikiUrl, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ mode: "speak", resortId: S.resortId, text: text.slice(0, 900) }) }), 25000)
      .then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.audioBase64 ? j : null)).catch(() => null);
  }
  function playClip(j) {
    return new Promise((res) => {
      playDone = res;
      const end = () => { if (playDone === res) playDone = null; res(); };
      player.onended = end; player.onerror = end;
      player.src = j.url || `data:${j.audioMime || "audio/wav"};base64,${j.audioBase64}`;
      player.play().catch(end);
    });
  }
  function phoneVoice(text) {
    return new Promise((res) => {
      if (!window.speechSynthesis) return res();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "ru-RU"; u.rate = 1.05;
      const ru = speechSynthesis.getVoices().find((v) => v.lang && v.lang.startsWith("ru"));
      if (ru) u.voice = ru;
      u.onend = res; u.onerror = res;
      speechSynthesis.speak(u);
    });
  }
  async function speak(text) {
    if (!S.tts || !text) return;
    stopSpeaking();
    const seq = S.speakSeq;
    const chunks = splitSpeech(E.toSpeech(text));
    const useGemini = S.server && S.server.wiki && CFG.serverVoice;
    const clips = useGemini ? chunks.map(geminiVoice) : [];
    for (let i = 0; i < chunks.length; i++) {
      const j = useGemini ? await clips[i] : null;
      if (seq !== S.speakSeq) return; // гость перебил или спросил другое
      if (j) await playClip(j); else await phoneVoice(chunks[i]);
      if (seq !== S.speakSeq) return;
    }
  }

  // ---------- беседа голосом ----------
  // Нажатие на микрофон открывает беседу: приложение слушает, ждёт паузу 2,2 с после речи,
  // отправляет запись в n8n (режим listen, распознаёт Gemini), отвечает, рассказывает и снова слушает.
  // Пока гость молчит, беседа не закрывается: она ждёт до 2 минут тишины.
  // Нажатие во время рассказа перебивает и даёт слово гостю; нажатие во время слушания закрывает беседу.
  // Запись — WAV 16 кГц моно, кодируется в браузере, поэтому одинаково работает в Chrome, Safari и на iPhone.
  const PAUSE_MS = 2200, MIN_VOICE_MS = 350, MAX_UTTER_MS = 30000, IDLE_MS = 120000;
  const STOP_RE = /^(стоп|хватит|всё|все|пока|закончим|заканчиваем|выключись|спасибо,? (всё|все|хватит|пока))[.!]?$/i;
  // Голосовые команды: «пауза», «стоп», «очистить», «начать». Пока Компаньон рассказывает, микрофон
  // слушает только команды (короткие фразы), остальное считается эхом динамика и не обрабатывается.
  // Команды узнаём по корням слов, а не по точной фразе: «почисти беседу», «удали переписку», «замолчи».
  // Только короткие фразы (до 5 слов), чтобы вопрос вроде «стоп, а где поесть?» не стал командой.
  function commandOf(t) {
    const x = String(t).toLowerCase().replace(/ё/g, "е").replace(/[«»"!?.,…]/g, " ").replace(/\s+/g, " ").trim();
    if (!x || x.split(" ").length > 5) return null;
    const has = (re) => re.test(x);
    const OBJ = /(разговор|бесед|диалог|истори|переписк|чат|сообщени)/;
    if (has(/(^| )(о|по|при)?чист|(^| )(сотр|стер|удал|сброс|обнул|забуд)/) && (has(OBJ) || x.split(" ").length <= 2)) return "clear";
    if (has(/(начн[е]?м|начать|начни|давай|начинаем) (сначала|заново|с чистого)/) || has(/^нов(ый|ая) (разговор|беседа|диалог|чат)/)) return "clear";
    if (has(/^(стоп|хватит|все|пока|до свидания|отбой)( |$)|(законч|заканч|заверш|выключ|отключ)/) && !has(OBJ)) return "stop";
    if (has(/(пауз|подожд|погод|постой|останов|замолч|помолч|тише|секунд|минут|стой)/)) return "pause";
    if (has(/(^| )(начать|начни|начинай|начинаем|поехали|дальше|слушай|я тут|я здесь|вернись|снова)( |$)|продолж/)) return "start";
    return null;
  }
  const V = { on: false, state: "off", paused: false, busy: false, stream: null, ctx: null, src: null, proc: null, buf: [], heard: false, voicedMs: 0, lastVoice: 0, idleSince: 0, noise: 0.004, errors: 0 };
  const voiceLine = $("#voiceLine");
  const PLACEHOLDER = input.placeholder;
  const VOICE_TEXT = { listening: "Слушаю. Говорите, я дождусь паузы", recognizing: "Распознаю…", thinking: "Думаю над ответом…", speaking: "Рассказываю. Скажите «пауза» или «стоп», или нажмите на микрофон", paused: "Пауза. Скажите «начать», чтобы продолжить, или «стоп»" };
  function setVoice(state) {
    V.state = state;
    micBtn.classList.toggle("rec", V.on);
    micBtn.classList.toggle("listening", V.on && state === "listening");
    const t = V.on ? VOICE_TEXT[state] || "" : "";
    if (voiceLine) { voiceLine.textContent = t; voiceLine.hidden = !t; }
    input.placeholder = t || PLACEHOLDER;
    micBtn.title = V.on ? "Закончить беседу" : "Начать беседу голосом";
  }

  function onMic() {
    unlockAudio();
    if (!V.on) return convStart();
    if (V.paused) { V.paused = false; return startListening(); }
    if (V.state === "speaking" || V.state === "thinking") { S.turn = (S.turn || 0) + 1; stopSpeaking(); return startListening(); }
    // Нажатие во время речи гостя: микрофон выключаем, но сказанное до нажатия распознаём и отвечаем.
    if (V.state === "listening" && V.heard && V.voicedMs >= MIN_VOICE_MS && V.ctx) {
      const frames = V.buf, rate = V.ctx.sampleRate;
      convStop();
      return finishSpoken(frames, rate);
    }
    convStop(); // если идёт распознавание, endUtterance сам доведёт ответ до конца
  }

  async function finishSpoken(frames, rate) {
    input.placeholder = "Распознаю сказанное…";
    const { status, text } = await recognize(frames, rate);
    input.placeholder = PLACEHOLDER;
    if (status === "HEARD" && text) {
      const cmd = commandOf(text);
      if (cmd === "stop" || cmd === "pause" || cmd === "start") return;
      if (cmd === "clear") return clearChat();
      return ask(text);
    }
    say("Не расслышал, что вы сказали до нажатия. Повторите, пожалуйста, или напишите текстом.", "bot");
  }

  async function recognize(frames, rate) {
    try {
      const b64 = toWavBase64(frames, rate, 16000);
      const r = await withTimeout(fetch(CFG.wikiUrl, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ mode: "listen", resortId: S.resortId, audioMime: "audio/wav", audioBase64: b64 }) }), 30000);
      const j = r.ok ? await r.json() : null;
      return { status: (j && j.status) || "ERROR", text: ((j && j.text) || "").trim() };
    } catch (e) { return { status: "ERROR", text: "" }; }
  }

  async function convStart() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && AC && CFG.wikiUrl)) return browserListen();
    stopSpeaking();
    try {
      V.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) {
      say("Нет доступа к микрофону. Разрешите микрофон для этого сайта: значок замка слева от адреса, пункт «Микрофон». Потом нажмите на микрофон ещё раз.", "bot");
      return;
    }
    V.ctx = new AC();
    if (V.ctx.resume) await V.ctx.resume();
    V.src = V.ctx.createMediaStreamSource(V.stream);
    V.proc = V.ctx.createScriptProcessor(4096, 1, 1);
    V.proc.onaudioprocess = onFrame;
    V.src.connect(V.proc); V.proc.connect(V.ctx.destination);
    V.on = true; V.errors = 0;
    if (!S.voiceHint) { S.voiceHint = true; say("Беседа включена. Говорите спокойно, паузы не страшны: я отвечу, когда вы замолчите на пару секунд. Команды голосом: «пауза», «начать», «очистить», «стоп».", "bot"); }
    startListening();
  }

  function convStop(note) {
    V.on = false; V.paused = false; V.busy = false;
    try { V.proc && (V.proc.onaudioprocess = null, V.proc.disconnect()); } catch (e) {}
    try { V.src && V.src.disconnect(); } catch (e) {}
    try { V.stream && V.stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
    try { V.ctx && V.ctx.close(); } catch (e) {}
    V.stream = V.ctx = V.src = V.proc = null; V.buf = [];
    setVoice("off");
    if (note) say(note, "bot");
  }

  function resetBuf() { V.buf = []; V.heard = false; V.voicedMs = 0; V.idleSince = Date.now(); }
  function startListening() {
    if (!V.on) return;
    resetBuf();
    setVoice(V.paused ? "paused" : "listening");
  }
  function resumeListening() { if (V.on && V.state !== "listening" && V.state !== "paused") startListening(); }

  function onFrame(e) {
    const out = e.outputBuffer.getChannelData(0); out.fill(0);
    const st = V.state;
    if (!V.on || V.busy || !(st === "listening" || st === "speaking" || st === "paused")) return;
    const x = e.inputBuffer.getChannelData(0);
    let sum = 0; for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
    const rms = Math.sqrt(sum / x.length);
    const frameMs = (x.length / V.ctx.sampleRate) * 1000;
    const now = performance.now();
    const speaking = st === "speaking";
    const thr = speaking ? Math.max(0.035, V.noise * 7) : Math.max(0.012, V.noise * 3.5);
    if (rms > thr) { V.heard = true; V.voicedMs += frameMs; V.lastVoice = now; }
    else if (!V.heard && !speaking) V.noise = V.noise * 0.9 + rms * 0.1;
    V.buf.push(new Float32Array(x));
    if (!V.heard) {
      while (V.buf.length * frameMs > 700) V.buf.shift(); // полсекунды до начала речи
      if (st === "listening" && Date.now() - V.idleSince > IDLE_MS) convStop("Беседа на паузе. Нажмите на микрофон, когда захотите продолжить.");
      return;
    }
    const len = V.buf.length * frameMs;
    if (speaking || st === "paused") {
      // команды короткие: ждём паузу 0,9 с, длинную речь во время рассказа отбрасываем
      if (len > 4000) return resetBuf();
      if (now - V.lastVoice > 900) endUtterance();
      return;
    }
    if (now - V.lastVoice > PAUSE_MS || len > MAX_UTTER_MS) endUtterance();
  }

  async function endUtterance() {
    const frames = V.buf, voiced = V.voicedMs, rate = V.ctx.sampleRate, during = V.state;
    resetBuf();
    if (voiced < (during === "listening" ? MIN_VOICE_MS : 450)) return; // кашель, стук, короткий шум
    V.busy = true;
    if (during === "listening") setVoice("recognizing");
    const { status, text } = await recognize(frames, rate);
    V.busy = false;
    const cmd = status === "HEARD" && text ? commandOf(text) : null;
    if (!V.on) {
      // гость выключил микрофон, пока шло распознавание: вопрос всё равно задаём
      if (during === "listening" && status === "HEARD" && text && !cmd) await ask(text);
      if (during === "listening" && cmd === "clear") clearChat();
      return;
    }
    if (cmd && scCur && scenarioCommand(cmd)) return;
    if (scCur && during !== "listening") return; // идёт сценарий: остальная речь не обрабатывается
    if (cmd === "stop") { S.turn = (S.turn || 0) + 1; stopSpeaking(); V.paused = false; return convStop("Хорошо, заканчиваем. Нажмите на микрофон, когда захотите продолжить."); }
    if (cmd === "pause") { S.turn = (S.turn || 0) + 1; stopSpeaking(); V.paused = true; return startListening(); }
    if (cmd === "start") { V.paused = false; return startListening(); }
    if (cmd === "clear") { S.turn = (S.turn || 0) + 1; V.paused = false; clearChat(); return startListening(); }
    if (during !== "listening") { if (V.state === "recognizing") startListening(); return; } // во время рассказа и паузы — только команды
    if (status === "HEARD" && text) {
      V.errors = 0;
      await ask(text);
      return resumeListening();
    }
    if (status === "ERROR") {
      V.errors++;
      if (V.errors >= 3) return convStop("Не получается распознать речь: сервер не отвечает. Напишите вопрос текстом, я отвечу и расскажу голосом.");
      say("Не расслышал, повторите, пожалуйста.", "bot");
    }
    startListening();
  }

  function toWavBase64(frames, inRate, outRate) {
    let n = 0; for (const f of frames) n += f.length;
    const ratio = inRate / outRate, outLen = Math.floor(n / ratio);
    const pcm = new Int16Array(outLen);
    let fi = 0, off = 0, pos = 0, peak = 0.01;
    for (const f of frames) for (let i = 0; i < f.length; i++) peak = Math.max(peak, Math.abs(f[i]));
    const gain = Math.min(8, 0.9 / peak); // тихий голос дотягиваем до нормальной громкости
    for (let o = 0; o < outLen; o++) {
      const end = (o + 1) * ratio; let acc = 0, cnt = 0;
      while (pos < end && fi < frames.length) {
        acc += frames[fi][off]; cnt++; pos++; off++;
        if (off >= frames[fi].length) { fi++; off = 0; }
      }
      const v = cnt ? (acc / cnt) * gain : 0;
      pcm[o] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
    }
    const buf = new ArrayBuffer(44 + pcm.length * 2), dv = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    w(0, "RIFF"); dv.setUint32(4, 36 + pcm.length * 2, true); w(8, "WAVE"); w(12, "fmt ");
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, outRate, true);
    dv.setUint32(28, outRate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, "data"); dv.setUint32(40, pcm.length * 2, true);
    new Int16Array(buf, 44).set(pcm);
    const bytes = new Uint8Array(buf); let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  // Запасной путь для браузеров без записи звука: распознавание самого браузера, одна фраза.
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  function browserListen() {
    if (!SR) { input.focus(); say("Голосовой ввод в этом браузере недоступен, напишите вопрос текстом.", "bot"); return; }
    if (rec) { rec.stop(); return; }
    stopSpeaking();
    rec = new SR(); rec.lang = "ru-RU"; rec.interimResults = true; rec.maxAlternatives = 1;
    micBtn.classList.add("rec");
    let final = "", failed = "";
    rec.onresult = (e) => { let t = ""; for (const r of e.results) t += r[0].transcript; input.value = t; if (e.results[e.results.length - 1].isFinal) final = t; };
    rec.onerror = (e) => { failed = e.error || "error"; };
    rec.onend = () => {
      micBtn.classList.remove("rec"); rec = null;
      const q = (final || input.value).trim();
      if (q) return ask(q);
      if (failed && failed !== "no-speech" && failed !== "aborted") say("Браузер не смог распознать речь. Напишите вопрос текстом.", "bot");
    };
    rec.start();
  }

  // ---------- живой статус склона ----------
  // Вопрос о склонах, трассах и часах работы: Компаньон сверяется с сайтом курорта (страница
  // «Режим работы») через n8n и добавляет к ответу, что там написано сейчас. Ответ держим 10 минут.
  const LIVE_RE = /склон|трасс|подъ[её]мник|канатк|бугел|кресельн|катани|катат|работает ли|открыт|во сколько|режим работы|часы работы/i;
  const LIVE_RESORTS = { "zolotaya-dolina": true };
  async function liveStatus() {
    if (!(CFG.liveUrl && LIVE_RESORTS[S.resortId])) return null;
    const c = S.live && S.live[S.resortId];
    if (c && Date.now() - c.at < 10 * 60 * 1000) return c.data;
    const r = await withTimeout(fetch(CFG.liveUrl, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ resortId: S.resortId }) }), 6000);
    if (!r.ok) return null;
    const j = await r.json();
    if (j.status !== "LIVE") return null;
    S.live = S.live || {}; S.live[S.resortId] = { at: Date.now(), data: j };
    try { E.applyLive(snap(), j); } catch (e) { /* расписание остаётся из снимка */ }
    return j;
  }
  function liveLine(j) {
    const parts = [];
    if (j.slopes) parts.push(j.slopes.replace(/^Р/, "р").replace(/\s+/g, " ").replace(/[.\s]+$/, ""));
    if (j.today) parts.push(j.today.hours === "закрыт" || /закрыт|выходн/i.test(j.today.hours) ? "сегодня склон закрыт" : "сегодня склон работает " + j.today.hours.replace("–", " до ").replace(/^/, "с "));
    if (!parts.length) return "";
    const t = new Date(j.checkedAt || Date.now());
    const hm = t.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
    return "По сайту курорта на " + hm + ": " + parts.join(", ") + ".";
  }

  // ---------- один ход ----------
  async function ask(q) {
    input.value = "";
    unlockAudio();
    // идёт сценарий: команды управляют им, любой другой вопрос его останавливает
    const sc0 = scCur ? commandOf(q) : null;
    if (sc0 && scenarioCommand(sc0)) return;
    if (scCur) scPlayer.stop();
    const tcmd = commandOf(q);
    if (tcmd === "pause" || tcmd === "stop") { S.turn = (S.turn || 0) + 1; stopSpeaking(); if (tcmd === "stop" && V.on) convStop(); else if (V.on) { V.paused = true; startListening(); } return; }
    if (tcmd === "start" && V.on) { V.paused = false; startListening(); return; }
    if (tcmd === "clear") { clearChat(); if (V.on) startListening(); return; }
    say(q, "me");
    const t0 = performance.now();
    const { state, result } = E.respond(snap(), S.state, q, { today: S.today || undefined });
    S.state = state;
    const tEngine = performance.now() - t0;
    const turn = (S.turn = (S.turn || 0) + 1);
    stopSpeaking();
    if (V.on) setVoice("thinking");
    if (LIVE_RE.test(q) && result.intent !== "injection" && !result.clarify) {
      try {
        const j = await liveStatus(); const line = j && liveLine(j);
        if (line && turn === S.turn) { result.answer = result.answer + "\n\n" + line; (result.context = result.context || []).unshift({ topic: "Сейчас на сайте курорта", text: line, status: "live" }); }
      } catch (e) { /* сайт курорта молчит: отвечаем по данным */ }
    }
    let answer = result.answer, speech = result.answer, via = "данные курорта";
    try { const better = await rephrase(q, result); if (better) { answer = better.text; speech = better.speech; via = "Gemini по данным курорта"; } } catch (e) { /* остаёмся на ответе ядра */ }
    if (turn !== S.turn) return; // гость уже задал следующий вопрос
    const tAll = performance.now() - t0;
    const badges = [via, `${Math.round(tEngine)} мс поиск`, `${Math.round(tAll)} мс всего`].join(" · ");
    say(answer, "bot", badges);
    S.history.push({ who: "guest", text: q }, { who: "bot", text: speech });
    if (S.history.length > 16) S.history.splice(0, S.history.length - 16);
    emit("answer", { resortId: S.resortId, question: q, answer, intent: result.intent || null });
    if (result.plan) emit("plan", { resortId: S.resortId, plan: planSummary(result.plan) });
    if (result.plan) planCard(result.plan);
    if (result.gap) logGap(result.gap);
    if (result.plan) savePlan();
    logSave();
    if (V.on) setVoice("speaking");
    await speak(speech);
    if (turn === S.turn) resumeListening();
  }

  function planSummary(p) {
    return { dates: p.dates, people: p.totals && p.totals.people, total: p.totals && p.totals.total,
      days: (p.days || []).map((d) => ({ date: d.date, items: d.items.map((i) => ({ time: i.time, end: i.end || null, name: i.name, activityId: i.activityId || null, cost: i.cost ?? null })) })) };
  }
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || m.source !== "mixarpark-companion-host") return;
    if (m.type === "ask" && typeof m.text === "string" && m.text.trim()) ask(m.text.trim().slice(0, 500));
    if (m.type === "resort" && window.SNAPSHOTS && window.SNAPSHOTS[m.id]) { const sel = $("#resortSelect"); sel.value = m.id; sel.onchange(); }
  });

  function logGap(gap) {
    const k = "vp.gaps." + S.resortId;
    const list = JSON.parse(localStorage.getItem(k) || "[]");
    list.push({ ...gap, at: new Date().toISOString() });
    localStorage.setItem(k, JSON.stringify(list.slice(-200)));
    if (CFG.gasUrl) fetch(CFG.gasUrl, { method: "POST", mode: "no-cors", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "gap", resortId: S.resortId, ...gap }) }).catch(() => {});
    else if (S.server) fetch("api/gap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ resortId: S.resortId, ...gap }) }).catch(() => {});
  }


  // ---------- вход (Apps Script Компаньона) ----------
  async function gas(body) {
    const r = await withTimeout(fetch(CFG.gasUrl, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }), 15000);
    return r.json();
  }
  const ERR = { bad_email: "Проверьте почту.", no_consent: "Отметьте согласие, без него вход невозможен.", too_many: "Слишком много попыток, попробуйте через 10 минут.", expired: "Код истёк, запросите новый.", wrong_code: "Код не подошёл.", bad_input: "Введите 6 цифр из письма." };
  async function ensureLogin() {
    if (!(CFG.gasUrl && CFG.requireLogin)) return;
    S.token = localStorage.getItem("vp.token");
    if (S.token) { try { const m = await gas({ action: "me", token: S.token }); if (m.ok) { S.guest = m.guest; return loadPlan(); } } catch (e) { return; } }
    const box = $("#login"), msg = $("#lgMsg"); box.hidden = false;
    let email = "";
    await new Promise((done) => {
      $("#loginForm").onsubmit = async (e) => {
        e.preventDefault(); msg.textContent = "…";
        try {
          if (!$("#stepEmail").hidden) {
            email = $("#lgEmail").value.trim();
            const r = await gas({ action: "authStart", email, name: $("#lgName").value.trim(), consent: $("#lgConsent").checked });
            if (!r.ok) { msg.textContent = ERR[r.error] || "Не получилось, попробуйте ещё раз."; return; }
            $("#stepEmail").hidden = true; $("#stepCode").hidden = false; msg.textContent = "Код отправлен на " + email; $("#lgCode").focus();
          } else {
            const r = await gas({ action: "authVerify", email, code: $("#lgCode").value });
            if (!r.ok) { msg.textContent = ERR[r.error] || "Не получилось, попробуйте ещё раз."; if (r.error === "expired") { $("#stepEmail").hidden = false; $("#stepCode").hidden = true; } return; }
            S.token = r.token; S.guest = r.guest; localStorage.setItem("vp.token", r.token); box.hidden = true; done();
          }
        } catch (err) { msg.textContent = "Нет связи с сервером, попробуйте ещё раз."; }
      };
    });
    await loadPlan();
  }
  async function loadPlan() {
    try { const r = await gas({ action: "planLoad", token: S.token, resortId: S.resortId }); if (r.ok && r.state) S.state = r.state; } catch (e) {}
  }
  function savePlan() {
    if (!(S.token && CFG.gasUrl)) return;
    gas({ action: "planSave", token: S.token, resortId: S.resortId, state: S.state }).catch(() => {});
  }

  // ---------- свежие снимки с сервера ----------
  // Встроенный снимок работает сразу и без сети; более новый снимок с Apps Script подменяет его
  // и запоминается на устройстве, так что правки в таблицах курорта доходят без перевыкладки сайта.
  function newer(a, b) { return !!(a && a.builtAt && (!b || !b.builtAt || a.builtAt > b.builtAt)); }
  function loadCachedSnapshots() {
    for (const id of Object.keys(window.SNAPSHOTS || {})) {
      try { const c = JSON.parse(localStorage.getItem("vp.snap." + id) || "null"); if (newer(c, window.SNAPSHOTS[id])) window.SNAPSHOTS[id] = c; } catch (e) {}
    }
  }
  async function refreshSnapshots() {
    if (!CFG.gasUrl) return;
    for (const id of Object.keys(window.SNAPSHOTS || {})) {
      try {
        const r = await withTimeout(fetch(CFG.gasUrl + "?action=snapshot&resort=" + encodeURIComponent(id), { cache: "no-store" }), 15000);
        const j = await r.json();
        if (j.ok && j.snapshot && j.snapshot.contract === "resort-snapshot/1" && newer(j.snapshot, window.SNAPSHOTS[id])) {
          window.SNAPSHOTS[id] = j.snapshot;
          try { localStorage.setItem("vp.snap." + id, JSON.stringify(j.snapshot)); } catch (e) {}
        }
      } catch (e) {}
    }
  }

  // ---------- установка на телефон ----------
  // Браузер предлагает установку один раз (beforeinstallprompt). Мы сохраняем это событие и показываем
  // постоянную кнопку: по нажатию вызываем системный диалог установки. В установленном приложении и во
  // встраивании кнопки нет. На iPhone события нет: по кнопке показываем, как добавить на экран «Домой».
  const installBtn = $("#installBtn");
  let deferredInstall = null;
  const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isMobile = isIOS || /android|mobile/i.test(navigator.userAgent);
  function updateInstall() {
    if (!installBtn) return;
    installBtn.hidden = EMBED || isStandalone() || localStorage.getItem("vp.installed") === "1" || !(deferredInstall || isMobile);
  }
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; localStorage.removeItem("vp.installed"); updateInstall(); });
  window.addEventListener("appinstalled", () => { deferredInstall = null; localStorage.setItem("vp.installed", "1"); updateInstall(); say("Компаньон установлен. Его значок теперь на экране телефона.", "bot"); });
  async function onInstall() {
    if (deferredInstall) {
      const ev = deferredInstall; deferredInstall = null;
      ev.prompt();
      const choice = await ev.userChoice.catch(() => null);
      if (choice && choice.outcome === "accepted") { localStorage.setItem("vp.installed", "1"); }
      updateInstall();
      return;
    }
    if (isIOS) say("Чтобы установить Компаньон на iPhone: нажмите «Поделиться» внизу Safari (квадрат со стрелкой вверх), затем «На экран «Домой»» и «Добавить».", "bot");
    else say("Чтобы установить Компаньон: откройте меню браузера (три точки справа вверху) и выберите «Установить приложение» или «Добавить на главный экран».", "bot");
  }
  if (installBtn) installBtn.onclick = onInstall;
  updateInstall();

  // ---------- запуск ----------
  async function init() {
    loadCachedSnapshots();
    await ensureLogin();
    const sel = $("#resortSelect");
    for (const [id, s] of Object.entries(window.SNAPSHOTS || {})) { const o = el("option", null, s.resort.name); o.value = id; sel.appendChild(o); }
    if (!snap()) S.resortId = Object.keys(window.SNAPSHOTS)[0];
    sel.value = S.resortId;
    sel.onchange = async () => { S.resortId = sel.value; S.state = null; S.history = []; chat.innerHTML = ""; liveStatus().catch(() => {}); if (!restoreChat()) { greet(); if (S.token) await loadPlan(); } };
    for (const c of CHIPS) { const b = el("button", null, c); b.type = "button"; b.onclick = () => ask(c); $("#chips").appendChild(b); }
    $("#form").onsubmit = (e) => { e.preventDefault(); const q = input.value.trim(); if (q) ask(q); };
    micBtn.onclick = onMic;
    ttsBtn.classList.toggle("on", S.tts);
    ttsBtn.onclick = () => { S.tts = !S.tts; localStorage.setItem("vp.tts", S.tts ? "on" : "off"); ttsBtn.classList.toggle("on", S.tts); if (!S.tts) stopSpeaking(); };
    if (LOCK_RESORT) sel.hidden = true;
    const clr = $("#clearBtn"); if (clr) clr.onclick = () => { if (confirm("Очистить разговор на этом устройстве?")) clearChat(); };
    if (!restoreChat()) greet();
    emit("ready", { resortId: S.resortId, resorts: Object.keys(window.SNAPSHOTS || {}) });
    probeServer();
    liveStatus().catch(() => {}); // расписание склона с сайта курорта ложится поверх снимка до первого вопроса
    startDemoGuest();
    refreshSnapshots();
    if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  // Демо-гости (состав от 14.12): ссылка ?demo=family начинает чистый разговор с первой фразы этого гостя.
  const DEMO_GUESTS = {
    family: "Мы семьёй на выходные с ночёвкой, нам по 43 года, дети 8 и 16 лет, едем из Петербурга, хотим покататься и чтобы детям было интересно, предложи сценарий",
    couple: "Мы пара, нам 33 и 35, без детей, на выходные с ночёвкой из Петербурга, хотим кататься, баню и романтический ужин, предложи сценарий",
    mom: "Я мама, мне 38, еду с сыном 12 лет на два дня с ночёвкой из Петербурга, он катается, я хочу отдохнуть в спа, предложи сценарий",
    solo: "Мне 26, еду одна на два дня с ночёвкой из Петербурга, люблю кататься, вкусно поесть и хорошо выспаться, предложи сценарий",
    friends: "Нас четверо друзей, две девушки и два парня, по 30 лет, на выходные с ночёвкой из Петербурга, катаемся, баня, вечером потусить, предложи сценарий",
  };
  function startDemoGuest() {
    const key = params.get("demo");
    if (!key || !DEMO_GUESTS[key]) return;
    try { const u = new URL(location.href); u.searchParams.delete("demo"); history.replaceState(null, "", u); } catch (e) {}
    try { localStorage.removeItem(chatKey()); } catch (e) {}
    S.state = null; S.history = []; LOG = []; chat.innerHTML = ""; greet();
    setTimeout(() => ask(DEMO_GUESTS[key]), 300);
  }
  function greet() {
    const s = snap();
    $("#resortName").textContent = s.resort.name;
    const r = E.respond(s, null, "привет");
    say(r.result.answer, "bot", `данные от ${s.builtAt ? s.builtAt.slice(0, 10) : "—"} · версия ${s.version}`);
  }
  init();
})();
