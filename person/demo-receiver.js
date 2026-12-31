/* СГЕНЕРИРОВАНО person/tools/build-site.mjs — не править, источник в папке person/ */
/* Приёмник задач для демо и проверки встраивания: ведёт себя как настоящий, но ничего никуда не отправляет.
 * Файлы и тексты остаются в этой вкладке. Ссылки в ответах ведут на example.com: это заглушки, не документы. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../core/task-contract.js"));
  else root.DemoReceiver = factory(root.TaskContract);
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";
  const demo = (path) => "https://example.com/demo/" + path;
  /** o.reply(result) — куда отдавать ответы; o.delay — пауза между статусами, мс; o.later(fn, ms) — таймер. */
  function create(o) {
    const db = {}, later = o.later || ((f, ms) => setTimeout(f, ms)), delay = o.delay == null ? 1500 : o.delay;
    const store = { get: (id) => db[id] || null, put: (id, r) => { db[id] = r; } };
    let noteNo = 0; const labs = [{ id: "LAB-DEMO1", name: "Фиджитал-туризм" }, { id: "LAB-DEMO2", name: "Умный курорт" }];
    const roleList = () => [{ id: "role_1", name: "Футуролог" }, { id: "role_2", name: "Фиджиталист" }, { id: "role_3", name: "Creator" }];
    const slow = (task, links, message) => { later(() => push(rx.update(task.id, "running")), delay); later(() => push(rx.update(task.id, "done", { links, message })), delay * 3); return { status: "accepted" }; };
    const push = (r) => { if (r) o.reply(r); };
    const rx = C.createReceiver({
      name: "демо-приёмник", targets: ["expert", "creator"], spaces: ["idea", "concept", "kb", "library"], store, now: o.now, roleList, labList: () => labs, roles: () => ["role_1", "role_2", "role_3"],
      limits: { maxFileBytes: 20 * 1048576, maxTotalBytes: 30 * 1048576, kinds: ["photo", "audio", "video", "voice", "file"] },
      handlers: {
        "note.create": (t) => ({ status: "done", ref: "NOTE-DEMO" + (++noteNo) + "-" + Date.parse(t.createdAt), message: "Демо: запись осталась в этой вкладке" }),
        "schedule.create": (t) => ({ status: "done", ref: "SLOT-DEMO", message: "Демо: слотов " + C.slots(t.payload).length + ", на витрину ничего не добавлено" }),
        "record.role": (t) => ({ status: "done", ref: t.payload.ref, message: "Демо: роль нигде не записана" }),
        "content.generate": (t) => slow(t, t.payload.formats.map((f) => ({ title: f, url: demo("doc") })), "Демо: ссылки ведут на заглушку"),
        "search.run": (t) => {
          if (/ошибк/i.test(t.payload.topic)) { const e = new Error("поисковый сервис не ответил (демо-ошибка)"); e.code = "receiver_error"; e.retry = true; throw e; }
          return slow(t, [{ title: "Результаты поиска", url: demo("search") }], "Демо: поиск не запускался");
        },
        "lab.create": (t) => (labs.push({ id: "LAB-DEMO", name: t.payload.title }), { status: "done", ref: "LAB-DEMO", links: [{ title: "Открыть лабораторию", url: demo("lab") }], message: "Демо: лаборатория не создана" }),
        "project.create": () => ({ status: "done", ref: "PRJ-DEMO", message: "Демо: проект не создан" }),
        "document.create": (t) => ({ status: "done", ref: "CARD-DEMO", links: [{ title: "Открыть: " + C.DOCS[t.payload.kind], url: demo("doc") }], message: "Демо: документ не создан" }),
      },
    });
    return {
      capabilities: () => rx.capabilities(),
      task: (task, files) => { const map = {}; (files || []).forEach((f) => { map[f.id] = f.blob; }); push(rx.receive(task, map, task.from && task.from.person)); },
      status: (ids) => rx.status(ids).forEach(push),
    };
  }
  return { create };
});
