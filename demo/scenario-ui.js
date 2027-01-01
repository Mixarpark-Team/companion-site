// Общая обвязка плеера сценариев для демо-страниц: голос из n8n (заранее записанный кэш), кнопки и строка состояния.
(function () {
  const CFG = window.VP_CONFIG || {};
  function remote(text) {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 25000);
    return fetch(CFG.wikiUrl, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ mode: "speak", resortId: "zolotaya-dolina", text }), signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.audioBase64 ? j : null)).catch(() => null).finally(() => clearTimeout(tm));
  }
  const tts = VP_PLAYER.localVoice("../", remote);
  const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  let owner = null; // карточка, которая сейчас играет
  const player = VP_PLAYER.create({
    tts, music: VP_PLAYER.musicFor("../"),
    onState(st, info) {
      if (!owner) return;
      const line = owner.querySelector(".st"), pz = owner.querySelector(".pz");
      const show = (on) => owner.querySelectorAll(".pz,.nx,.sp").forEach((b) => (b.hidden = !on));
      if (st === "idle" || st === "done") { show(false); owner.querySelector(".play").hidden = false; line.textContent = st === "done" ? "Сценарий закончен" : ""; if (owner.onDone && st === "done") owner.onDone(); return; }
      owner.querySelector(".play").hidden = true; show(true);
      if (pz) pz.textContent = st === "paused" ? "Продолжить" : "Пауза";
      if (st === "paused") line.textContent = "Пауза";
      else if (st === "waiting") line.textContent = (info.music ? "Музыка: " : "Пауза: ") + mmss(info.left);
      else if (st === "breath") line.textContent = `Дыхание: ${info.phase}, ${info.cycle} из ${info.cycles}`;
      else if (st === "point") { line.textContent = "Точка пройдена. Нажмите «Я на точке», когда дойдёте до следующей"; show(false); }
      else line.textContent = st === "speaking" && info.phone ? "Звучит голосом телефона: запись этой фразы ещё не готова" : "Звучит";
    },
  });
  window.VP_SCENARIO_UI = {
    player, tts,
    bind(card, getText, opts = {}) {
      card.querySelector(".play").onclick = () => { player.unlock(); if (owner && owner !== card) player.stop(); owner = card; player.play(getText(), opts); };
      const pz = card.querySelector(".pz"), nx = card.querySelector(".nx"), sp = card.querySelector(".sp");
      if (pz) pz.onclick = () => (player.state === "paused" ? player.resume() : player.pause());
      if (nx) nx.onclick = () => player.next();
      if (sp) sp.onclick = () => player.stop();
    },
  };
})();
