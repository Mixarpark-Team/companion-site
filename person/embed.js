/* СГЕНЕРИРОВАНО person/tools/build-site.mjs — не править, источник в папке person/ */
/* Компаньон человека: встраивание одной строкой.
 *   <script src="https://companion.mixarpark.com/person/embed.js" data-height="640"></script>
 * Блок ставит iframe, ждёт данные от сайта и сообщает о своих действиях событиями на window:
 *   companion:person:ready | loaded | answer | scenario | write | writeResult | task | taskStatus | taskUpdated | error   (event.detail — данные)
 * Команды: MixarparkPerson.load(snapshot), .loadMasterBase(base, {owner, today}), .ask(text), .reset(), .on(type, fn),
 *          .writeResult(ответ сервера на запись: {ok, applied, rejected}), .clear() — забыть данные человека,
 *          .setTheme("dark" | "light") — тема сайта; data-theme="dark" — тема с самого начала
 * Блокнот и задачи (person/contract/TASKS.md): .capabilities({receiver, targets, accepts, limits, roles, role, tasks}) — что сайт принимает,
 *          .taskResult(ответ приёмника или список ответов). Пока сайт не вызвал capabilities, блокнота в блоке нет.
 * data-demo="1" — показать вымышленного человека, если сайт не подал своих данных.
 * Данные человека остаются в браузере: блок не отправляет их на сервер Компаньона. */
(function () {
  "use strict";
  if (window.MixarparkPerson) return;
  const me = document.currentScript || Array.from(document.scripts).find((s) => /\/person\/embed\.js/.test(s.src));
  const base = new URL(".", me.src).href;                     // …/person/
  const origin = new URL(base).origin;
  const opt = me.dataset || {};
  const frame = document.createElement("iframe");
  const q = new URLSearchParams({ origin: location.origin });
  if (opt.demo !== "1") q.set("host", "1");
  if (opt.today) q.set("today", opt.today);
  if (opt.theme === "dark" || opt.theme === "light") q.set("theme", opt.theme);   // тёмная тема сайта-хозяина
  frame.src = base + "?" + q.toString();
  frame.title = "Компаньон человека";
  frame.allow = "microphone";
  frame.style.cssText = `width:100%;max-width:760px;height:${Number(opt.height) || 640}px;border:1px solid #DCE5E4;border-radius:20px;background:#F3F6F5`; // гамма my дизайн-системы WOWPHYGITAL
  const paint = (theme) => { const dark = theme === "dark"; frame.style.borderColor = dark ? "#2A3A42" : "#DCE5E4"; frame.style.background = dark ? "#11191D" : "#F3F6F5"; frame.style.colorScheme = dark ? "dark" : "light"; };
  if (opt.theme) paint(opt.theme);
  (opt.target ? document.querySelector(opt.target) : null)?.appendChild(frame) || me.parentNode.insertBefore(frame, me.nextSibling);
  let ready = false; const queue = [];
  const send = (msg) => { const m = Object.assign({ source: "mixarpark-host", v: 1 }, msg); if (ready) frame.contentWindow.postMessage(m, origin); else queue.push(m); };
  window.addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow || e.origin !== origin) return;
    const d = e.data || {};
    if (d.source !== "mixarpark-companion") return;
    if (d.type === "companion:person:ready") { ready = true; while (queue.length) frame.contentWindow.postMessage(queue.shift(), origin); }
    window.dispatchEvent(new CustomEvent(d.type, { detail: d.detail }));
  });
  window.MixarparkPerson = {
    frame,
    load: (snapshot, o = {}) => send({ type: "load", snapshot, today: o.today }),
    loadMasterBase: (baseExport, o = {}) => send({ type: "loadMasterBase", base: baseExport, owner: o.owner, today: o.today }),
    ask: (text) => send({ type: "ask", text: String(text) }),
    reset: () => send({ type: "reset" }),
    writeResult: (result) => send({ type: "writeResult", result }),
    capabilities: (c) => send({ type: "capabilities", capabilities: c }),   // включить блокнот и задачи: что принимает сайт
    taskResult: (result) => send({ type: "taskResult", result }),            // ответ приёмника: companion-task-result/1
    clear: () => send({ type: "clear" }),                       // забыть данные человека (выход из кабинета)
    setTheme: (theme) => { paint(theme); send({ type: "theme", theme }); },
    on: (type, fn) => window.addEventListener(type.startsWith("companion:person:") ? type : "companion:person:" + type, (e) => fn(e.detail)),
  };
})();
