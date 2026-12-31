/* СГЕНЕРИРОВАНО person/tools/build-site.mjs — не править, источник в папке person/ */
/* Контракт задач Компаньона companion-task/1: описание типов, проверка задачи и ответа, приёмник задач.
 * Не привязан к проекту: одна и та же задача понятна Эксперту, Креатору, my и любому другому приёмнику.
 * Работает одинаково в браузере (window.TaskContract), в Node (require) и в Apps Script (глобальный TaskContract).
 * Без сетевых вызовов и без зависимостей. Описание для людей: person/contract/TASKS.md. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TaskContract = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const TASK = "companion-task/1", RESULT = "companion-task-result/1";
  const SPACES = { idea: "Идеи", concept: "Концепты", kb: "База знаний", library: "Библиотека" };
  const FORMATS = ["Перевод", "Исследование", "Статья", "Пост", "Сценарий", "Саммари", "Рассылка"];
  const FREQ = { once: "один раз", daily: "каждый день", weekly: "каждую неделю" };
  const DOCS = { doc: "документ", sheet: "таблица", slides: "презентация", form: "форма" };
  const KINDS = { photo: "фото", audio: "аудио", video: "видео", voice: "голос", file: "файл" };
  const TARGETS = { expert: "Эксперт", creator: "Креатор", lab: "Экспериториум", my: "Мой мир" };
  // Типы задач версии 1. Новый тип добавляется строкой здесь и обработчиком у приёмника; старые приёмники ответят «не поддерживается».
  const TYPES = {
    "note.create": "Заметка в блокнот",
    "content.generate": "Генерация контента",
    "search.run": "Поиск",
    "lab.create": "Лаборатория",
    "project.create": "Проект",
    "document.create": "Документ",
    "schedule.create": "Расписание",
    "record.role": "Роль записи",
  };
  const MODES = { search: "поиск", research: "глубокое исследование" };
  const MAX_SLOTS = 60;
  // Статусы приёмника. done, failed, rejected — конечные.
  const STATUS = { accepted: "принято", running: "в работе", done: "готово", failed: "ошибка", rejected: "не принято" };
  const FINAL = ["done", "failed", "rejected"];
  const RANK = { sent: 0, accepted: 1, running: 2, done: 3, failed: 3, rejected: 3 };
  const ERRORS = ["bad_task", "not_confirmed", "wrong_person", "unsupported_type", "unsupported_target", "no_access", "role_unknown", "source_required", "file_too_big", "file_type", "file_missing", "limit", "conflict", "interrupted", "receiver_error"];
  const MAX_TEXT = 20000, MAX_TITLE = 200, MAX_FILES = 10;

  const str = (v) => typeof v === "string";
  const has = (v) => str(v) && v.trim().length > 0;
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const isUrl = (v) => str(v) && v.length <= 2000 && /^https?:\/\/[^\s/?#@]+\.[^\s/?#@]+([/?#]\S*)?$/i.test(v);
  const isLink = (v) => isUrl(v) && /^https:/i.test(v);           // ссылки в ответе человеку — только https
  const isTime = (v) => str(v) && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v) && !isNaN(Date.parse(v));

  const isDay = (v) => str(v) && /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v)) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;
  const mins = (v) => (str(v) && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3)) : -1);
  /** Расписание → готовый список слотов [{ date, time, duration }]. Один расчёт для вопроса человеку и для приёмника.
   * repeat: { until, weekdays: 1 — понедельник … 7 — воскресенье, endTime, split: делить промежуток time–endTime на слоты по duration }. */
  function slots(p) {
    const rep = p.repeat || {}, step = Number(p.duration) || 60, a = mins(p.time), times = [], out = [];
    if (rep.split && mins(rep.endTime) >= a + step) for (let m = a; m + step <= mins(rep.endTime); m += step) times.push(("0" + Math.floor(m / 60)).slice(-2) + ":" + ("0" + (m % 60)).slice(-2)); else times.push(p.time);
    const end = isDay(rep.until) ? rep.until : p.date, wd = Array.isArray(rep.weekdays) && rep.weekdays.length ? rep.weekdays : null;
    for (let t = Date.parse(p.date + "T00:00:00Z"); t <= Date.parse(end + "T00:00:00Z") && out.length <= 1000; t += 864e5) {
      const d = new Date(t); if (wd && wd.indexOf(d.getUTCDay() || 7) < 0) continue;
      for (const time of times) out.push({ date: d.toISOString().slice(0, 10), time, duration: step });
    }
    return out;
  }
  /** Без роли принимаются только заметки блокнота; остальное видно в одной роли, поэтому её надо назвать. */
  const needsRole = (type, payload) => !(type === "note.create" && ["idea", "concept"].indexOf((payload || {}).space) >= 0);

  /** Проверка задачи. Возвращает список причин на русском; пустой список — задача годная. */
  function validateTask(t) {
    const e = [];
    if (!isObj(t)) return ["задача не объект"];
    if (t.schema !== TASK) e.push("schema: ждём " + TASK);
    if (!has(t.id) || !/^CT-[A-Za-z0-9-]{8,60}$/.test(t.id)) e.push("id: ждём CT-… из 8–60 букв, цифр и дефисов");
    if (!own(TYPES, String(t.type))) e.push("type: неизвестный тип " + String(t.type).slice(0, 40));
    if (!isTime(t.createdAt)) e.push("createdAt: нужно время ISO");
    if (!isObj(t.from) || !has(t.from.module) || !has(t.from.person)) e.push("from: нужны module и person");
    if (t.target != null && !has(t.target)) e.push("target: строка или null");
    if (t.role != null && !(isObj(t.role) && has(t.role.id))) e.push("role: объект с id или null");
    if (!isObj(t.confirmed) || !isTime(t.confirmed.at) || !has(t.confirmed.text)) e.push("confirmed: нужны время и текст, на который человек сказал «да»");
    if (!isObj(t.payload)) { e.push("payload: нет данных"); return e; }
    const p = t.payload, files = Array.isArray(t.attachments) ? t.attachments : [];
    if (t.attachments != null && !Array.isArray(t.attachments)) e.push("attachments: ждём список");
    if (files.length > MAX_FILES) e.push("attachments: не больше " + MAX_FILES);
    const ids = {};
    files.forEach((f, i) => {
      if (!isObj(f) || !has(f.id) || !own(KINDS, String(f.kind)) || !has(f.name) || !has(f.mime) || !(Number(f.size) > 0)) e.push("attachments[" + i + "]: нужны id, kind, name, mime, size");
      else if (ids[f.id]) e.push("attachments[" + i + "]: повтор id"); else ids[f.id] = 1;
    });
    for (const k of ["title", "topic"]) if (p[k] != null && (!str(p[k]) || p[k].length > MAX_TITLE)) e.push("payload." + k + ": строка до " + MAX_TITLE + " знаков");
    for (const k of ["text", "prompt", "description", "request"]) if (p[k] != null && (!str(p[k]) || p[k].length > MAX_TEXT)) e.push("payload." + k + ": строка до " + MAX_TEXT + " знаков");
    if (p.url && !isUrl(p.url)) e.push("payload.url: не ссылка");
    if (t.type === "note.create") {
      if (!own(SPACES, String(p.space))) e.push("payload.space: idea, concept, kb или library");
      for (const k of ["direction", "tags", "wikiSection", "section"]) if (p[k] != null && (!str(p[k]) || p[k].length > MAX_TITLE)) e.push("payload." + k + ": строка до " + MAX_TITLE + " знаков");
      if (p.space === "library" && !has(p.title)) e.push("payload.title: библиотеке нужно название");
      if (p.space === "kb" && !has(p.title) && !p.url) e.push("Базе знаний нужны название или ссылка");
      if (!has(p.text) && !p.url && !files.length && !has(p.title)) e.push("пустая заметка: нужен текст, ссылка или файл");
    } else if (t.type === "schedule.create") {
      const rep = p.repeat, dur = Number(p.duration == null ? 60 : p.duration);
      if (!isDay(p.date)) e.push("payload.date: ГГГГ-ММ-ДД");
      if (mins(p.time) < 0) e.push("payload.time: ЧЧ:ММ");
      if (!(dur >= 15 && dur <= 480)) e.push("payload.duration: минуты, от 15 до 480");
      if (p.kind != null && ["consultation", "event"].indexOf(p.kind) < 0) e.push("payload.kind: consultation или event");
      if (p.seats != null && !(Number.isInteger(p.seats) && p.seats >= 0)) e.push("payload.seats: целое от 0, 0 — без ограничения");
      if (p.meetUrl && !isLink(p.meetUrl)) e.push("payload.meetUrl: ссылка https");
      if (rep != null) {
        if (!isObj(rep)) e.push("payload.repeat: объект");
        else {
          if (rep.until != null && !(isDay(rep.until) && rep.until >= String(p.date))) e.push("payload.repeat.until: дата не раньше первой");
          if (rep.weekdays != null && !(Array.isArray(rep.weekdays) && rep.weekdays.length && rep.weekdays.every((x) => Number.isInteger(x) && x >= 1 && x <= 7))) e.push("payload.repeat.weekdays: числа от 1 (понедельник) до 7 (воскресенье)");
          if (rep.endTime != null && mins(rep.endTime) <= mins(p.time)) e.push("payload.repeat.endTime: ЧЧ:ММ позже начала");
          if (rep.split && rep.endTime == null) e.push("payload.repeat.split: нужен endTime");
        }
      }
      if (!e.length) { const n = slots(p).length; if (n < 1 || n > MAX_SLOTS) e.push("слотов должно быть от 1 до " + MAX_SLOTS + ", получилось " + n); }
    } else if (t.type === "record.role") {
      if (!has(p.ref)) e.push("payload.ref: номер записи");
      if (!t.role) e.push("role: к какой роли отнести");
    } else if (t.type === "content.generate") {
      if (!Array.isArray(p.formats) || !p.formats.length || p.formats.some((f) => FORMATS.indexOf(f) < 0)) e.push("payload.formats: выберите из " + FORMATS.join(", "));
      const s = p.source;
      if (!isObj(s) || ["text", "url", "note", "files", "topic"].indexOf(s.kind) < 0) e.push("payload.source.kind: text, url, note, files или topic");
      else {
        if (s.kind === "url" && !isUrl(s.url)) e.push("payload.source.url: не ссылка");
        if (s.url && s.kind !== "url" && !isUrl(s.url)) e.push("payload.source.url: не ссылка");
        if (s.kind === "text" && !has(s.text)) e.push("payload.source.text: пусто");
        if (s.text != null && (!str(s.text) || s.text.length > MAX_TEXT)) e.push("payload.source.text: строка до " + MAX_TEXT + " знаков");
        if (s.kind === "note" && !has(s.noteId)) e.push("payload.source.noteId: пусто");
        if (s.kind === "files" && !files.length) e.push("источник — файлы, но файлов нет");
        if (s.kind === "topic" && !has(p.topic)) e.push("payload.topic: пусто");
      }
    } else if (t.type === "search.run") {
      if (!has(p.topic)) e.push("payload.topic: пусто");
      if (p.context != null && !(isObj(p.context) && has(p.context.ref))) e.push("payload.context.ref: номер материала");
      if (!own(MODES, String(p.mode))) e.push("payload.mode: search или research");
      if (!own(FREQ, String(p.frequency))) e.push("payload.frequency: once, daily или weekly");
    } else if (t.type === "lab.create" || t.type === "project.create") {
      if (!has(p.title)) e.push("payload.title: пусто");
    } else if (t.type === "document.create") {
      if (!has(p.title)) e.push("payload.title: пусто");
      if (!own(DOCS, String(p.kind))) e.push("payload.kind: doc, sheet, slides или form");
    }
    return e;
  }

  /** Проверка ответа приёмника. */
  function validateResult(r) {
    const e = [];
    if (!isObj(r)) return ["ответ не объект"];
    if (r.schema !== RESULT) e.push("schema: ждём " + RESULT);
    if (!has(r.id)) e.push("id: пусто");
    if (!own(STATUS, String(r.status))) e.push("status: неизвестный статус " + String(r.status).slice(0, 40));
    if (!isTime(r.updatedAt)) e.push("updatedAt: нужно время ISO");
    if ((r.status === "failed" || r.status === "rejected") && !(isObj(r.error) && has(r.error.code) && has(r.error.message))) e.push("error: при отказе и ошибке нужны code и message");
    if (r.links != null && !Array.isArray(r.links)) e.push("links: ждём список");
    return e;
  }

  /** Собрать ответ. Ссылки не https и лишние поля отбрасываются. */
  function result(id, status, o, now) {
    o = o || {};
    const r = { schema: RESULT, id: String(id || ""), status: status, updatedAt: now || new Date().toISOString() };
    if (o.receiver) r.receiver = String(o.receiver);
    if (o.ref) r.ref = String(o.ref).slice(0, 100);
    if (o.message) r.message = String(o.message).slice(0, 1000);
    const links = (Array.isArray(o.links) ? o.links : []).filter((l) => l && isLink(l.url)).slice(0, 20).map((l) => ({ title: String(l.title || "Открыть").slice(0, MAX_TITLE), url: l.url }));
    if (links.length) r.links = links;
    if (o.text) r.text = String(o.text).slice(0, MAX_TEXT);
    if (o.error) r.error = { code: String(o.error.code || "receiver_error"), message: String(o.error.message || "причина не указана").slice(0, 500), retry: !!o.error.retry };
    return r;
  }

  /** Отпечаток содержания: повтор с тем же id и другим содержанием — это ошибка, а не повтор. */
  function fingerprint(t) {
    const flat = (v) => Array.isArray(v) ? "[" + v.map(flat).join(",") + "]" : isObj(v) ? "{" + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => k + ":" + flat(v[k])).join(",") + "}" : JSON.stringify(v === undefined ? null : v);
    const s = flat([t.type, t.from && t.from.person, t.target || null, t.role || null, t.payload, t.attachments || []]);
    let a = 5381, b = 52711;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = ((a * 33) ^ c) >>> 0; b = ((b * 31) + c) >>> 0; }
    return a.toString(36) + b.toString(36) + s.length.toString(36);
  }

  /** Приёмник задач: проверка, защита от повтора, вызов обработчика, статус.
   * o.name      имя приёмника («Эксперт»)
   * o.targets   какие адресаты понимает: ["expert","creator"]; задача без адресата подходит любому
   * o.spaces    какие space принимает note.create; не задано — idea и concept
   * o.sources   какие source.kind принимает content.generate; не задано — решает обработчик
   * o.roles     (person) → список id ролей или null, если роли не проверяем
   * o.limits    { maxFileBytes, maxTotalBytes, kinds }
   * o.handlers  { "note.create": (task, files) → { status, ref, message, links, text } }   нет обработчика — тип не поддерживается
   * o.store     { get(id), put(id, запись), list(person) } — хранилище журнала задач
   * o.now       () → ISO-время
   * Обработчик может бросить Error с полем code из ERRORS и retry. Повтор задачи обработчик второй раз не запускает. */
  function createReceiver(o) {
    const now = o.now || (() => new Date().toISOString()), store = o.store, STUCK = o.stuckMs || 10 * 60 * 1000;
    const out = (id, status, x) => result(id, status, Object.assign({ receiver: o.name }, x), now());
    const refuse = (id, code, message, retry) => out(id, "rejected", { error: { code, message, retry } });
    function capabilities(person) {
      return { schema: "companion-capabilities/1", receiver: o.name, targets: o.targets || [], accepts: Object.keys(o.handlers).filter((k) => own(TYPES, k)), spaces: o.spaces || ["idea", "concept"], sources: o.sources, limits: o.limits || {}, roles: o.roleList ? o.roleList(person) : [], labs: o.labList ? o.labList(person) : undefined };
    }
    function receive(task, files, person) {
      const id = task && str(task.id) ? task.id.slice(0, 70) : "";
      if (task && task.schema === TASK && has(task.type) && !own(TYPES, task.type)) return refuse(id, "unsupported_type", "Такой тип задачи здесь не знают: " + task.type.slice(0, 40));
      if (task && task.schema === TASK && !task.confirmed) return refuse(id, "not_confirmed", "Нет подтверждения человека");
      const bad = validateTask(task);
      if (bad.length) return refuse(id, "bad_task", "Задача составлена неверно: " + bad.join("; "));
      if (person && task.from.person !== person) return refuse(id, "wrong_person", "Задача не от вошедшего человека");
      if (task.target && (o.targets || []).indexOf(task.target) < 0) return refuse(id, "unsupported_target", "Этот приёмник не работает с «" + (TARGETS[task.target] || task.target) + "»");
      const handler = own(o.handlers, task.type) ? o.handlers[task.type] : null;
      if (!handler) return refuse(id, "unsupported_type", TYPES[task.type] + ": здесь пока не поддерживается");
      const print = fingerprint(task), was = store.get(id);
      if (was) {
        if (was.person !== task.from.person || was.print !== print) return refuse(id, "conflict", "Задача с этим номером уже есть, и содержание другое");
        const age = Date.parse(now()) - Date.parse(was.result.updatedAt);
        if (was.open && age > STUCK) { was.open = false; was.result = out(id, "failed", { error: { code: "interrupted", message: "Приёмник прервался на середине. Проверьте, не создано ли уже, и отправьте новой задачей", retry: false } }); store.put(id, was); }
        return was.result;                                         // повтор: тот же ответ, работа второй раз не запускается
      }
      if (task.type === "note.create" && (o.spaces || ["idea", "concept"]).indexOf(task.payload.space) < 0) return refuse(id, "unsupported_type", SPACES[task.payload.space] + ": сюда пока не принимаю");
      if (task.type === "content.generate" && o.sources && o.sources.indexOf(task.payload.source.kind) < 0) return refuse(id, "source_required", "Для генерации нужна ссылка на источник");
      if (!task.role && o.roles && needsRole(task.type, task.payload)) return refuse(id, "role_unknown", "Скажите, для какой роли");
      if (task.role && o.roles) { const known = o.roles(task.from.person); if (known && known.indexOf(task.role.id) < 0) return refuse(id, "role_unknown", "Роль не найдена: " + (task.role.name || task.role.id)); }
      const lim = o.limits || {}, meta = task.attachments || [], got = files || {};
      let total = 0;
      for (const f of meta) {
        total += Number(f.size);
        if (lim.kinds && lim.kinds.indexOf(f.kind) < 0) return refuse(id, "file_type", "Не принимает: " + KINDS[f.kind] + " («" + f.name + "»)");
        if (lim.maxFileBytes && f.size > lim.maxFileBytes) return refuse(id, "file_too_big", "Файл «" + f.name + "» больше " + mb(lim.maxFileBytes));
        if (!got[f.id]) return refuse(id, "file_missing", "Файл «" + f.name + "» не дошёл", true);
      }
      if (lim.maxTotalBytes && total > lim.maxTotalBytes) return refuse(id, "file_too_big", "Все файлы вместе больше " + mb(lim.maxTotalBytes));
      const rec = { id, person: task.from.person, type: task.type, title: titleOf(task), createdAt: task.createdAt, print, open: true, result: out(id, "accepted", {}) };
      store.put(id, rec);                                           // сначала след в журнале, потом работа
      try {
        const h = handler(task, got) || {};
        rec.result = out(id, own(STATUS, String(h.status)) ? h.status : "accepted", h);
      } catch (err) {
        const code = ERRORS.indexOf(err && err.code) >= 0 ? err.code : "receiver_error";
        rec.result = out(id, "failed", { error: { code, message: String((err && err.message) || err || "ошибка приёмника"), retry: !!(err && err.retry) } });
      }
      rec.open = false; store.put(id, rec);
      return rec.result;
    }
    /** Новое состояние задачи: пришёл результат генерации или поиска. Конечный статус назад не откатывается. */
    function update(id, status, x) {
      const rec = store.get(id);
      if (!rec || !own(STATUS, String(status)) || !canMove(rec.result.status, status)) return null;
      rec.open = false; rec.result = out(id, status, Object.assign({ ref: rec.result.ref }, x)); store.put(id, rec);
      return rec.result;
    }
    function status(ids, person) { return ids.map((id) => { const r = store.get(id); return r && (!person || r.person === person) ? r.result : null; }).filter(Boolean); }
    return { capabilities, receive, update, status };
  }
  const canMove = (from, to) => FINAL.indexOf(from) < 0 && RANK[to] >= RANK[from];
  const mb = (b) => (b < 1048576 ? Math.round(b / 1024) + " КБ" : Math.round(b / 1048576) + " МБ");
  function titleOf(t) {
    const p = t.payload || {}, f = (t.attachments || [])[0];
    const s = String(p.title || p.topic || p.text || p.url || (f && f.name) || "").replace(/\s+/g, " ").trim();
    return s.length > 80 ? s.slice(0, 79) + "…" : s;
  }
  return { TASK, RESULT, TYPES, MODES, MAX_SLOTS, slots, needsRole, mins, isDay, STATUS, FINAL, ERRORS, SPACES, FORMATS, FREQ, DOCS, KINDS, TARGETS, MAX_TEXT, MAX_TITLE, MAX_FILES, isUrl, isLink, validateTask, validateResult, result, fingerprint, createReceiver, canMove, titleOf, mb };
});
