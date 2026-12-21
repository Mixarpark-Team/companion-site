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
  const S = { resortId: params.get("resort") || "ergaki", state: null, server: null, tts: localStorage.getItem("vp.tts") !== "off", today: params.get("today") || null };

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

  function say(text, who, meta) {
    const m = el("div", "msg " + who, text);
    if (meta) m.appendChild(el("div", "meta", meta));
    chat.appendChild(m); scroll(); return m;
  }

  function planCard(plan) {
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
    if (!(S.server && S.server.gemini) || result.intent === "injection") return null;
    const body = { resortId: S.resortId, question, intent: result.intent, draft: result.answer, context: result.context || [], plan: result.plan ? { totals: result.plan.totals, days: result.plan.days.map((d) => ({ label: d.label, items: d.items.map((i) => [i.time, i.name, i.cost]) })), discoveries: (result.plan.discoveries || []).slice(0, 3).map((x) => x.text) } : null };
    if (S.server.wiki) {
      // n8n «Wiki · Компаньон»: текст в теле text/plain, чтобы браузер не делал предварительный запрос
      const r = await withTimeout(fetch(CFG.wikiUrl, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ ...body, mode: "answer", textQuery: question, engineDraft: result.answer }) }), 9000);
      if (!r.ok) return null;
      const j = await r.json();
      S.pendingAudio = j.audioBase64 ? { b64: j.audioBase64, mime: j.audioMime || "audio/mp3" } : null;
      return j.answerText || null;
    }
    const r = await withTimeout(fetch("api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), 6000);
    if (!r.ok) return null;
    const j = await r.json();
    return j.answer || null;
  }

  // ---------- голос ----------
  let audio = null;
  function stopSpeaking() { S.speakSeq = (S.speakSeq || 0) + 1; if (audio) { audio.pause(); audio = null; } if (window.speechSynthesis) speechSynthesis.cancel(); }
  async function speak(text) {
    if (!S.tts || !text) return;
    stopSpeaking();
    const clean = E.toSpeech(text);
    if (S.pendingAudio) {
      const a = S.pendingAudio; S.pendingAudio = null;
      try { audio = new Audio(`data:${a.mime};base64,${a.b64}`); await audio.play(); return; } catch (e) { /* голос браузера */ }
    }
    const seq = (S.speakSeq = (S.speakSeq || 0) + 1);
    if (S.server && S.server.wiki && CFG.serverVoice) {
      // n8n «04 Wiki · Компаньон», режим speak: голос Gemini (WAV), повтор фразы берётся из кэша.
      // Не дождались за 15 с или ошибка — говорит голос телефона.
      try {
        const r = await withTimeout(fetch(CFG.wikiUrl, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ mode: "speak", resortId: S.resortId, text: clean.slice(0, 900) }) }), 15000);
        const j = r.ok ? await r.json() : null;
        if (seq !== S.speakSeq) return; // гость уже спросил другое
        if (j && j.audioBase64) { audio = new Audio(`data:${j.audioMime || "audio/wav"};base64,${j.audioBase64}`); await audio.play(); return; }
      } catch (e) { /* голос браузера */ }
      if (seq !== S.speakSeq) return;
    }
    if (S.server && S.server.tts && !S.server.wiki) {
      try {
        const r = await withTimeout(fetch("api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: clean }) }), 8000);
        if (r.ok) { audio = new Audio(URL.createObjectURL(await r.blob())); await audio.play(); return; }
      } catch (e) { /* падаем на голос браузера */ }
    }
    if (window.speechSynthesis) {
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = "ru-RU"; u.rate = 1.05;
      const ru = speechSynthesis.getVoices().find((v) => v.lang && v.lang.startsWith("ru"));
      if (ru) u.voice = ru;
      speechSynthesis.speak(u);
    }
  }

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  function listen() {
    if (!SR) { input.focus(); say("Голосовой ввод в этом браузере недоступен, напишите вопрос текстом.", "bot"); return; }
    if (rec) { rec.stop(); return; }
    stopSpeaking();
    rec = new SR(); rec.lang = "ru-RU"; rec.interimResults = true; rec.maxAlternatives = 1;
    micBtn.classList.add("rec");
    let final = "";
    rec.onresult = (e) => { let t = ""; for (const r of e.results) t += r[0].transcript; input.value = t; if (e.results[e.results.length - 1].isFinal) final = t; };
    rec.onerror = () => {};
    rec.onend = () => { micBtn.classList.remove("rec"); rec = null; const q = (final || input.value).trim(); if (q) ask(q); };
    rec.start();
  }

  // ---------- один ход ----------
  async function ask(q) {
    input.value = "";
    say(q, "me");
    const t0 = performance.now();
    const { state, result } = E.respond(snap(), S.state, q, { today: S.today || undefined });
    S.state = state;
    const tEngine = performance.now() - t0;
    S.pendingAudio = null;
    let answer = result.answer, via = "данные курорта";
    try { const better = await rephrase(q, result); if (better) { answer = better; via = "Gemini по данным курорта"; } } catch (e) { /* остаёмся на ответе ядра */ }
    const tAll = performance.now() - t0;
    const badges = [via, `${Math.round(tEngine)} мс поиск`, `${Math.round(tAll)} мс всего`].join(" · ");
    say(answer, "bot", badges);
    emit("answer", { resortId: S.resortId, question: q, answer, intent: result.intent || null });
    if (result.plan) emit("plan", { resortId: S.resortId, plan: planSummary(result.plan) });
    if (result.plan) planCard(result.plan);
    speak(answer);
    if (result.gap) logGap(result.gap);
    if (result.plan) savePlan();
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

  // ---------- запуск ----------
  async function init() {
    loadCachedSnapshots();
    await ensureLogin();
    const sel = $("#resortSelect");
    for (const [id, s] of Object.entries(window.SNAPSHOTS || {})) { const o = el("option", null, s.resort.name); o.value = id; sel.appendChild(o); }
    if (!snap()) S.resortId = Object.keys(window.SNAPSHOTS)[0];
    sel.value = S.resortId;
    sel.onchange = async () => { S.resortId = sel.value; S.state = null; chat.innerHTML = ""; greet(); if (S.token) await loadPlan(); };
    for (const c of CHIPS) { const b = el("button", null, c); b.type = "button"; b.onclick = () => ask(c); $("#chips").appendChild(b); }
    $("#form").onsubmit = (e) => { e.preventDefault(); const q = input.value.trim(); if (q) ask(q); };
    micBtn.onclick = listen;
    ttsBtn.classList.toggle("on", S.tts);
    ttsBtn.onclick = () => { S.tts = !S.tts; localStorage.setItem("vp.tts", S.tts ? "on" : "off"); ttsBtn.classList.toggle("on", S.tts); if (!S.tts) stopSpeaking(); };
    if (LOCK_RESORT) sel.hidden = true;
    greet();
    emit("ready", { resortId: S.resortId, resorts: Object.keys(window.SNAPSHOTS || {}) });
    probeServer();
    refreshSnapshots();
    if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  function greet() {
    const s = snap();
    $("#resortName").textContent = s.resort.name;
    const r = E.respond(s, null, "привет");
    say(r.result.answer, "bot", `данные от ${s.builtAt ? s.builtAt.slice(0, 10) : "—"} · версия ${s.version}`);
  }
  init();
})();
