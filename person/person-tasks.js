/* СГЕНЕРИРОВАНО person/tools/build-site.mjs — не править, источник в папке person/ */
/* Компаньон человека: блокнот и постановка задач голосом и текстом (контракт companion-task/1).
 * Превращает слова человека в задачу, показывает её целиком, отдаёт сайту только после «да» и следит за ответом.
 * Ничего не отправляет сам: задачу забирает сайт-хозяин событием companion:person:task.
 * Работает в браузере (window.PersonTasks) и в Node (require). Разговор о людях и целях остаётся в person-engine.js. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./task-contract.js"));
  else root.PersonTasks = factory(root.TaskContract);
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";
  const norm = (t) => String(t || "").toLowerCase().replace(/ё/g, "е");        // длина строки сохраняется: позиции годятся для исходного текста
  const cap = (t) => (t && !/^https?:/i.test(t) ? t.charAt(0).toUpperCase() + t.slice(1) : t || "");
  const cut = (t, n) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).trim() + "…" : t; };

  // ---------- согласие: те же правила, что в person-engine.js (замечание 35) ----------
  const YES_WORD = "(да|ага|угу|верно|точно|конечно|подтверждаю|ок|окей|давай|правильно|именно|записывай|запиши|сохрани|сохраняй|отправь|отправляй|запускай|создавай|все верно)";
  const YES = new RegExp("^" + YES_WORD + "(( |, )" + YES_WORD + ")*( пожалуйста)?$");
  const NO = /^(нет|неа|не надо|не нужно|не записывай|не сохраняй|не отправляй|не создавай|не запускай|неверно|не верно|отмена|отмени|отменить|не то)(?=$|[\s,.!?])/;
  const NOT_SURE = /(^|\s)(нет|не|неа|потом|позже|попозже|подожди|погоди|отмен\S*|наверное|может|возможно|вроде|сомнева\S*|хм|или|но|кроме|только)(\s|$)/;
  const HALT = /^(стоп|хватит|подожди|погоди|постой|стой|ой|остановись|останови|прекрати|перестань|отбой|не сейчас|потом|позже|все хватит)(?=$|[\s,.!?-])/;
  const clean = (t) => norm(t).replace(/[«»"'.!?;:—–-]+/g, " ").replace(/\s*,\s*/g, ", ").replace(/\s+/g, " ").replace(/^[,\s]+|[,\s]+$/g, "").trim();

  const FORMAT_RE = [
    ["Перевод", /(^|[\s,])(перевод[а-я]*|переведи|перевести)(?![а-я])/], ["Статья", /(^|[\s,])стать[а-я]+/], ["Пост", /(^|[\s,])пост(ы|а|ов|ик)?(?![а-я])/],
    ["Саммари", /(^|[\s,])(саммари|аннотаци[а-я]+|кратк[а-я]+ (изложени|содержани)[а-я]+)/], ["Рассылка", /(^|[\s,])рассылк[а-я]+/],
    ["Сценарий", /(^|[\s,])сценари[а-я]+(?=.*(видео|ролик|рилс|подкаст|передач|выпуск))/], ["Исследование", /(^|[\s,])исследовани[а-я]+/],
  ];
  const TARGET_RE = [["creator", /(^|\s)в\s+креатор(е|)(?![а-я])/], ["expert", /(^|\s)в\s+эксперт(е|)(?![а-я])/]];
  const DOC_RE = [["sheet", /^таблиц/], ["slides", /^презентац/], ["form", /^(форм|опрос)/], ["doc", /^(документ|гугл|док)/]];

  const urls = (t) => (String(t).match(/https?:\/\/[^\s<>"«»]+/gi) || []).map((u) => u.replace(/[),.;:!?]+$/, "")).filter(C.isUrl);
  const noUrls = (t) => String(t).replace(/https?:\/\/[^\s<>"«»]+/gi, " ").replace(/\s+/g, " ").trim();
  const trimTopic = (t) => String(t || "").replace(/^[\s:,—–-]+/, "").replace(/^(мне\s+)?(на тему|по теме|о теме|с названием|под названием|о том|про то|про|об|обо|о|по)\s+/i, "").replace(/^[\s:,«"]+|[\s:,»".;!]+$/g, "").trim();

  // Тему оставляем с предлогом («О зимних маршрутах»): без него слово в косвенном падеже читается как ошибка.
  const topicOf = (t) => cut(cap(String(t || "").replace(/^[\s:,—–-]+/, "").replace(/^(на тему|по теме|с названием|по)[\s:]+/i, "").replace(/^[\s:,«"]+|[\s:,»".;!]+$/g, "").trim()), C.MAX_TITLE);
  // ---------- расписание словами ----------
  const MON = ["январ", "феврал", "март", "апрел", "ма[йя]", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"], MON_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  const WD = [["воскресень", "вс"], ["понедельник", "пн"], ["вторник", "вт"], ["сред", "ср"], ["четверг", "чт"], ["пятниц", "пт"], ["суббот", "сб"]];
  const MRE = "(?:" + MON.join("|") + ")[а-я]*", day = (d) => d.toISOString().slice(0, 10), at = (iso) => new Date(iso + "T00:00:00Z"), plus = (iso, n) => day(new Date(at(iso).getTime() + n * 864e5));
  const humanDay = (iso) => `${Number(iso.slice(8))} ${MON_GEN[Number(iso.slice(5, 7)) - 1]}`, two = (n) => ("0" + n).slice(-2);
  const count = (n, a, b, c) => { const x = n % 10, y = n % 100; return n + " " + (x === 1 && y !== 11 ? a : x > 1 && x < 5 && (y < 12 || y > 14) ? b : c); };
  function dayOf(d, m, y, today) { let year = y ? (Number(y) < 100 ? 2000 + Number(y) : Number(y)) : Number(today.slice(0, 4)); let iso = `${year}-${two(m)}-${two(d)}`; if (!C.isDay(iso)) return null; if (!y && iso < today) iso = `${year + 1}-${two(m)}-${two(d)}`; return C.isDay(iso) ? iso : null; }
  /** Разобрать «по вторникам и четвергам с 15 до 18 на месяц по 30 минут» → { dates, start, end, duration, seats, rest }. Чего нет в словах, того нет в ответе. */
  function parseSchedule(text, today) {
    let s = " " + String(text).replace(/\s+/g, " ") + " "; const out = {};
    const take = (re) => { const m = norm(s).match(re); if (m) s = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length); return m; };
    const H = "(\\d{1,2})(?:[:.](\\d\\d))?(?:\\s*(?:часов|часа|час|ч)(?![а-я]))?(?:\\s+(утра|дня|вечера|ночи))?", time = (h, m, part) => { h = Number(h); if (/дня|вечера/.test(part || "") && h < 12) h += 12; if (part === "ночи" && h === 12) h = 0; const t = two(h) + ":" + two(Number(m || 0)); return C.mins(t) >= 0 ? t : null; };
    const long = (m) => (/полтор/.test(m[0]) ? 90 : /полчаса/.test(m[0]) ? 30 : (Number(m[2] || 1)) * (/мин/.test(m[0]) ? 1 : 60));
    let m = take(new RegExp("\\s(по|длительностью|длиной)\\s+(\\d+)?\\s*(минут[а-я]*|мин|полчаса|полтора часа|час[а-я]*)(?![а-я])")); if (m) { out.duration = long(m); out.split = true; }
    m = take(new RegExp("\\sс[о]?\\s+" + H + "\\s+(?:до|по)\\s+" + H + "(?!\\s*(?:" + MRE + "|\\d))")); if (m) { const p2 = m[6], p1 = m[3] || (/дня|вечера/.test(p2 || "") && Number(m[1]) < Number(m[4]) ? p2 : ""); out.start = time(m[1], m[2], p1); out.end = time(m[4], m[5], p2); }
    if (!out.start) { m = take(/\sв\s+(\d{1,2})[:.](\d\d)(?:\s+(утра|дня|вечера|ночи))?(?!\d)/) || take(/\sв\s+(\d{1,2})()\s*(?:часов|часа|час|ч)(?![а-я])(?:\s+(утра|дня|вечера|ночи))?/) || take(/\sв\s+(\d{1,2})()\s+(утра|дня|вечера|ночи)(?![а-я])/) || take(new RegExp("\\sв\\s+(\\d{1,2})()()(?=\\s*(?:$|,|на\\s|по\\s))")); if (m) out.start = time(m[1], m[2], m[3]); }
    m = take(/\sна\s+(\d+)?\s*(минут[а-я]*|полчаса|полтора часа|час[а-я]*)(?![а-я])/); if (m && !out.duration) out.duration = /полтор/.test(m[0]) ? 90 : /полчаса/.test(m[0]) ? 30 : Number(m[1] || 1) * (/мин/.test(m[0]) ? 1 : 60);
    m = take(/\s(?:на\s+|до\s+)?(\d+)\s+(?:мест[а-я]*|человек[а-я]*|участник[а-я]*)/); if (m) out.seats = Number(m[1]);
    // срок серии
    let until = null, span = null;
    m = take(new RegExp("\\s(?:до|по)\\s+(\\d{1,2})\\s+(" + MRE + ")")); if (m) until = dayOf(m[1], MON.findIndex((x) => new RegExp("^" + x).test(m[2])) + 1, null, today);
    m = take(/\s(?:на|в течение)\s+(?:ближайш[а-я]+\s+)?(\d+)?\s*(недел[а-я]*|месяц[а-я]*)/); if (m) span = [Number(m[1] || 1), /недел/.test(m[2]) ? "w" : "m"];
    // дни
    const days = new Set(); let series = false, from = today;
    const mo = take(new RegExp("\\sв\\s+(" + MRE + ")(?![а-я])")); if (mo) { const i = MON.findIndex((x) => new RegExp("^" + x).test(mo[1])) + 1, y = Number(today.slice(0, 4)) + (i < Number(today.slice(5, 7)) ? 1 : 0), first = `${y}-${two(i)}-01`; if (first > from) from = first; until = until || plus(i === 12 ? `${y + 1}-01-01` : `${y}-${two(i + 1)}-01`, -1); }
    if (take(/\sпо будн[а-я]+/)) { [1, 2, 3, 4, 5].forEach((d) => days.add(d)); series = true; }
    if (take(/\sпо выходным/)) { [0, 6].forEach((d) => days.add(d)); series = true; }
    if (take(/\s(каждый день|ежедневно)/)) { [0, 1, 2, 3, 4, 5, 6].forEach((d) => days.add(d)); series = true; }
    const single = [];
    m = take(new RegExp("\\s(?:с\\s+)?(\\d{1,2})\\s+(" + MRE + ")(?:\\s+(\\d{4})(?:\\s+года)?)?")); if (m) single.push(dayOf(m[1], MON.findIndex((x) => new RegExp("^" + x).test(m[2])) + 1, m[3], today));
    m = take(/\s(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?(?!\d)/); if (m) single.push(dayOf(m[1], m[2], m[3], today));
    for (const [w, n] of [["послезавтра", 2], ["завтра", 1], ["сегодня", 0]]) if (take(new RegExp("\\s(?:на\\s+)?" + w + "(?![а-я])"))) single.push(plus(today, n));
    for (let guard = 0; guard < 14; guard++) {
      let hit = null;
      for (let i = 0; i < 7 && !hit; i++) { const many = take(new RegExp("(?:\\s(?:по|и)|,)\\s+" + WD[i][0] + "(?:ам|ям)(?![а-я])")) || take(new RegExp("\\sкажд[а-я]+\\s+" + WD[i][0] + "[а-я]*")); if (many) { days.add(i); series = true; hit = many; } else { const one = take(new RegExp("\\s(?:в|во|на)\\s+(?:эт[а-я]+\\s+|ближайш[а-я]+\\s+)?" + WD[i][0] + "[а-я]*")); if (one) { let d = plus(today, 1); while (at(d).getUTCDay() !== i) d = plus(d, 1); single.push(d); hit = one; } } }
      if (!hit) break;
    }
    if (series) {
      if (single[0]) from = single[0];
      let end = until; if (!end) { if (span && span[1] === "m") { const e = at(from); e.setUTCMonth(e.getUTCMonth() + span[0]); end = plus(day(e), -1); } else end = plus(from, (span ? span[0] : days.size === 7 ? 1 : 4) * 7 - 1); }
      out.dates = []; for (let d = from; d <= end && out.dates.length <= 366; d = plus(d, 1)) if (days.has(at(d).getUTCDay())) out.dates.push(d);
    } else { const got = [...new Set(single.filter(Boolean))].sort(); if (got.length) { out.dates = got; if (until && got.length === 1 && until > got[0]) { out.dates = []; for (let d = got[0]; d <= until && out.dates.length <= 366; d = plus(d, 1)) out.dates.push(d); } } }
    out.rest = s.replace(/\s+(и|на|с|в|по|для)(?=\s*$)/i, "").replace(/\s+/g, " ").replace(/^[\s,.;:—-]+|[\s,.;:—-]+$/g, "");
    return out;
  }
  /** Слова → рабочие поля черновика (d.sched). */
  function applySchedule(q, x) {
    for (const k of ["dates", "start", "end", "seats", "duration"]) if (x[k] != null) q[k] = x[k];
    if (q.start && q.end && !q.duration) q.duration = q.event ? C.mins(q.end) - C.mins(q.start) : 60;
    if (q.start && !q.duration) q.duration = 60;
    return q;
  }
  /** Рабочие поля → поля контракта. Возвращает причину словами, если так поставить нельзя. */
  function schedulePayload(p, q, today) {
    const old = q.dates.filter((x) => x < today); if (old.length) return `Дата уже прошла: ${humanDay(old[0])}.`;
    if (q.end && C.mins(q.end) <= C.mins(q.start)) return "Конец должен быть позже начала, в тот же день.";
    if (!(q.duration >= 15 && q.duration <= 480)) return "Длина слота может быть от 15 минут до 8 часов.";
    if (q.end && C.mins(q.end) - C.mins(q.start) < q.duration) return "В это время слот такой длины не помещается.";
    if (C.mins(q.start) + q.duration > 1440) return "Конец должен быть в тот же день.";
    p.kind = q.event ? "event" : "consultation"; p.date = q.dates[0]; p.time = q.start; p.duration = q.duration; p.seats = q.seats != null ? q.seats : q.event ? 0 : 1; delete p.repeat;
    const split = !q.event && q.end && C.mins(q.end) - C.mins(q.start) > q.duration, last = q.dates[q.dates.length - 1];
    if (q.dates.length > 1) p.repeat = { until: last, weekdays: [...new Set(q.dates.map((x) => at(x).getUTCDay() || 7))].sort() };
    if (split) p.repeat = Object.assign(p.repeat || { until: last }, { endTime: q.end, split: true });
    if ([...new Set(C.slots(p).map((x) => x.date))].join() !== q.dates.join()) return "Такие дни вместе не поставить: назовите их по отдельности.";
    const n = C.slots(p).length; return n > C.MAX_SLOTS ? `Получается слотов: ${n}, а за одну задачу можно до ${C.MAX_SLOTS}. Сократите срок.` : null;
  }

  /** Вырезать из фразы роль и адресата: «… в роли фиджиталист», «… в Креаторе». Текст заметки этим не портим. */
  function pullTarget(text, caps) {
    let t = text, target = null;
    for (const [id, re] of TARGET_RE) { const m = norm(t).match(re); if (m) { target = id; t = (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim(); break; } }
    const r = pullRole(t, caps);
    return { text: r.text, target, role: r.role, roleAsked: r.asked };
  }
  function pullRole(text, caps) {
    const m = norm(text).match(/(^|[\s,])(в роли|от роли|для роли|под ролью|роль)[\s:—-]+/);
    if (!m) return { text, role: null, asked: null };
    const from = m.index, tail = text.slice(from + m[0].length), n = norm(tail);
    for (const r of roles(caps)) for (const name of roleNames(r)) {
      const st = norm(name).slice(0, Math.max(4, norm(name).length - 2));
      if (n.startsWith(st)) { const w = tail.match(/^\S+/)[0]; const words = name.trim().split(/\s+/).length; const used = words > 1 ? tail.split(/\s+/).slice(0, words).join(" ").length : w.length;
        return { text: (text.slice(0, from) + " " + tail.slice(used)).replace(/\s+/g, " ").replace(/^[\s,]+|[\s,]+$/g, ""), role: { id: r.id, name: r.name }, asked: r.name }; }
    }
    return { text, role: null, asked: tail.split(/[\s,.]+/)[0] || "" };
  }
  const roles = (caps) => (caps && Array.isArray(caps.roles) ? caps.roles.filter((r) => r && r.id && r.name) : []);
  // роль «Creator» человек называет и по-русски
  const isCreator = (r) => /^(creator|креатор)$/.test(norm(r.name).trim());
  const roleNames = (r) => (isCreator(r) ? ["Creator", "Креатор"] : [r.name]);
  const roleByName = (caps, t) => { const n = clean(t).replace(/^(в роли|роль)\s+/, ""); return roles(caps).find((r) => roleNames(r).some((name) => { const x = clean(name); return n === x || (n.length >= 5 && x.startsWith(n.slice(0, -2)) && Math.abs(x.length - n.length) <= 3); })) || null; };

  // ---------- что человек просит ----------
  /** → { kind: "task", draft } | { kind: "list" | "publish" | "notebook" | "unknown" } | null (это разговор не о задачах) */
  function detect(text, state, today) {
    const caps = state && state.caps, said = detectBare(text, state, today);
    // роль названа до команды: «в роли фиджиталиста, идея: …»
    if (!said || said.kind === "unknown") { const n = norm(text).trim(); if (/^(компаньон[\s,]+)?(в роли|от роли|для роли)\s/.test(n)) { const x = pullRole(text, caps); if (x.role) { const f = detectBare(x.text, state, today); if (f && f.kind === "task") { f.draft.role = x.role; f.draft.roleAsked = null; } return f; } } }
    return said;
  }
  // Заметка и материал: роль берём только из заголовка до двоеточия или с самого конца, и только известную; текст человека иначе не трогаем
  function noteRole(d, head, state) {
    const caps = state && state.caps, h = pullRole(head, caps); if (h.role) { d.role = h.role; return d; }
    const t = d.payload.text || "", n = norm(t), i = Math.max(n.lastIndexOf(" в роли "), n.lastIndexOf(" для роли ")); if (i < 0) return d;
    const x = pullRole(t.slice(i), caps); if (x.role && !x.text.replace(/[.!,\s]/g, "")) { d.role = x.role; const left = t.slice(0, i).replace(/[\s,]+$/, ""); d.payload.text = noUrls(left) ? left : ""; }
    return d;
  }
  function detectBare(text, state, today) {
    const caps = state && state.caps;
    let src = String(text || "").trim().replace(/^компаньон[\s,!.:]+/i, "").replace(/^пожалуйста[\s,]+/i, "")
      .replace(/^((?:каждый день|каждую неделю|ежедневно|еженедельно)),?\s+(?:ищи|найди|собирай|собери)\s+(.+)$/i, "найди $2 $1")                       // «каждую неделю ищи новости …»
      .replace(/^(из|по)\s+(этой |последней |моей )?(заметки|заметке|мысли|идеи)[,\s]+(.+)$/i, "$4 из этой заметки")                                  // «из этой заметки сделай …»
      .replace(/^((?:кажд[а-я]+|по)\s+(?:понедельник|вторник|сред|четверг|пятниц|суббот|воскресень).*(?:слот|окн|консультаци).*)$/i, "создай расписание $1");
    let n = norm(src), forced = false;
    const f = n.match(/^(поставь|дай|запусти|создай|отправь)\s+(мне\s+)?(новую\s+)?задач[ауи]\s*(на(?![а-я])|:|—|-|,)?\s*/);
    if (f) { forced = true; src = src.slice(f[0].length); n = norm(src); }
    if (/^((покажи|открой)\s+)?(мои|все)?\s*задачи[?.!]?$|^что (там )?с (моими |моей )?задач|^(какой )?статус (моих |моей )?задач|^где (мой|моя|мои) (пост|стать|черновик|материал|рассылк|документ)/.test(n)) return { kind: "list" };
    if (/^((открой|покажи)\s+)?(мой\s+)?блокнот[.!?]?$/.test(n)) return { kind: "notebook" };
    if (/^(опубликуй|опубликовать|запости|выложи)(?![а-я])/.test(n)) return { kind: "publish" };

    // 1. Блокнот: только явные слова, чтобы «запомни: виделись с …» осталось заметкой о человеке
    // «идея в роли фиджиталиста: …» — роль в заголовке
    let head = "", h = n.match(/^[^:]{3,80}?\s(в роли|для роли|от роли)\s[^:]{3,40}:/);
    if (h && !/https?$/.test(h[0].slice(0, -1))) { const hr = pullRole(src.slice(0, h[0].length - 1), caps); if (hr.role) { head = src.slice(0, h[0].length - 1); src = hr.text + ": " + src.slice(h[0].length).trim(); n = norm(src); } }
    const mk = (d) => ({ kind: "task", draft: noteRole(d, head, state) });
    // Материал в Базу знаний или библиотеку
    let k = n.match(/^((запиши|сохрани|добавь|отправь|положи|закинь|внеси|сохранить|добавить|отправить)\s+)?((это|эту ссылку|ссылку|материал|статью|этот материал|источник)\s+)?(в|во)\s+(мою\s+)?(баз[уы] знаний|wiki|вики|библиотеку)(?![а-яa-z])\s*[:,—–-]?\s*/), body = null;
    if (k) body = src.slice(k[0].length);
    else if ((k = n.match(/^(сохрани|запиши|добавь|отправь|закинь|положи|внеси)\s+([\s\S]+?)\s+(в|во)\s+(мою\s+)?(базу знаний|wiki|вики|библиотеку)(?=$|[.!]|\s+(в|для)\s+рол)/))) { const i = n.indexOf(" ") + 1; body = src.slice(i, i + k[2].length).replace(/^(это|эту (ссылку|статью|заметку)|этот (материал|текст)|материал|ссылку|статью)[\s:,—-]*(?=\S)/i, "") + src.slice(k[0].length); }
    if (k) { const br = pullRole(body, caps), d = material(br.role ? br.text : body, /библиотек/.test(k[0]) ? "library" : "kb", state); if (br.role) d.role = br.role; return mk(d); }

    let m = n.match(/^((запиши|запомни|сохрани|добавь|отправь|положи|закинь|внеси|записать|сохранить|добавить|отправить)\s+)?((это|эту ссылку|ссылку|заметку|мысль)\s+)?(в|во)\s+(мой\s+)?(блокнот|концепты|идеи)(?![а-я])\s*[:,—–-]?\s*/)
      || n.match(/^((запиши|запомни|сохрани|добавь|зафиксируй|есть|новая|новый|записать)\s+)?(как\s+)?(иде[яю]|концепт|концепцию)(?![а-я])\s*[:,—–-]?\s*(что\s+)?/)
      || n.match(/^(сохрани|запиши|добавь)\s+(эту\s+)?ссылку(?![а-я])\s*[:,—–-]?\s*/);
    if (m) return mk(note(src.slice(m[0].length), /концеп/.test(m[0]) ? "concept" : "idea"));
    m = n.match(/^(сохрани|запиши|добавь|отправь|закинь|положи)\s+([\s\S]+?)\s+(в|во)\s+(мой\s+)?(блокнот|концепты|идеи)[.!]?$/);
    if (m) { const from = src.toLowerCase().indexOf(" ") + 1; return mk(note(src.slice(from, from + m[2].length).replace(/^(это|эту (мысль|идею|заметку|запись|ссылку)|этот текст)[\s:,—-]*/i, ""), /концеп/.test(m[5]) ? "concept" : "idea")); }
    if (caps && urls(src).length && !noUrls(src)) return { kind: "task", draft: note(src, "idea") };   // прислали одну ссылку
    if (!caps && !forced) return null;                                                             // сайт задачи не объявлял: прежний разговор не трогаем

    src = src.replace(/^(\S+)\s+(в ней|в (?:этой|новой|той же) лаборатории)\s+(.+)$/i, "$1 $3 $2");   // «создай в ней документ План»
    const x = pullTarget(src, caps); const s = x.text, sn = norm(s);
    const done = (draft) => ({ kind: "task", draft: Object.assign(draft, { target: x.target, role: x.role, roleAsked: x.roleAsked && !x.role ? x.roleAsked : null, request: String(text).trim() }) });

    // Отнести запись к роли
    let rr = n.match(/^(отнеси|отнести|перенеси|привяжи|назначь)\s+(?:(?:эту|последнюю|мою|прошлую)\s+)*(заметку|запись|идею|концепт|материал|это|ее)(?![а-я])\s*(к роли|в роль|для роли|роль|к|в)?\s*/);
    if (rr) {
      const last = lastNote(state), r0 = pullRole("роль " + src.slice(rr[0].length), caps);
      return { kind: "task", draft: { type: "record.role", target: null, role: r0.role, roleAsked: r0.role ? null : r0.asked || null, request: String(text).trim(), payload: last ? { ref: last.ref, title: last.title } : { ref: "" } } };
    }
    // 2. Создать лабораторию, проект, документ
    m = sn.match(/^(создай|создать|заведи|завести|сделай|сделать|добавь|новая|новый)\s+(мне\s+)?(нов[а-я]+\s+)?(пуст[а-я]+\s+)?(гугл[\s-]*)?(лаборатори[а-я]+|проект[а-я]*|документ[а-я]*|док|таблиц[а-я]+|презентаци[а-я]+|форм[ауы]|опрос[а-я]*)(?![а-я])\s*/);
    if (m) {
      const word = m[6]; let rest = s.slice(m[0].length), lab = null;
      if (!/^(лаб|проект)/.test(word)) { const l = pullLab(rest, state, x.role); rest = l.text; lab = l.lab; }
      let client, direction; if (/^проект/.test(word)) { const cut1 = (re) => { const q = norm(rest).match(re); if (!q) return undefined; const v = rest.slice(q.index + q[0].length - q[2].length, q.index + q[0].length); rest = rest.slice(0, q.index) + rest.slice(q.index + q[0].length); return cap(trimTopic(v)) || undefined; };
        client = cut1(/[\s,]+(для клиента|клиент)\s+(.+?)(?=[\s,]+(?:в направлении|направление)\s|$)/); direction = cut1(/[\s,]+(в направлении|направление)\s+(.+?)(?=[\s,]+(?:для клиента|клиент)\s|$)/); }
      const title = cap(trimTopic(rest));
      if (/^лаб/.test(word)) return done({ type: "lab.create", payload: { title } });
      if (/^проект/.test(word)) return done({ type: "project.create", payload: { title, direction, client } });
      return done({ type: "document.create", payload: { title, kind: DOC_RE.find(([, re]) => re.test(word))[0], ...lab } });
    }
    // Расписание: окна для записи или мероприятие
    m = sn.match(/^(создай|создать|сделай|сделать|добавь|добавить|составь|составить|открой|открыть|поставь|запланируй|назначь)\s+(мне\s+)?(нов[а-я]+\s+|свободн[а-я]+\s+)?(расписани[ея]|окн[оа]|слоты?|запись|мероприяти[ея]|вебинар[а-я]*|мастер-класс[а-я]*|лекци[юи]|консультаци[а-я]+)(?![а-я])\s*/);
    if (m) {
      const meet = urls(s).find(C.isLink), l = pullLab(noUrls(s.slice(m[0].length)), state, x.role), x2 = parseSchedule(l.text, today || new Date().toISOString().slice(0, 10)), rest0 = x2.rest.replace(/(^|\s)(слоты?|окна?|окон)(?![а-я])/gi, " ").trim(), event = /^(меропр|вебинар|мастер|лекци)/.test(m[4]) || x2.seats > 1 || /^(на |для )?встреч/.test(norm(rest0));
      const rest = trimTopic(rest0.replace(/^(для|на)\s+/i, "")).replace(/^встречу/i, "Встреча").replace(/^(лекци|консультаци)ю/i, "$1я"), plain = !rest || /^(мо[а-я]+\s+)?(консультаци|запис)[а-я]*( (клиент|эксперт)[а-я]*)?$/.test(norm(rest));
      const kind = { вебинар: "Вебинар", мастер: "Мастер-класс", лекци: "Лекция" }[(m[4].match(/^(вебинар|мастер|лекци)/) || [])[1]];
      const title = event ? (kind ? kind + (rest ? ": " + rest : "") : cap(rest)) : plain ? "Консультация" : cap(rest);
      return done({ type: "schedule.create", sched: applySchedule({ event }, x2), payload: { title: cut(title, C.MAX_TITLE), timeZone: zone(), meetUrl: meet, ...l.lab } });
    }
    // «Отправь … на генерацию», «запусти генерацию поста о …»
    m = sn.match(/^(отправь|отправить|запусти|запустить|поставь|начни)\s+([\s\S]*?)\s*(на|в)?\s*генераци[юя](?![а-я])\s*(контента|материала)?\s*/);
    if (m) {
      const link = urls(s)[0], last = lastNote(state), rest = noUrls(m[2] + " " + s.slice(m[0].length)), rn = norm(rest), formats = FORMAT_RE.filter(([, re]) => re.test(rn)).map(([f]) => f), about = rn.search(/(^|\s)(о|об|обо|про|на тему|по теме)\s/);
      const ref = /(заметк|это|этот|материал|мысль|идею)/.test(rn) && last && !link && about < 0;
      return done({ type: "content.generate", payload: { topic: ref ? cut(last.title, 80) : about < 0 ? "" : topicOf(rest.slice(about)), formats, source: link ? { kind: "url", url: link } : ref ? { kind: "note", noteId: last.id, text: last.text || undefined, url: last.url || undefined } : { kind: "topic" } } });
    }
    // 3. Генерация: глагол, рядом названия форматов, дальше тема или ссылка
    m = sn.match(/^(сделай|сделать|сгенерируй|сгенерировать|напиши|написать|подготовь|подготовить|создай|создать|составь|составить|нужен|нужна|нужны|переведи|перевести)(?![а-я])\s*/);
    if (m) {
      const link = urls(s)[0] || "", plain = noUrls(s), pn = norm(plain);
      const body = pn.slice(m[1].length), stop = body.search(/\s(о|об|обо|про|на тему|по теме|по|из|с названием)\s|:/);
      const head = m[1] + (stop < 0 ? body : body.slice(0, stop));
      const noted = /(из|по)\s+(этой |последней |моей )?(заметк[а-я]+|этого|мысли|идеи)/.test(pn);
      let formats = head.split(/\s+/).length <= 14 ? FORMAT_RE.filter(([, re]) => re.test(head)).map(([k]) => k) : [];
      if (/(^|\s)сценари/.test(head) && (noted || link) && !formats.includes("Сценарий")) formats.push("Сценарий");
      if (!formats.length && /^сценари|\sсценари/.test(head)) formats = FORMAT_RE.filter(([k, re]) => k === "Сценарий" && re.test(pn)).map(([k]) => k);
      const image = /(с|со)\s+(картинк|изображени|иллюстраци|обложк)[а-я]+/.test(pn);
      if (formats.length && !(formats.length === 1 && formats[0] === "Исследование" && !link)) {
        const last = lastNote(state), fromNote = /(из|по)\s+(этой |последней |моей )?(заметк[а-я]+|этого|мысли|идеи|концепта)(?![а-я])/.test(pn);
        let topic = stop < 0 ? "" : topicOf(plain.slice(m[1].length + stop)).replace(/\s*(с|со)\s+(картинк|изображени|иллюстраци|обложк)[а-я]+/i, "").trim();
        if (fromNote) topic = last ? cut(last.title, 80) : "";
        const source = link ? { kind: "url", url: link } : fromNote && last ? { kind: "note", noteId: last.id, text: last.text || undefined, url: last.url || undefined } : { kind: "topic" };
        if (link && /^((из|по|о|об|про) )?(это|этого|ссылк[а-я]+|этой ссылк[а-я]+|статье|материалу|из|по|о|про)?$/.test(norm(topic))) topic = "";
        return done({ type: "content.generate", payload: { topic, formats, image: image || undefined, source } });
      }
    }
    // 4. Поиск и глубокое исследование
    const ctxm = sn.match(/^((запусти|запустить|начни|сделай|проведи)\s+)?(сбор|поиск|собери|собрать|найди|найти)\s+(мне\s+)?контекст[а-я]*(?![а-я])\s*/);
    if (ctxm) {
      const rest = s.slice(ctxm[0].length), link = urls(rest)[0], last = lastNote(state), rn = norm(noUrls(rest)), ref = !link && last && /(заметк|этому|этого|мысли|иде[еи])/.test(rn);
      const w = pullWhat(noUrls(rest)), topic = ref ? cut(last.title, 80) : topicOf(w.text.replace(/^(вокруг|к|для)\s+/i, ""));
      return done({ type: "search.run", payload: { topic: link && /^(по|к|вокруг)?\s*(это[а-я]+|ссылк[а-я]+|материал[а-я]*|стать[а-я]+|\s)*$/.test(norm(topic)) ? "" : topic, mode: "research", frequency: "once", text: w.what, url: link || (ref ? last.url || undefined : undefined), context: ref ? { ref: last.ref } : undefined } });
    }
    const deep = sn.match(/^((проведи|провести|сделай|сделать|запусти|запустить|начни)\s+)?(глубок[а-я]+\s+)?(исследовани[ея]|ресерч)(?![а-я])\s*/) || sn.match(/^(исследуй|исследовать)(?![а-я])\s*/);
    const find = sn.match(/^(собери|собрать)\s+(мне\s+)?((свеж|нов|последн)[а-я]+\s+)?(материал|исследовани|стать|источник|публикаци|тренд|отчет|новост|пример|кейс)[а-я]*\s*/)
      || sn.match(/^((запусти|запустить|поставь|создай|сделай|проведи|начни)\s+)?(новый\s+)?(поиск|сбор)(?![а-я])\s*(материал[а-я]+|источник[а-я]+|публикаци[а-я]+)?\s*/)
      || sn.match(/^(найди|найти|поищи|поискать|подбери)\s+(мне\s+)?((свеж|нов|последн|научн|хорош)[а-я]+\s+)?(материал|исследовани|стать|источник|публикаци|тренд|отчет|новост|пример|кейс)[а-я]*\s*/);
    const sm = deep || find;
    if (sm) {
      let rest = s.slice(sm[0].length), frequency = "once"; const rn = norm(rest);
      for (const [k, re] of [["daily", /(^|\s)(каждый день|ежедневно)(?![а-я])/], ["weekly", /(^|\s)(каждую неделю|еженедельно|раз в неделю)(?![а-я])/]]) { const q = rn.match(re); if (q) { frequency = k; rest = (rest.slice(0, q.index) + " " + rest.slice(q.index + q[0].length)).trim(); break; } }
      const link = urls(rest)[0], w = pullWhat(noUrls(rest)), lg = pullLangs(w.text);
      return done({ type: "search.run", payload: { topic: topicOf(lg.text), mode: deep ? "research" : "search", frequency, url: link || undefined, keywords: w.keywords, langs: lg.langs, text: w.what } });
    }
    return forced ? { kind: "unknown" } : null;
  }
  function note(body, space) {
    const link = urls(body)[0], text = noUrls(body) ? String(body).trim() : "";
    return { type: "note.create", target: null, role: null, payload: { space, text: cap(text), url: link || undefined }, request: null };
  }
  const LANGS = [["ru", "русск"], ["en", "английск"], ["es", "испанск"], ["de", "немецк"], ["fr", "французск"], ["zh", "китайск"], ["ja", "японск"], ["ko", "корейск"], ["it", "итальянск"], ["tr", "турецк"]];
  function pullLangs(t) { const m = norm(t).match(/[\s,]+на\s+((?:[а-я]+ом)(?:(?:,|\s+и|,\s+и)\s+[а-я]+ом)*)(?:\s+язык[а-я]*)?(?=$|[\s,.])/); if (!m) return { text: t }; const l = LANGS.filter(([, x]) => m[1].includes(x)).map(([k]) => k); return l.length ? { text: (t.slice(0, m.index) + t.slice(m.index + m[0].length)).trim(), langs: l.join(", ") } : { text: t }; }
  function pullWhat(t) { let text = t, what, keywords; let m = norm(text).match(/[\s,.;]+(?:выясни|узнай|нужно выяснить|нужно узнать)[\s:,]+/); if (m) { what = cap(text.slice(m.index + m[0].length).trim()); text = text.slice(0, m.index); } m = norm(text).match(/[\s,.;]+(?:с\s+)?ключев[а-я]+\s+слов[а-я]*[\s:]+/); if (m) { keywords = text.slice(m.index + m[0].length).trim(); text = text.slice(0, m.index); } return { text, what: what || undefined, keywords: keywords || undefined }; }
  /** База знаний и библиотека: ссылка, название, раздел, теги. Название — слова человека; длинный текст остаётся текстом. */
  function material(body, space, state) {
    let sec, tags; const grab = (re) => { const q = norm(body).match(re); if (!q) return undefined; const v = body.slice(q.index + q[1].length, q.index + q[0].length).trim(); body = body.slice(0, q.index) + body.slice(q.index + q[0].length); return v.replace(/^[«"\s:]+|[»".\s]+$/g, "") || undefined; };
    tags = grab(/([\s,]*(?:с\s+)?т[еэ]г(?:и|ами|ом)?[\s:]+)(?!у)[^.]+$/); sec = grab(/([\s,]*в\s+раздел\s+)[^,.]+/);
    const n = note(body, "idea").payload, last = lastNote(state), ref = !n.url && last && /^(это|эту|этот|последн|заметк|мысль|иде)[а-я]*(\s(заметк|мысль|иде|материал)[а-я]*)?$/.test(norm(n.text));
    if (!ref && /^(это|эту|этот)(\s[а-я]+)?$/.test(norm(n.text))) n.text = "";              // «эту статью», а какую — неизвестно: спросим
    const words = cap(noUrls(ref ? last.text || last.title : n.text).replace(/^(статью|книгу)\s+(?=\S)|^(отч[её]т|материал|видео)\s+(?=[«"])/i, "").replace(/^[«"]([^»"]+)[»"]$/, "$1")), long = words.length > C.MAX_TITLE;
    const bare = n.url && /^(статью|отчет|книгу|материал|ссылку|видео)$/.test(norm(words));
    return { type: "note.create", target: null, role: null, request: null, payload: { space, title: words && !bare ? (long ? cut(words, 100) : words) : undefined, text: long ? words : undefined, url: ref ? last.url || undefined : n.url, [space === "kb" ? "wikiSection" : "section"]: sec, tags } };
  }
  const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (e) { return "UTC"; } };
  /** «… в лаборатории Фиджитал-туризм», «… в этой лаборатории» → { lab, labId }. Список лабораторий даёт сайт; «эта» — последняя созданная здесь. */
  function pullLab(text, state, role) {
    const n = norm(text), it = n.match(/(^|\s)(в|для)\s+((этой|новой|созданной|последней|той же)\s+лаборатори[июя]|ней)(?![а-я])/);
    if (it) { const last = lastLab(state); return { text: (text.slice(0, it.index) + " " + text.slice(it.index + it[0].length)).trim(), lab: last ? { lab: last.title, labId: last.ref || undefined } : { labAsked: "" } }; }
    const l = n.match(/(^|\s)(в|для)\s+лаборатори[июя]\s+/); if (!l) return { text, lab: {} };
    let tail = text.slice(l.index + l[0].length), q = tail.match(/^[«"]([^»"]+)[»"]/), list = labs(state, role), name, rest = "";
    if (q) { name = q[1]; rest = tail.slice(q[0].length); }
    else { const hit = list.filter((x) => { const a = norm(x.name), b = norm(tail); return b.startsWith(a.slice(0, Math.max(4, a.length - 2))); }).sort((a, b) => b.name.length - a.name.length)[0];
      if (hit) { name = hit.name; rest = tail.split(/\s+/).slice(hit.name.trim().split(/\s+/).length).join(" "); }
      else { const e = norm(tail).search(/\s(по|с|в|на|каждый|каждую|каждое|завтра|сегодня|послезавтра)\s/); name = e < 0 ? tail : tail.slice(0, e); rest = e < 0 ? "" : tail.slice(e); } }
    name = trimTopic(name); const known = findLab(list, name);
    return { text: (text.slice(0, l.index) + " " + rest).trim(), lab: known ? { lab: known.name, labId: known.id, labRole: known.role } : list.length ? { labAsked: name } : { lab: name } };
  }
  const labs = (state, role) => ((state && state.caps && state.caps.labs) || []).filter((l) => !role || !l.role || l.role === role.id);
  const findLab = (list, name) => { const n = clean(name), hit = list.filter((x) => clean(x.name) === n); return hit.length === 1 ? hit[0] : hit.length ? null : (() => { const p = list.filter((x) => n.length >= 5 && clean(x.name).startsWith(n.slice(0, -1))); return p.length === 1 ? p[0] : null; })(); };
  const lastLab = (state) => { for (let i = (state && state.tasks ? state.tasks.length : 0) - 1; i >= 0; i--) { const t = state.tasks[i]; if (t.type === "lab.create" && t.status === "done") return { title: t.title, ref: t.result && t.result.ref }; } return null; };
  const lastNote = (state) => { for (let i = (state && state.tasks ? state.tasks.length : 0) - 1; i >= 0; i--) { const t = state.tasks[i]; if (t.type === "note.create" && t.status === "done") return { id: t.id, ref: (t.result && t.result.ref) || t.id, title: t.title, text: t.task && t.task.payload.text, url: t.task && t.task.payload.url }; } return null; };

  // ---------- как задача звучит ----------
  const FIELD_ASK = {
    "note.create": "Что записать? Скажите или напишите мысль, вставьте ссылку либо добавьте файл в блокноте.",
    "content.generate": "О чём материал? Назовите тему или вставьте ссылку на источник.",
    "search.run": "Что искать? Назовите тему.",
    "lab.create": "Как назвать лабораторию?", "project.create": "Как назвать проект?", "document.create": "Как назвать документ?",
  };
  /** Чего не хватает — вопросом; всё есть — null. */
  function askFor(d, state) {
    const p = d.payload, sources = state.caps && state.caps.sources;
    if (p.labAsked != null) { const l = labs(state, d.role).map((x) => "«" + x.name + "»"); return (p.labAsked ? `Лабораторию «${p.labAsked}» не нашёл.` : "Не знаю, какая это лаборатория.") + (l.length ? ` Есть: ${l.slice(0, 6).join(", ")}. В какую?` : " Назовите её."); }
    if (d.type === "content.generate" && !p.formats.length) return "Что подготовить: пост, статью, рассылку, саммари, перевод, исследование или сценарий ролика?";
    if (d.type === "schedule.create" && d.sched) { const q = d.sched, x = !p.title ? "Как назвать мероприятие?" : !q.dates || !q.dates.length ? "На какой день или дни недели? Например: «28 декабря» или «по вторникам на месяц»." : !q.start ? "Во сколько? Например: «в 15:00» или «с 15 до 18»." : null; if (x) return x; }
    if (d.type === "note.create" && C.needsRole(d.type, p) && missing(d)) return p.space === "library" && (p.url || (d.attachments || []).length) ? "Как назвать этот материал в библиотеке?" : "Какой материал добавить? Вставьте ссылку, назовите его или приложите файл в блокноте.";
    if (missing(d)) return d.type === "search.run" && p.mode === "research" ? "По какой теме собрать материал? Назовите её в нескольких словах." : FIELD_ASK[d.type];
    if (d.type === "content.generate" && needsLink(d, sources)) return "Сайт пока готовит материалы только по ссылке. Вставьте ссылку на источник.";
    // роль нужна до отправки, а не после отказа
    if (!d.role && C.needsRole(d.type, p) && roles(state.caps).length) return (d.roleAsked ? `Роль «${d.roleAsked}» не нашёл. ` : "") + (d.type === "record.role" ? `К какой роли отнести${p.title ? " «" + p.title + "»" : ""}?` : "Для какой роли?") + " Есть: " + roles(state.caps).map((x) => x.name).join(", ") + ".";
    return null;
  }
  // Генерация из того, чего сайт ещё не принимает: заметка годится, если в ней есть ссылка
  const needsLink = (d, sources) => { if (!Array.isArray(sources)) return false; const k = d.payload.source.kind; return k === "note" ? !d.payload.source.url && !sources.includes("text") : !sources.includes(k) && !((d.attachments || []).length && k === "topic" && sources.includes("files")); };
  function missing(d) {
    const p = d.payload, files = (d.attachments || []).length;
    if (d.type === "note.create" && p.space === "library") return !p.title;
    if (d.type === "note.create" && p.space === "kb") return !p.title && !p.url;
    if (d.type === "record.role") return !p.ref;
    if (d.type === "schedule.create") return !p.title;
    if (d.type === "note.create") return !p.text && !p.url && !files;
    if (d.type === "content.generate") return !p.topic && !p.source.url && !p.source.text && !files && p.source.kind !== "note";
    if (d.type === "search.run") return !p.topic;
    return !p.title;
  }
  function fill(d, text, state, today) {
    const p = d.payload, link = urls(text)[0], body = String(text).trim(), wantsRole = !missing(d) && !d.role && C.needsRole(d.type, p) && roles(state.caps).length && p.labAsked == null && !(d.type === "content.generate" && (!p.formats.length || needsLink(d, state.caps.sources))) && !(d.type === "schedule.create" && d.sched && !(d.sched.dates && d.sched.start));
    if (wantsRole) { const r = roleByName(state.caps, text) || pullRole("роль " + body, state.caps).role; if (r) d.role = { id: r.id, name: r.name }; else d.roleAsked = cut(body, 40); return; }
    if (p.labAsked != null) { const name = trimTopic(body.replace(/^(в\s+)?лаборатори[июя]\s+/i, "")), hit = findLab(labs(state, d.role), name); delete p.labAsked; if (hit) { p.lab = hit.name; p.labId = hit.id; p.labRole = hit.role; } else if (labs(state).length) p.labAsked = name; else p.lab = name; return; }
    if (d.type === "content.generate" && !p.formats.length) { const n = norm(body); p.formats = FORMAT_RE.filter(([k, re]) => re.test(n) || (k === "Сценарий" && /сценари/.test(n))).map(([k]) => k); return; }
    if (d.type === "schedule.create") { if (!p.title) p.title = cut(cap(trimTopic(body)), C.MAX_TITLE); else applySchedule(d.sched, parseSchedule(body, today)); return; }
    if (d.type === "content.generate" && needsLink(d, state.caps.sources) && (p.topic || p.source.kind === "note")) { if (link) p.source = { kind: "url", url: link }; return; }
    if (d.type === "note.create" && C.needsRole(d.type, p)) { const x = material(text, p.space, null).payload; for (const k of Object.keys(x)) if (x[k] !== undefined) p[k] = x[k]; return; }
    if (d.type === "note.create") Object.assign(p, note(text, p.space).payload);
    else if (d.type === "content.generate") { if (link) p.source = { kind: "url", url: link }; p.topic = topicOf(noUrls(body)); }
    else if (d.type === "search.run") { p.topic = topicOf(noUrls(body)); if (link) p.url = link; }
    else p.title = cut(cap(trimTopic(body)), C.MAX_TITLE);
  }
  /** Полный текст того, на что человек скажет «да». short — для голоса. */
  function describe(d, caps, short) {
    const p = d.payload, q = (t) => `«${short ? cut(t, 160) : String(t).trim()}»`, out = [];
    const files = (d.attachments || []).map((f) => `${C.KINDS[f.kind]} «${f.name}»`);
    if (d.type === "note.create") out.push(C.needsRole(d.type, p) ? `Добавить: ${C.SPACES[p.space]}${p.title ? ", " + q(p.title) : ""}` : `Сохранить в блокнот, раздел «${C.SPACES[p.space]}»${p.text ? ": " + q(p.text) : ""}`,
      C.needsRole(d.type, p) && p.text && p.text !== p.title ? "Текст: " + q(p.text) : "", p.wikiSection || p.section ? "Раздел: " + (p.wikiSection || p.section) : "", p.tags ? "Теги: " + p.tags : "", p.url && !(p.text || "").includes(p.url) ? "Ссылка: " + p.url : "");
    else if (d.type === "record.role") out.push(`Отнести запись ${q(p.title || p.ref)} к роли «${d.role.name}»`);
    else if (d.type === "schedule.create") {
      const all = C.slots(p), days = [...new Set(all.map((x) => x.date))], n = days.length, wd = (x) => WD[at(x).getUTCDay()][1], rep = p.repeat || {}, many = short ? 2 : 12;
      const last = C.mins(p.time) + p.duration, till = rep.split ? rep.endTime : two(Math.floor(last / 60)) + ":" + two(last % 60), WN = ["по понедельникам", "по вторникам", "по средам", "по четвергам", "по пятницам", "по субботам", "по воскресеньям"];
      out.push(`${p.kind === "event" ? "Поставить в расписание" : "Открыть запись"}: ${q(p.title)}`);
      out.push(n === 1 ? `Дата: ${humanDay(days[0])}, ${wd(days[0])}` : `Повтор: ${(rep.weekdays || []).length === 7 ? "каждый день" : (rep.weekdays || []).map((x) => WN[x - 1]).join(", ")}, до ${humanDay(days[n - 1])}. ${cap(count(n, "день", "дня", "дней"))}: ${days.slice(0, many).map((x) => `${humanDay(x)} (${wd(x)})`).join(", ")}${n > many ? ` … ${humanDay(days[n - 1])}` : ""}`);
      out.push(`Время: с ${p.time} до ${till}${rep.split ? `, слоты по ${p.duration} мин` : ""}, местное (${p.timeZone})`, all.length > 1 ? `Всего слотов: ${all.length}` : "", p.seats === 0 ? "Мест: без ограничения" : p.seats > 1 ? "Мест: " + p.seats : "", p.location ? "Место: " + p.location : "", p.meetUrl ? "Ссылка на встречу: " + p.meetUrl : "", p.lab ? "Лаборатория: «" + p.lab + "»" : "", "Запись откроется для посетителей вашей витрины");
    } else if (d.type === "content.generate") {
      out.push(`Отправить на генерацию: ${p.formats.join(", ").toLowerCase()}${p.image ? " и изображение" : ""}`, p.topic ? "Тема: " + q(p.topic) : "");
      out.push(p.source.kind === "url" ? "Источник: " + p.source.url : p.source.kind === "note" ? "Источник: ваша заметка" : p.source.kind === "text" ? "Источник: ваш текст " + q(p.source.text) : p.source.kind === "files" ? "Источник: приложенные файлы" : "Источника нет, только тема");
      if (p.prompt) out.push("Пожелания: " + q(p.prompt));
    } else if (d.type === "search.run") out.push(`Запустить ${C.MODES[p.mode]}${p.topic ? ": " + q(p.topic) : ""}${p.mode === "search" ? ", " + C.FREQ[p.frequency] : ""}`, p.keywords ? "Ключевые слова: " + p.keywords : "", p.langs ? "Языки: " + p.langs : "", p.text ? "Выяснить: " + q(p.text) : "", p.context ? "Материал: ваша заметка" : "", p.url ? "Отправная ссылка: " + p.url : "");
    else if (d.type === "lab.create") out.push(`Создать лабораторию ${q(p.title)}, доступ только у вас`, p.description ? "Описание: " + q(p.description) : "");
    else if (d.type === "project.create") out.push(`Создать проект ${q(p.title)}`, p.direction ? "Направление: " + p.direction : "", p.client ? "Клиент: " + p.client : "", p.description ? "Описание: " + q(p.description) : "");
    else out.push(`Создать: ${C.DOCS[p.kind]} ${q(p.title)}${p.lab ? " в лаборатории «" + p.lab + "»" : ""}`, p.text ? "Текст: " + q(p.text) : "");
    if (files.length) out.push("Файлы: " + files.join(", "));
    if (d.target) out.push("Куда: " + (C.TARGETS[d.target] || d.target));
    if (roles(caps).length && d.type !== "record.role") out.push(d.role ? "Роль: " + d.role.name : "Роль не указана");
    if (d.type === "content.generate") out.push("Материал обработает внешний ИИ-сервис");
    if (d.type === "search.run") out.push("Запрос уйдёт во внешние поисковые сервисы");
    return out.filter(Boolean).map((x) => (/[.!?]»?$|https?:\/\/\S+$/.test(x) ? x : x + ".")).join(short ? " " : "\n");
  }

  // ---------- разговор ----------
  const fresh = (caps) => ({ caps: caps || null, tasks: [], pending: null, awaiting: null, asked: false });
  const who = (state, d) => (d && d.target && C.TARGETS[d.target]) || (state.caps && state.caps.receiver) || "сайт";
  const accepts = (state, type) => !!(state.caps && (state.caps.accepts || []).includes(type));
  // Пароли и номера карт в блокнот и в задачи не берём
  function secretIn(t) {
    if (/(парол[ьяе]|password|пин[\s-]?код|cvv|cvc)\s*(от\s+\S+\s*)?[:=—-]\s*\S+/i.test(t)) return true;
    return (String(t).match(/(?:\d[ -]?){13,19}/g) || []).some((x) => { const d = x.replace(/\D/g, ""); if (d.length < 13 || /^(\d)\1+$/.test(d)) return false; let s = 0; for (let i = 0; i < d.length; i++) { let c = +d[d.length - 1 - i]; if (i % 2) { c *= 2; if (c > 9) c -= 9; } s += c; } return s % 10 === 0; });
  }
  function checkFiles(caps, files) {
    const L = (caps && caps.limits) || {}; let total = 0;
    if (files.length > C.MAX_FILES) return "Не больше " + C.MAX_FILES + " файлов в одной задаче.";
    for (const f of files) {
      total += f.size;
      if (!(f.size > 0)) return `Файл «${f.name}» пустой.`;
      if (L.kinds && !L.kinds.includes(f.kind)) return `Сайт не принимает ${C.KINDS[f.kind]}: «${f.name}».`;
      if (L.maxFileBytes && f.size > L.maxFileBytes) return `Файл «${f.name}» больше ${C.mb(L.maxFileBytes)}: столько сайт не принимает. Загрузите его в кабинете и пришлите сюда ссылку.`;
    }
    if (L.maxTotalBytes && total > L.maxTotalBytes) return `Все файлы вместе больше ${C.mb(L.maxTotalBytes)}. Разделите на несколько заметок.`;
    return null;
  }

  /** Поставить черновик на подтверждение. Так же входит форма блокнота. */
  function propose(state, draft, ctx) {
    ctx = ctx || {}; const res = blank(); const d = draft; state.pending = null; state.awaiting = null; state.asked = false;
    if (ctx.files && ctx.files.length) d.attachments = ctx.files.slice();
    if (!accepts(state, d.type)) { res.answer = state.caps ? `${C.TYPES[d.type]}: этот сайт такие задачи пока не принимает. Ничего не отправлено.` : "Этот сайт пока не принимает задачи и записи в блокнот. Ничего не отправлено."; res.refused = true; return { state, handled: true, result: res }; }
    if (d.target && (state.caps.targets || []).length && !state.caps.targets.includes(d.target)) { res.answer = `«${C.TARGETS[d.target]}» здесь не подключён. Ничего не отправлено.`; res.refused = true; return { state, handled: true, result: res }; }
    const pay = d.payload;
    if (d.type === "note.create" && !(state.caps.spaces || ["idea", "concept"]).includes(pay.space)) { res.answer = `${C.SPACES[pay.space]}: этот сайт туда пока не принимает. Ничего не отправлено.`; res.refused = true; return { state, handled: true, result: res }; }
    if (d.type === "record.role" && !pay.ref) { res.answer = "Не знаю, какую запись отнести: вижу только заметки, сохранённые в этом разговоре. Остальные можно отнести к роли кнопкой на сайте."; res.refused = true; return { state, handled: true, result: res }; }
    if (d.type === "schedule.create" && pay.lab && !(state.caps.features || []).includes("schedule.lab")) { res.answer = "Поставить расписание внутрь лаборатории этот сайт пока не умеет. Повторите без лаборатории. Ничего не отправлено."; res.refused = true; return { state, handled: true, result: res }; }
    if (d.type === "note.create" && C.needsRole(d.type, pay) && !pay.title && (d.attachments || []).length) pay.title = d.attachments[0].name.replace(/\.[a-z0-9]{2,5}$/i, "");
    if (!d.role && !d.noRole && pay.labRole) { const r = roles(state.caps).find((x) => x.id === pay.labRole); if (r) d.role = { id: r.id, name: r.name }; }     // лаборатория уже принадлежит роли
    // «в Креаторе»: роль Creator из списка сайта; её нет — спросим. Текущую роль Эксперта не подставляем
    if (!d.role && !d.noRole && d.target === "creator") { const r = roles(state.caps).find(isCreator); if (r) d.role = { id: r.id, name: r.name }; }
    else if (!d.role && !d.noRole && d.type !== "record.role" && state.caps.role) { const r = roles(state.caps).find((x) => x.id === state.caps.role); if (r) d.role = { id: r.id, name: r.name }; }   // активная роль сайта — видна в подтверждении
    const ask1 = askFor(d, state); if (ask1) { d.roleAsked = null; state.awaiting = d; res.answer = ask1; return { state, handled: true, result: res }; }
    if (d.type === "schedule.create" && d.sched) { const why = schedulePayload(pay, d.sched, ctx.today || new Date().toISOString().slice(0, 10)); if (why) { res.answer = why + " Ничего не создаю."; res.refused = true; return { state, handled: true, result: res }; } }
    const p = d.payload, all = [p.text, p.title, p.topic, p.prompt, p.description, p.source && p.source.text].filter(Boolean).join("\n");
    const no = secretIn(all) ? "Похоже на пароль или номер карты. Такое я не записываю и никуда не передаю." : ctx.guard && ctx.guard(all) ? "О здоровье, деньгах и взглядах других людей я не записываю и задач с этим не ставлю." : checkFiles(state.caps, d.attachments || []) || (all.length > C.MAX_TEXT ? `Текст длиннее ${C.MAX_TEXT} знаков. Разделите на части или приложите файлом.` : null);
    if (no) { res.answer = no; res.refused = true; return { state, handled: true, result: res }; }
    if (p.source && p.source.kind === "topic" && (d.attachments || []).length) p.source = { kind: "files" };
    state.pending = d;
    const ask = d.roleAsked ? ` Роль «${d.roleAsked}» не нашёл.` : ""; d.roleAsked = null;
    res.preview = describe(d, state.caps) + (ask ? "\n" + ask.trim() : "") + "\nОтправить? Скажите «да» или «нет».";
    res.answer = res.preview; res.speech = describe(d, state.caps, true) + ask + " Отправить?"; res.pending = true;
    return { state, handled: true, result: res };
  }
  const blank = () => ({ intent: "task", answer: "", speech: "", preview: null, task: null, pending: false, list: null, notebook: false, refused: false });

  /** Одна реплика. handled: false — фраза не о задачах, её разбирает person-engine.js. */
  function respond(state, text, ctx) {
    state = state || fresh(null); ctx = ctx || {}; const res = blank(), c = clean(text), n = norm(text).trim();
    const say = (answer, x) => ({ state, handled: true, result: Object.assign(res, { answer }, x) });
    if (state.pending) {
      const d = state.pending;
      if (YES.test(c)) return send(state, ctx);
      if (NO.test(c) && c.split(" ").length <= 3 || HALT.test(n)) { state.pending = null; state.asked = false; return say("Хорошо, не отправляю."); }
      // правка перед отправкой: роль, раздел блокнота, адресат
      if (/^(без роли|роль не нужна)$/.test(c) && C.needsRole(d.type, d.payload)) return say("Без роли сайт примет только идею или концепт. Отправить как есть? Скажите «да» или «нет».", { pending: true });
      if (/^(без роли|роль не нужна)$/.test(c)) { d.role = null; d.noRole = true; return propose(state, d, ctx); }
      const r = roleByName(state.caps, text); if (r) { d.role = { id: r.id, name: r.name }; return propose(state, d, ctx); }
      if (/^(в )?(роли|роль) /.test(c)) return say(`Такой роли на сайте нет. Есть: ${roles(state.caps).map((x) => x.name).join(", ") || "роли не заданы"}. Отправить как есть? Скажите «да» или «нет».`, { pending: true });
      if (d.type === "note.create" && !C.needsRole(d.type, d.payload) && /^(в )?(раздел )?(идея|идеи|концепт|концепты)$/.test(c)) { d.payload.space = /концеп/.test(c) ? "concept" : "idea"; return propose(state, d, ctx); }
      const tg = c.match(/^(в )?(эксперт|эксперте|креатор|креаторе)$/); if (tg) { d.target = /креат/.test(c) ? "creator" : "expert"; return propose(state, d, ctx); }
      if (new RegExp("^" + YES_WORD + "(\\s|,|$)").test(c) || (NOT_SURE.test(c) && c.split(" ").length <= 5)) {
        if (state.asked) { state.pending = null; state.asked = false; return say("Не отправляю: ответ так и остался неоднозначным."); }
        state.asked = true; return say("Не понял, отправлять ли, поэтому пока не отправляю. Если отправить, скажите просто «да». Если нет, скажите «нет».", { pending: true });
      }
      state.pending = null; state.asked = false; res.dropped = true;                              // другая фраза: черновик не живёт дольше одной реплики
    }
    if (state.awaiting) {
      const d = state.awaiting; state.awaiting = null;
      if (HALT.test(n) || (NO.test(c) && c.split(" ").length <= 3)) return say("Хорошо, ничего не создаю.");
      const other = urls(text).length && !noUrls(text) ? null : detect(text, state, ctx.today);   // одна ссылка — это ответ на вопрос
      if (!other && !/\?$/.test(n)) { const pr = d.type === "note.create" ? { text } : pullRole(text, state.caps); if (/^(без роли|роль не нужна)$/.test(clean(text)) && C.needsRole(d.type, d.payload)) { state.awaiting = d; return say("Без роли сайт примет только идею или концепт. Назовите роль или скажите «стоп»."); } if (pr.role) d.role = pr.role; if (!pr.role || pr.text) fill(d, pr.text, state, ctx.today || new Date().toISOString().slice(0, 10)); return propose(state, d, ctx); }
      if (!other) { res.dropped = true; return { state, handled: false, result: res }; }
    }
    const found = detect(text, state, ctx.today);
    if (!found) return { state, handled: false, result: res };
    if (found.kind === "task") return withDropped(propose(state, found.draft, ctx), res.dropped);
    if (found.kind === "list") { if (!state.caps) return { state, handled: false, result: res }; res.list = state.tasks.slice().reverse(); return say(listText(state)); }
    if (found.kind === "publish") { if (!state.caps) return { state, handled: false, result: res }; return say("Публикацию я не запускаю: готовый материал вы смотрите и утверждаете в кабинете. Могу подготовить текст, например «Сделай пост о …»."); }
    if (found.kind === "notebook") return state.caps ? say("Блокнот открыт: напишите мысль, вставьте ссылку или добавьте фото, аудио, видео, голос.", { notebook: true }) : say("Этот сайт пока не принимает записи в блокнот.");
    return say("Такую задачу поставить не могу. Умею: заметку в блокнот, материал в Базу знаний или библиотеку, генерацию текста, поиск, сбор контекста, исследование, лабораторию, проект, документ, расписание, роль для записи.");
  }
  const withDropped = (r, d) => { r.result.dropped = !!d; return r; };

  function send(state, ctx) {
    const d = state.pending, res = blank(), at = ctx.now || new Date().toISOString();
    state.pending = null; state.asked = false;
    const p = JSON.parse(JSON.stringify(d.payload)); delete p.labRole;                                               // убирает undefined
    if (d.request && d.type !== "note.create") p.request = String(d.request).slice(0, C.MAX_TEXT);
    const task = { schema: C.TASK, id: ctx.newId ? ctx.newId() : newId(at), type: d.type, createdAt: at, from: { module: ctx.module || "companion-person", person: ctx.person || "" },
      target: d.target || null, role: d.role || null, confirmed: { at, by: ctx.via || "text", text: describe(d, state.caps) }, payload: p };
    if ((d.attachments || []).length) task.attachments = d.attachments.map((f) => ({ id: f.id, kind: f.kind, name: f.name, mime: f.mime, size: f.size }));
    if (d.retryOf) task.retryOf = d.retryOf;
    const bad = C.validateTask(task);
    if (bad.length) { res.answer = "Не получилось составить задачу: " + bad.join("; ") + ". Ничего не отправлено."; res.refused = true; return { state, handled: true, result: res }; }
    state.tasks.push({ id: task.id, type: task.type, title: C.titleOf(task), createdAt: at, status: "sent", updatedAt: null, task });
    if (state.tasks.length > 50) state.tasks.shift();
    res.task = task; res.answer = `Передаю: ${who(state, d)}. Ответ появится здесь.`; res.speech = "Передаю.";
    return { state, handled: true, result: res };
  }
  function newId(at) {
    const b = new Uint8Array(8), g = typeof crypto !== "undefined" && crypto.getRandomValues ? crypto : null;
    if (g) g.getRandomValues(b); else for (let i = 0; i < 8; i++) b[i] = Math.floor(Math.random() * 256);
    return "CT-" + at.slice(0, 10).replace(/-/g, "") + "-" + Array.from(b, (x) => ("0" + x.toString(16)).slice(-2)).join("");
  }

  // ---------- ответы сайта ----------
  /** Возможности сайта: { receiver, targets, accepts, limits, roles, role, tasks }. tasks — недавние задачи человека для списка. */
  function setCapabilities(state, caps) {
    state = state || fresh(null);
    const ok = caps && Array.isArray(caps.accepts);
    state.caps = ok ? { receiver: String(caps.receiver || "сайт").slice(0, 60), targets: (caps.targets || []).filter((t) => C.TARGETS[t]), accepts: caps.accepts.filter((t) => Object.prototype.hasOwnProperty.call(C.TYPES, t)), limits: caps.limits || {}, roles: roles(caps).slice(0, 10).map((r) => ({ id: String(r.id), name: String(r.name).slice(0, 60) })), role: caps.role || null, labs: (Array.isArray(caps.labs) ? caps.labs : []).filter((l) => l && l.id && l.name).slice(0, 200).map((l) => ({ id: String(l.id), name: String(l.name).slice(0, 120), role: l.role ? String(l.role) : undefined })), spaces: Array.isArray(caps.spaces) ? caps.spaces.filter((x) => Object.prototype.hasOwnProperty.call(C.SPACES, x)) : ["idea", "concept"], sources: Array.isArray(caps.sources) ? caps.sources : null, features: Array.isArray(caps.features) ? caps.features : [] } : null;
    if (!state.caps) { state.pending = null; state.awaiting = null; }
    for (const t of ok && Array.isArray(caps.tasks) ? caps.tasks : []) {
      if (!t || !t.id || !C.TYPES[t.type] || !t.result || C.validateResult(t.result).length || state.tasks.some((x) => x.id === t.id)) continue;
      const row = { id: t.id, type: t.type, title: String(t.title || "").slice(0, 80), createdAt: t.createdAt || "", status: "sent", updatedAt: null, task: null };
      state.tasks.push(row); put(row, t.result);
    }
    state.tasks.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    return state;
  }
  function put(row, r) { row.status = r.status; row.updatedAt = r.updatedAt; row.silent = false; row.result = C.result(r.id, r.status, r, r.updatedAt); }
  /** Ответ приёмника о задаче → { ok, changed, row, text }. Чужие, старые и повторные ответы ничего не меняют. */
  function applyResult(state, r) {
    const bad = C.validateResult(r); if (bad.length) return { ok: false, changed: false, why: bad.join("; ") };
    const row = state.tasks.find((t) => t.id === r.id); if (!row) return { ok: false, changed: false, why: "такой задачи здесь нет" };
    const same = row.status === r.status, late = row.updatedAt && Date.parse(r.updatedAt) < Date.parse(row.updatedAt);
    if (late || (same && JSON.stringify(row.result.links || []) === JSON.stringify(r.links || []) && (row.result.message || "") === (r.message || "")) || (!same && row.status !== "sent" && !C.canMove(row.status, r.status))) return { ok: true, changed: false, row };
    put(row, r); return { ok: true, changed: true, row, text: rowText(row) };
  }
  const VERB = { "note.create": "Сохранено в блокнот", "content.generate": "Материал готов", "search.run": "Поиск закончен", "lab.create": "Лаборатория создана", "project.create": "Проект создан", "document.create": "Документ создан", "schedule.create": "Расписание создано", "record.role": "Запись отнесена к роли" };
  // Что сделать человеку, если причина отказа сама этого не говорит
  const HINT = { source_required: "Сайт пока готовит материалы только по ссылке. Скажите, например: «Сделай пост по https://…».", role_unknown: "Повторите команду и назовите роль: «… в роли …».", limit: "Попробуйте позже." };
  function rowText(row) {
    const r = row.result, name = row.title ? ` «${row.title}»` : "", end = (s) => (/[.!?…]$/.test(s) ? s : s + ".");
    const done = row.type === "note.create" && row.task && C.needsRole(row.type, row.task.payload) ? "Добавлено: " + C.SPACES[row.task.payload.space] : VERB[row.type];
    if (row.status === "done") return end(done + (name ? ":" + name : "")) + (r.message ? " " + end(r.message) : "");
    if (row.status === "failed") return end(`Не получилось: ${C.TYPES[row.type].toLowerCase()}${name}`) + " Причина: " + end(r.error.message);
    if (row.status === "rejected") return end(`Не принято: ${C.TYPES[row.type].toLowerCase()}${name}`) + " Причина: " + end(r.error.message) + (HINT[r.error.code] ? " " + HINT[r.error.code] : "");
    return end(`${row.status === "running" ? "В работе" : "Принято"}: ${C.TYPES[row.type].toLowerCase()}${name}`) + (r && r.message ? " " + end(r.message) : "");
  }
  const statusText = (row) => (row.status === "sent" ? (row.silent ? "нет ответа сайта" : "отправлено") : C.STATUS[row.status]);
  function listText(state) {
    if (!state.tasks.length) return "Задач пока нет.";
    const open = state.tasks.filter((t) => !C.FINAL.includes(t.status)).length;
    return `Задач: ${state.tasks.length}, ждут результата: ${open}.\n` + state.tasks.slice(-10).reverse().map((t) => `${C.TYPES[t.type]}${t.title ? " «" + t.title + "»" : ""}: ${statusText(t)}`).join("\n");
  }
  const openIds = (state) => state.tasks.filter((t) => !C.FINAL.includes(t.status)).map((t) => t.id).slice(-20);   // приёмник отвечает не больше чем о 20 за раз
  /** Сайт молчит: честно сказать, что неизвестно, принята ли задача. */
  function silence(state, id) { const row = state.tasks.find((t) => t.id === id); if (!row || row.status !== "sent") return null; row.silent = true; return `Сайт не ответил, и я не знаю, принята ли задача${row.title ? " «" + row.title + "»" : ""}. Повторить можно безопасно: номер тот же, дважды она не выполнится.`; }
  /** Повтор: без ответа — та же задача с тем же номером; после ошибки — новая задача, снова через «да». */
  function retry(state, id, ctx) {
    const row = state.tasks.find((t) => t.id === id); if (!row || !row.task) return null;
    if (row.status === "sent") { row.silent = false; const res = blank(); res.task = row.task; res.answer = "Отправляю ту же задачу ещё раз."; return { state, handled: true, result: res }; }
    if (row.status !== "failed" && row.status !== "rejected") return null;
    const t = row.task; return propose(state, { type: t.type, target: t.target, role: t.role, noRole: !t.role, payload: JSON.parse(JSON.stringify(t.payload)), attachments: t.attachments, request: t.payload.request || null, retryOf: id }, ctx);
  }
  function chips(state) {
    if (!state) return null;
    if (state.pending) return ["да", "нет"].concat(state.pending.role || state.pending.type === "record.role" ? [] : roles(state.caps).map((r) => r.name), state.pending.type === "note.create" && !C.needsRole("note.create", state.pending.payload) ? [state.pending.payload.space === "idea" ? "в концепты" : "в идеи"] : []);
    if (state.awaiting && state.awaiting.payload.labAsked != null) return labs(state, state.awaiting.role).slice(0, 6).map((l) => l.name).concat("стоп");
    if (state.awaiting && !state.awaiting.role && askFor(state.awaiting, state) && /роли/.test(askFor(state.awaiting, state))) return roles(state.caps).map((r) => r.name).concat("стоп");
    if (state.awaiting && state.awaiting.type === "content.generate" && !state.awaiting.payload.formats.length) return ["пост", "статья", "саммари", "стоп"];
    return state.awaiting ? ["стоп"] : null;
  }
  return { fresh, respond, propose, detect, describe, setCapabilities, applyResult, openIds, silence, retry, chips, statusText, rowText, checkFiles, secretIn, urls, parseSchedule, applySchedule };
});
