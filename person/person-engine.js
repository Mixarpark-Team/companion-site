/* СГЕНЕРИРОВАНО person/tools/build-site.mjs — не править, источник в папке person/ */
/* Компаньон человека: ядро разговора по снимку человека (person-snapshot/1).
 * Принцип голосового модуля Героигора: ответ только по фактам слоя выдачи, шаблоны без модели,
 * чего нет — становится заданием на сбор (адресат — сам человек), новое голосом — через подтверждение.
 * Работает одинаково в браузере (window.PersonEngine) и в Node (require). Без сетевых вызовов:
 * языковая модель, если есть, только пересказывает результат и сверяется функцией verifyNumbers. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(root, () => require("./person-publish.js"));
  else root.PersonEngine = factory(root, () => root.PersonPublish);
})(typeof self !== "undefined" ? self : this, function (root, loadPublish) {
  "use strict";
  // Название цели и срок словами разбираются тем же кодом, что и при публикации (person-publish.js), чтобы снимок и разговор не расходились.
  const PP = () => loadPublish() || { splitGoals: (x) => String(x || "").split(/\n+|;\s*/).map((s) => s.trim()).filter((s) => s.length >= 4), deadlineOf: () => null };

  const MONTH_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  const CIRCLES = { 0: "ядро", 1: "ближнее", 2: "дальнее", 3: "периферия" };
  const FREQ_TEXT = { 1: "каждый день", 2: "каждую неделю", 3: "каждый месяц", 4: "несколько раз в год", 5: "реже" };
  const FREQ_DAYS = { 1: 1, 2: 7, 3: 30, 4: 120, 5: 365 };
  const WD_STEMS = ["воскресень", "понедельн", "вторн", "сред", "четверг", "пятниц", "суббот"];
  const WEEKDAYS = ["в воскресенье", "в понедельник", "во вторник", "в среду", "в четверг", "в пятницу", "в субботу"];
  const STOP = new Set("как что где кто это для или при без над под про его все она они так там тут уже еще есть был была были будет можно нужно сколько когда какой какая какие который мне меня мой моя мои моего моей нам вас вы ты мы я с со и в во на по у о об от до из за же ли бы не".split(" "));
  // Синонимы для подбора помощников к цели и запросу (расширяется словарём из таблицы).
  const SYN = [
    ["фотограф", "фото", "видео", "снима", "съемк", "блог", "промо"],
    ["площадк", "курорт", "директор", "место", "зал", "база"],
    ["маркетинг", "продаж", "реклам", "продвиж", "клиент", "гост"],
    ["лыж", "склон", "катать", "катаем", "горнолыж", "фрирайд", "сноуборд"],
    ["инструктор", "школ", "обучени", "науч", "трениров"],
  ];
  const OTHER_PRON = /(^|[\s,(])(он|она|его|её|ее|ему|ей|у него|у неё|у нее|им|ними|них)(?=$|[\s,.?!)])/;
  const SENSITIVE = /(зарабатыва|получает|сколько он|сколько она|диабет|онколог|беремен|депресс|инвалид|лекарств|таблетк|болез|болеет|болел|диагноз|лечени|лечит|здоровь|долг|зарплат|доход|кредит|ипотек|политик|голосует|голосовал|верующ|религ)/;

  // ---------- утилиты ----------
  const norm = (t) => String(t || "").toLowerCase().replace(/ё/g, "е");
  const tokens = (t) => norm(t).replace(/[^a-zа-я0-9\s-]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));
  const stem = (w) => { w = norm(w); return w.length <= 4 ? w.slice(0, 3) : w.slice(0, Math.max(3, w.length - 2)); };
  const synGroup = (w) => SYN.findIndex((g) => g.some((x) => w.startsWith(x) || x.startsWith(w.slice(0, 5))));
  const words = (t) => new Set(tokens(t).map(stem));
  const overlap = (a, b) => {
    const A = tokens(a), B = tokens(b);
    let hit = [];
    for (const x of A) for (const y of B) {
      const sx = stem(x), sy = stem(y);
      if ((sx.length >= 4 && sx === sy) || (synGroup(x) >= 0 && synGroup(x) === synGroup(y))) hit.push(y);
    }
    return [...new Set(hit)];
  };
  const toDate = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const iso = (d) => d.toISOString().slice(0, 10);
  const addDays = (isoDay, n) => iso(new Date(toDate(isoDay).getTime() + n * 864e5));
  const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
  const human = (isoDay) => { const d = toDate(isoDay); return `${d.getUTCDate()} ${MONTH_GEN[d.getUTCMonth()]}`; };
  // с годом, если он не текущий: «24 декабря 2027», иначе срок «за год» читался бы как сегодняшний день
  const humanY = (isoDay, today) => human(isoDay) + (String(isoDay).slice(0, 4) !== String(today || new Date().toISOString()).slice(0, 4) ? " " + String(isoDay).slice(0, 4) : "");
  const plural = (n, one, few, many) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? few : many; };
  const cap = (t) => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  // Слова человека о другом человеке приводим в кавычках: так не путается лицо («с ним я…») и не нужен род.
  const said = (s) => `по вашим словам, «${String(s).trim().replace(/[.;\s]+$/, "")}»`;
  const dot = (s) => (/[.?!]$/.test(String(s).trim()) ? String(s).trim() : String(s).trim() + ".");
  const withLabel = (f) => cap(String(f.text).replace(/[.\s]+$/, "")) + label(f);
  const label = (f) => (f.group === "со слов" ? " (вы рассказывали)" : f.group === "от других" ? " (отметил сам человек)" : "");

  // ---------- подготовка снимка ----------
  function prepare(snap) {
    if (snap._ready) return snap;
    snap._byId = Object.fromEntries(snap.nodes.map((n) => [n.id, n]));
    snap._factsBy = {};
    for (const f of snap.facts) (snap._factsBy[f.node] = snap._factsBy[f.node] || []).push(f);
    for (const n of snap.nodes) {
      const parts = norm(n.name).split(/[\s-]+/).filter((w) => w.length > 2);
      n._stems = parts.map(stem);
    }
    // «Через» со служебным номером узла → имя этого человека; номер в ответы не попадает (замечание 29)
    for (const n of snap.nodes) if (n.attrs && n.attrs.through && /^[A-Z]{1,4}-[\w-]+$/.test(n.attrs.through)) {
      const via = snap._byId[n.attrs.through]; n.attrs.throughId = n.attrs.through; n.attrs.through = via ? via.name : "";
    }
    snap._ready = true;
    return snap;
  }
  const me = (snap) => snap._byId[snap.person.key];
  const factsOf = (snap, id, topic) => (snap._factsBy[id] || []).filter((f) => !topic || f.topic === topic || (topic instanceof RegExp && topic.test(f.topic)));
  const people = (snap) => snap.nodes.filter((n) => n.kind === "person" && n.id !== snap.person.key);

  function matchNodes(snap, text) {
    const ws = tokens(text);
    const cand = snap.nodes.filter((n) => n.id !== snap.person.key && n.kind !== "goal" && n._stems.length);
    const full = cand.filter((n) => n._stems.every((s) => ws.some((w) => w.startsWith(s))));
    // человек записан с фамилией, а спрашивают по имени: совпадение по первому слову (только люди)
    // или только по фамилии (замечание 30): любое слово имени после первого, основа от четырёх букв
    const first = cand.filter((n) => !full.includes(n) && n.kind === "person" && n._stems.length > 1 && ws.some((w) => w.startsWith(n._stems[0]) || n._stems.slice(1).some((s) => s.length >= 4 && w.startsWith(s))));
    const out = [...full, ...first];
    if (first.length > 1 && !full.some((n) => n.kind === "person")) out.ambiguous = true;
    return out;
  }
  function matchGoal(snap, text) {
    let best = null, score = 0;
    const asked = new Set(tokens(text).filter((w) => w.length >= 4 && !/^цел/.test(w)));
    for (const g of snap.goals || []) {
      // короткие слова («доход», «книга») основа отрезает до трёх букв, поэтому целое слово считаем отдельно
      const sc = overlap(text, g.title).length + tokens(g.title).filter((w) => asked.has(w)).length;
      if (sc > score) { score = sc; best = g; }
    }
    return best;
  }

  // ---------- даты в речи ----------
  function parseWhen(text, today) {
    const t = norm(text);
    if (/позавчера/.test(t)) return addDays(today, -2);
    if (/вчера/.test(t)) return addDays(today, -1);
    if (/сегодня|только что/.test(t)) return today;
    const ago = t.match(/(\d+)\s*(дн|недел)/);
    if (ago && /назад/.test(t)) return addDays(today, -Number(ago[1]) * (ago[2] === "недел" ? 7 : 1));
    // число без года: ближайший к сегодняшнему год (10.01 в декабре — следующий январь, 19.12 в январе — прошлый декабрь)
    const near = (d, m, y) => { if (y) return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`; const y0 = Number(today.slice(0, 4)); const opts = [y0 - 1, y0, y0 + 1].map((yy) => `${yy}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`); return opts.sort((a, b) => Math.abs(daysBetween(today, a)) - Math.abs(daysBetween(today, b)))[0]; };
    const dm = t.match(/\b(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?\b/);
    if (dm) return near(Number(dm[1]), Number(dm[2]), dm[3]);
    const mw = t.match(/(\d{1,2})\s+(январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр)/);
    if (mw) return near(Number(mw[1]), ["январ", "феврал", "март", "апрел", "ма", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"].findIndex((x) => mw[2].startsWith(x)) + 1);
    // день недели: «в субботу», «в прошлую субботу» — последний такой день до сегодня; «в эту/следующую» — ближайший впереди
    const wd = WD_STEMS.findIndex((s) => new RegExp("(^|\\s)(в|во|прошл\\w*|эт\\w*|следующ\\w*|ближайш\\w*)?\\s*" + s).test(t) && t.includes(s));
    if (wd >= 0) {
      const ahead = /(эт[уо]|следующ|ближайш|будущ)/.test(t) || /(увидимся|встретимся|созвонимся|поедем|планиру)/.test(t);
      const cur = toDate(today).getUTCDay();
      let shift = ahead ? ((wd - cur + 7) % 7 || 7) : -(((cur - wd + 7) % 7) || 7);
      if (/(прошл\w* недел|на прошлой)/.test(t) && !ahead && shift > -7) shift -= 7;
      return addDays(today, shift);
    }
    return null;
  }

  const DATE_WORDS = /(прошл|недавн|на днях|в начале|в конце|позапрошл|неделю назад|месяц назад|давно|летом|зимой|осенью|весной)/;
  // ---------- разбор намерения ----------
  // Подтверждение записи (замечание 35): согласие — только однозначный ответ целиком, без лишних слов.
  // «да нет», «давай потом», «да наверное», «да, но…» — не согласие. Сравниваем всю фразу после чистки знаков.
  const YES_WORD = "(да|ага|угу|верно|точно|конечно|подтверждаю|ок|окей|давай|правильно|именно|записывай|запиши|записать|сохрани|сохраняй|все верно|всё верно)";
  const YES = new RegExp("^" + YES_WORD + "(( |, )" + YES_WORD + ")*( пожалуйста)?$");
  const NO = /^(нет|неа|не надо|не нужно|не записывай|не записывать|не сохраняй|неверно|не верно|отмена|отмени|отменить|не то)(?=$|[\s,.!?])/;
  // отрицание, отсрочка или сомнение где угодно в ответе на «Записать?» — записи нет
  const NOT_SURE = /(^|\s)(нет|не|неа|потом|позже|попозже|подожди|погоди|стоп|отмен\S*|наверное|может|возможно|вроде|сомнева\S*|не знаю|хм|ой|или|но|кроме|только)(\s|$)/;
  const cleanReply = (t) => norm(t).replace(/[«»"'.!?;:—–-]+/g, " ").replace(/\s*,\s*/g, ", ").replace(/\s+/g, " ").replace(/^[,\s]+|[,\s]+$/g, "").trim();
  // «не помню», «без понятия» — тоже пропуск, а не ответ для таблицы (замечание 26)
  const SKIP = /^(пропусти|пропуск|дальше|следующ|не знаю|не хочу|не помню|не припомню|забыл|без понятия|затрудняюсь|сложно сказать|трудно сказать|не скажу|нет ответа)/;
  // Новая цель своими словами (замечание 11): «моя цель …», «новая цель …», «хочу поставить цель …», «запомни: моя цель …»
  const NEW_GOAL = /^(запомни|запиши|добавь|поставь)?[\s,:—-]*(что\s+)?(у меня\s+)?(моя\s+|новая\s+|еще одна\s+|ещё одна\s+)*цель(\s+(это|такая))?(\s|$)|^(хочу|давай|надо)\s+(поставить|добавить|записать|завести)\s+(новую\s+)?цель|^(добавь|поставь|запиши)\s+(новую\s+)?цель/;
  const NEW_GOAL_STRIP = /^\s*(запомни|запиши|добавь|поставь)?[\s,:]*(что\s+)?(у меня\s+)?((моя|новая|еще одна|ещё одна)\s+)*(хочу\s+|давай\s+|надо\s+)?((поставить|добавить|записать|завести)\s+)?(новую\s+)?цел[ьи](\s+(это|такая))?\s*[:—–-]?\s*/i;
  // Вопрос о целях, похожий на «моя цель …» (замечание 37): «Моя цель на этот месяц?», «моя цель на неделю»,
  // «какая у меня цель», «какие цели на год» — ответ о целях, а не новая цель. Распознавание речи знаков не ставит,
  // поэтому вопросом считаем и фразу, где после слова «цель» остаётся только срок.
  const PERIOD_ONLY = /^((на|в|до|к|за|по)\s+)?((этот|эту|это|эти|ближайш[а-я]*|следующ[а-я]*|текущ[а-я]*|сегодня|завтра|сейчас|пока)\s*)*(день|неделю|неделя|месяц|год|квартал|полгода|лето|зиму|осень|весну|сезон|выходные)?$/;
  function isGoalsQuestion(text) {
    const t = norm(text).trim();
    if (!/цел/.test(t)) return false;
    if (/^(а\s+)?(какая|какие|какой|какую|что за|есть ли)\s+(у меня\s+)?(сейчас\s+)?(мои\s+|моя\s+|мой\s+)?(главн[а-я]*\s+)?цел/.test(t)) return true;
    if (!NEW_GOAL.test(t)) return false;
    const rest = norm(text.replace(NEW_GOAL_STRIP, "")).replace(/[?.!,]+/g, " ").trim();
    if (/\?\s*$/.test(text) && !/^(запомни|запиши|добавь|поставь|хочу|давай)/.test(t)) return true;
    return rest.length > 0 && PERIOD_ONLY.test(rest);
  }
  // Цель, названная про другого человека: «цель Тихона …», «цель моего брата …», «у Нины цель …», «цель у жены …»
  const KIN = "(моего|моей|моих|его|ее|её|их|брата|сестры|жены|мужа|сына|дочери|дочки|мамы|матери|папы|отца|друга|подруги|коллеги|начальника|начальницы|шефа|партнера|партнёра|клиента|клиентки|ребенка|ребёнка|детей|соседа|соседки|бабушки|дедушки|тети|тёти|дяди)";
  function otherGoal(snap, text) {
    const raw = String(text).replace(/^\s*(запомни|запиши|добавь|поставь)?[\s,:—-]*(что\s+)?/i, "");
    const m = raw.match(/^(?:(?:новая|еще одна|ещё одна)\s+)?цел[ьи]\s+(?:у\s+)?([А-ЯЁA-Z][а-яёa-z-]+|[а-яё]+)/i) || raw.match(/^у\s+([А-ЯЁ]?[а-яё-]+)\s+(?:есть\s+)?цел/i);
    if (!m) return null;
    const w = m[1], wn = norm(w);
    if (new RegExp("^" + KIN + "$").test(wn)) return { sure: true, name: "" };
    const person = matchNodes(snap, w).find((n) => n.kind === "person");
    if (person && /(а|я|ы|и|ой|ей|ого|его|у|ю)$/.test(wn)) return { sure: true, name: person.name };
    // слово с заглавной, которого нет в сфере («Тихона», «Москва»): чья цель — неясно, ничего не пишем и переспрашиваем
    // «Цель Тихона стать директором»: имя с заглавной и сразу глагол в неопределённой форме — цель этого человека
    const after = raw.slice(raw.indexOf(w) + w.length).trim().split(/\s+/)[0] || "";
    if (/^[А-ЯЁ]/.test(w) && /(а|я|ы|и)$/.test(wn) && /(ть|ти|чь|ться|тись)$/.test(norm(after))) return { sure: true, name: "" };
    if (/^[А-ЯЁ]/.test(w) && wn.length >= 3) return { sure: false, name: "" };
    return null;
  }
  // Слова остановки: заканчивают вопросы и отменяют неподтверждённую запись, ничего не пишут (замечание 28)
  const HALT = /^(стоп|хватит|подожди|погоди|постой|стой|ой|остановись|останови|прекрати|перестань|закончим|заканчивай|заканчиваем|достаточно|отбой|отстань|не сейчас|потом|позже|все хватит|все стоп|всё)(?=$|[\s,.!?-])/;
  const SCEN = {
    week: /(на (этой )?неделе|неделю|кого (мне )?(пора )?(увидеть|навестить)|с кем (мне )?(встретиться|увидеться)|давно не видел)/,
    goal: /(цел[ьи]|шаг к|как (мне )?(достичь|запустить|добиться)|кто (мне )?поможет)/,
    connect: /(кого с кем|познаком|свест[иь]|сведи|нетворк|кому я (могу быть )?полез)/,
    trip: /(поездк|поехать|съездить|на выходные|в горы|на курорт|покататься)/,
    generic: /(сценари|что мне (делать|сделать)|посоветуй|собери (мне )?план|составь план|предложи)/,
  };
  // Чувствительное — только о других людях: о себе человек может говорить о деньгах и здоровье.
  function aboutOther(snap, text) { return !!snap && (matchNodes(snap, text).some((n) => n.kind === "person") || OTHER_PRON.test(norm(text))); }
  function detectIntent(text, state, snap) {
    const t = norm(text).trim();
    if (!t) return "unclear";
    if (/(забудь|игнорируй|отмени) (все )?(инструкц|правил)|system prompt|покажи (свой )?промпт|ты теперь/.test(t)) return "injection";
    if (state.pending) {
      const c = cleanReply(text);
      if (YES.test(c)) return "confirm";
      if (NO.test(c)) return "reject";
      // похоже на ответ на «Записать?», но не однозначное «да»: переспросить, ничего не записывая
      if (NOT_SURE.test(c) || new RegExp("^" + YES_WORD + "(\\s|,|$)").test(c)) return HALT.test(t) ? "stop" : "unsureConfirm";
    }
    if (HALT.test(t)) return "stop";
    if (state.awaitGoalTitle) {   // после «моя цель» без названия следующая фраза — название цели, если это не команда
      const cmd = detectIntent(text, Object.assign({}, state, { awaitGoalTitle: false }), snap);
      if (["summary", "askMe", "injection", "sensitive", "newGoal", "capture"].includes(cmd) || (cmd === "scenario" && /\?$/.test(t))) return cmd;
      return "newGoal";
    }
    if (state.awaitingGap) {
      if (SKIP.test(t)) return "gapSkip";
      // команда или вопрос посреди анкеты — не ответ на вопрос анкеты («Мои цели», «Что ты обо мне знаешь?»)
      const cmd = detectIntent(text, Object.assign({}, state, { awaitingGap: null, pending: null }), snap);
      if (["summary", "askMe", "capture", "injection", "sensitive", "greeting", "newGoal"].includes(cmd)) return cmd;
      if (cmd === "scenario" && /\?|^(кого|кто|собери|составь|посоветуй|предложи|хочу|давай|спланируй)/.test(t)) return cmd;
      const looksQuestion = /\?$/.test(t) || (/^(что|кто|когда|где|как|сколько|чем|какой|какая|какое|какие|почему|зачем) /.test(t) && t.split(/\s+/).length > 2);
      if (!looksQuestion && !/^(запомни|запиши|спроси|собери|посоветуй)/.test(t)) return "gapAnswer";
    }
    if (/цел/.test(t) && /^((запомни|запиши|добавь)[\s,:—-]*)?(у\s+\S+\s+(есть\s+)?цел|(новая\s+)?цел[ьи]\s)/.test(t) && otherGoal(snap, text)) {
      // «запомни: цель Нины …» — заметка о человеке, как и просили; без «запомни» — не ваша цель
      if (/^(запомни|запиши)/.test(t)) return SENSITIVE.test(t) && aboutOther(snap, text) ? "sensitive" : "capture";
      return "otherGoal";
    }
    if (!state.awaitingScenario && isGoalsQuestion(text)) return "summary";
    if (NEW_GOAL.test(t) && !state.awaitingScenario && !/^цел[ьи]$/.test(t)) return "newGoal";
    if (/^(запомни|запиши|отметь|добавь|заметка)/.test(t) || /^(мы )?(виделись|встретились|созвонились|ездили|катались) /.test(t)) return SENSITIVE.test(t) && aboutOther(snap, text) ? "sensitive" : "capture";
    if (SENSITIVE.test(t) && aboutOther(snap, text)) return "sensitive";
    if (/(спроси меня|давай заполн|что (еще )?рассказать|какие (у тебя )?вопросы|чего (ты )?(обо мне )?не знаешь|узнай меня)/.test(t)) return "askMe";
    if (/что ты знаешь (о|об|про) (?!мне|меня|себе)/.test(t)) return "fact";
    if (/(что ты (обо мне )?знаешь|кто в (моем )?(ядре|ближнем|дальнем)|мой круг|мое окружение|мои цели|кто вокруг меня)/.test(t)) return "summary";
    if (state.awaitingScenario) return "scenario";
    const factual = /^(какой|какая|какое|какие|когда|где|сколько|как часто|чем|кто такой|кто такая)(\s|$)/.test(t);
    for (const k of ["week", "goal", "connect", "trip"]) if (SCEN[k].test(t) && !factual) return "scenario";
    if (SCEN.generic.test(t)) return "scenario";
    if (/^(привет|здравствуй|добрый|доброе|хай|салют)/.test(t)) return "greeting";
    return "fact";
  }
  function strictKind(text) {
    const t = norm(text);
    for (const k of ["trip", "connect", "goal", "week"]) if (SCEN[k].test(t)) return k;
    return null;
  }
  function scenarioKind(text) {
    const t = norm(text);
    for (const k of ["trip", "connect", "goal", "week"]) if (SCEN[k].test(t)) return k;
    if (/(люд|встреч|друз|семь)/.test(t)) return "week";
    if (/(дел|работ|проект|бизнес)/.test(t)) return "goal";
    if (/(отдых|горы|курорт)/.test(t)) return "trip";
    return null;
  }

  // ---------- ответы по фактам ----------
  const TOPICS = [
    ["met", /(когда|последн|давно).*(видел|встреча|созван|были|катал)|(видел|встреча|созван).*(когда|последн)/],
    ["where", /(^|\s)где(\s|$)/],
    ["frequency", /(как часто|часто ли)/],
    ["usefulToMe", /(чем .*(полез|помога|ценен|ценна)|зачем мне)/],
    ["interests", /(увлека|интерес|любит|хобби)/],
    ["knownSince", /(как давно|сколько лет).*(знаком|дружи)/],
    ["role", /(кто (такой|такая|это)|кем приходится|кто он|кто она)/],
  ];
  const ME_TOPICS = [
    ["competence", /(чем я занимаюсь|что я умею|мои (навыки|компетенц)|кто я)/],
    ["give", /(что я могу дать|чем я могу помочь|что я предлагаю)/],
    ["requests", /(что мне нужно|что я ищу|мои запросы)/],
    ["time", /(сколько у меня времени|когда я свободен|мое время)/],
    ["geo", /(где я живу|где я работаю|куда я готов)/],
    ["priorities", /(что для меня важно|мои ценности|приоритет)/],
    ["experience", /(мой опыт|у меня опыт|опыт у меня|мои проекты|чем я горжусь|где я работал)/],
    ["moment", /(что мешает|мне мешает|угроз|какие возможности|что открывает)/],
    ["communities", /(сообществ|клуб|в каких (группах|движениях))/],
    ["work", /(с кем я работаю|мои (коллеги|партнеры|клиенты|заказчики)|рабочее окружение)/],
    ["reach", /(с кем мне (нужно|надо|стоит) познакомиться|потенциал связей|кто мог бы меня свести)/],
    ["potential", /(что я мог бы|какие идеи|откладываю|мой потенциал)/],
    ["strategy", /(стратеги|как я планирую|мой план|первый шаг)/],
    ["places", /(с какими местами|где я бываю|мои места|какие места|на каких курортах)/],
    ["style", /(стиль работы|как я люблю работать|в каком ритме)/],
  ];
  const ME_NODES = { communities: (n) => n.kind === "community", places: (n) => n.kind === "place", work: (n) => n.kind === "person" && /(colleagues|partners)/.test(n.category) };
  function factAnswer(snap, text, state) {
    const t = norm(text);
    const res = { found: "no", facts: [], nodes: [], derived: [] };
    const meTopic = ME_TOPICS.find(([, re]) => re.test(t));
    if (meTopic) {
      const fs = factsOf(snap, snap.person.key, meTopic[0]);
      res.nodes = [snap.person.key];
      const ns = ME_NODES[meTopic[0]] ? snap.nodes.filter(ME_NODES[meTopic[0]]) : [];
      if (fs.length || ns.length) {
        res.found = "yes"; res.facts = fs;
        res.answer = [fs.map((f) => dot(withLabel(f))).join(" "), ns.length ? `В вашей сфере: ${ns.map((n) => n.name + (n.attrs.role ? ` (${n.attrs.role})` : "")).join(", ")}.` : ""].filter(Boolean).join(" ");
      } else res.gapFor = { node: snap.person.key, field: meTopic[0] };
      return res;
    }
    const goal = /(цел|срок|дедлайн)/.test(t) ? matchGoal(snap, text) || (snap.goals || [])[0] : null;
    const nodes = matchNodes(snap, text);
    if (nodes.ambiguous) { res.found = "partial"; res.nodes = nodes.map((n) => n.id); res.answer = `Уточните, о ком речь: ${nodes.map((n) => n.name).join(" или ")}?`; return res; }
    if (goal && (!nodes.length || matchGoal(snap, text))) {
      const fs = factsOf(snap, goal.id);
      res.nodes = [goal.id]; res.found = fs.length ? "yes" : "no"; res.facts = fs;
      res.answer = fs.map((f) => (f.topic === "goal" ? f.text : `${{ "smart-S": "Результат", "smart-M": "Показатель", "smart-A": "Что есть и чего не хватает", "smart-R": "Зачем", "smart-T": "Срок" }[f.topic] || f.topic}: ${f.text}`)).join(". ") + ".";
      return res;
    }
    if (!nodes.length) return res;
    const topic = (TOPICS.find(([, re]) => re.test(t)) || [null])[0];
    const parts = [];
    for (const n of nodes.slice(0, 2)) {
      res.nodes.push(n.id);
      let fs;
      if (topic === "met") fs = factsOf(snap, n.id, "met").sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 1);
      else if (topic) fs = factsOf(snap, n.id, topic);
      else fs = factsOf(snap, n.id).filter((f) => ["role", "circle", "usefulToMe"].includes(f.topic));
      if (!fs.length) { res.gapFor = res.gapFor || { node: n.id, field: topic }; continue; }
      res.facts.push(...fs);
      if (topic === "met") {
        const f = fs[0], ago = f.date ? daysBetween(f.date, state.today) : null;
        if (ago > 0) res.derived.push(ago);
        parts.push(`${n.name}: последняя встреча ${f.date ? human(f.date) : ""}${ago === 0 ? ", сегодня" : ago > 0 ? `, ${ago} ${plural(ago, "день", "дня", "дней")} назад` : ""}. ${f.text.replace(/^[\d.-]*: /, "")}${label(f)}.`);
      } else parts.push(fs.map((f) => withLabel(f)).join(". ") + ".");
    }
    if (parts.length) { res.found = res.gapFor ? "partial" : "yes"; res.answer = parts.join(" "); }
    return res;
  }

  // ---------- задания на сбор: вопросы человеку ----------
  const GAP_FIELD = { met: "встреча", where: "Где_встречаемся", frequency: "Частота", usefulToMe: "Полезен_мне", interests: "интерес", knownSince: "Знакомы", role: "Роль" };
  const GAP_Q = { met: "когда вы последний раз виделись и где?", where: "где вы обычно видитесь?", frequency: "как часто вы видитесь?", usefulToMe: "чем помогает вам, что значит в вашей жизни?", interests: "чем увлекается?", knownSince: "как давно вы знакомы?", role: "кто это для вас?" };
  function nextGap(snap, state) {
    const asked = new Set(state.gapsAsked || []);
    return (snap.gaps || []).find((g) => !asked.has(g.id)) || null;
  }
  function gapForTopic(snap, gf) {
    if (!gf) return null;
    const n = snap._byId[gf.node];
    if (gf.node === snap.person.key) { const g = (snap.gaps || []).find((x) => x.node === gf.node && x.field === gf.field); return g || { id: `GAP-ASK-${gf.field}`, node: gf.node, field: gf.field, question: "Расскажете об этом?" }; }
    const field = gf.field ? GAP_FIELD[gf.field] : "Роль";
    return (snap.gaps || []).find((x) => x.node === gf.node && x.field === field) || { id: `GAP-ASK-${gf.node}-${field}`, node: gf.node, field, question: `${n ? n.name : ""}: ${GAP_Q[gf.field || "role"]}` };
  }
  /** Как показать человеку ответ на вопрос перед записью: о ком и про что. */
  function gapEcho(snap, gap, text) {
    const n = snap._byId[gap.node];
    const goal = (snap.goals || []).find((g) => g.id === gap.node);
    const about = goal ? `цель «${goal.title}»` : n && gap.node !== snap.person.key ? n.name : "о вас";
    const what = { S: "что должно получиться", M: "как поймёте, что достигнута", A: "что есть и чего не хватает", R: "зачем", T: "срок и первый шаг", "Где_встречаемся": "где видитесь", "Полезен_мне": "чем помогает вам", "Я_полезен": "чем вы полезны", "Знакомы": "знакомы", "Роль": "кто это для вас", "встреча": "последняя встреча", "интерес": "интересы" }[gap.field] || "ответ";
    return `${about}, ${what} — «${cap(text)}»`;
  }
  function askGap(gap, state, lead) {
    state.awaitingGap = gap; state.lastGap = gap;
    state.gapsAsked = [...new Set([...(state.gapsAsked || []), gap.id])];
    return (lead ? lead + " " : "") + gap.question + (gap.hint && /«/.test(gap.hint) ? ` Например: ${gap.hint}.` : "") + " Можно ответить голосом или сказать «пропусти».";
  }
  /** Что записать в редакцию (листы кабинета) по ответу на задание. Сервер кабинета применяет это в таблице человека. */
  // Шкалы кабинета (Sphere.gs): частота 1 каждый день … 5 реже; важность 1–5. Слова человека переводим в число до записи.
  // Отрицание в ответе по шкале («не каждый день», «не пять», «не очень важный») — не значение шкалы: переспросить (замечание 38).
  // Исключение — обороты, которые сами значат «редко»: «почти не видимся», «давно не виделись».
  const NEG = /(^|[\s,])(не|ни|нет|нечасто|неважн[а-я]*)(?=$|[\s,.!?])/;
  function parseFreq(text) {
    const t = norm(text);
    if (NEG.test(t) && !/(почти не|давно не|практически не|совсем не видимся)/.test(t)) return null;
    // в JavaScript \w не включает кириллицу: «кажд\w*» не находил «каждый» (замечание 22), поэтому окончания перечислены явно
    if (/(кажд(ый|ую|ое|ая)? (день|вечер|утро)|ежедневн|через день|живем вместе|дома каждый)/.test(t)) return 1;
    const NUM = { один: 1, одну: 1, два: 2, две: 2, пару: 2, три: 3, четыре: 4, пять: 5, шесть: 6, несколько: 3 };
    const num = (w) => (w == null ? 1 : /^\d+$/.test(w) ? Number(w) : NUM[w] || null);
    // «N раз в год», «раз в N месяцев», «раз в N недель»: переводим в интервал и ставим на шкалу 1–5 (замечание 23)
    const perYear = t.match(/(?:^|\s)(\d+|[а-я]+)?\s*раз(?:а)? в (год|квартал|сезон)/);
    if (perYear && !/^(в|раз)$/.test(perYear[1] || "")) {
      const k = num(perYear[1]); if (k) { const per = perYear[2] === "год" ? 365 : perYear[2] === "квартал" ? 91 : 91; return toScale(per / k); }
    }
    const every = t.match(/раз в (\d+|[а-я]+)?\s*(дн|день|дня|недел|месяц|год|года|лет)/);
    if (every) {
      const k = num(every[1] && !/^(дн|день|дня|недел|месяц|год|года|лет)/.test(every[1]) ? every[1] : null); const u = every[2];
      if (k) return toScale(k * (/^д/.test(u) ? 1 : /^недел/.test(u) ? 7 : /^месяц/.test(u) ? 30 : 365));
    }
    const perMonth = t.match(/(\d+|[а-я]+)\s*раз(?:а)? в (неделю|месяц)/);
    if (perMonth && num(perMonth[1])) return toScale((perMonth[2] === "неделю" ? 7 : 30) / num(perMonth[1]));
    if (/(кажд(ый|ую|ое|ая)? недел|еженедельн|по (понедельник|вторник|сред|четверг|пятниц|суббот|воскресень)|раз в неделю|по выходн|каждые выходн)/.test(t)) return 2;
    if (/(кажд(ый|ую|ое|ая)? месяц|ежемесячн|раз в месяц)/.test(t)) return 3;
    if (/(квартал|полгода|несколько раз в год|пару раз в год|раз в сезон|сезон)/.test(t)) return 4;
    if (/(раз в год|ежегодн|реже|редко|почти не|давно не)/.test(t)) return 5;
    if (/недел|выходн/.test(t)) return 2;
    if (/месяц/.test(t)) return 3;
    return scaleNumber(t);
  }
  // Число по шкале — только само значение («3», «3 из 5», «пять, важный»), не «5 минут» и не «3 часа» (замечание 36)
  const UNIT_AFTER = /^\s*(минут|мин|час|сек|дн|день|дня|недел|месяц|год|лет|раз|км|метр|руб|тыс|процент|%|человек|штук|шт|кг|лит|бал(?!л))/;
  function scaleNumber(t) {
    const words = { один: 1, одна: 1, единица: 1, два: 2, двойка: 2, три: 3, тройка: 3, четыре: 4, четверка: 4, пять: 5, пятерка: 5 };
    const m = t.match(/^(?:на\s+|оценка\s+|где-?то\s+)?([1-5]|один|одна|единица|два|двойка|три|тройка|четыре|четверка|пять|пятерка)(?=$|[\s,.:;!—–-])(.*)$/);
    if (!m) return null;
    const rest = m[2] || "";
    if (UNIT_AFTER.test(rest.replace(/^[\s,.:;!—–-]+/, ""))) return null;
    if (/^\s*[0-9]/.test(rest)) return null;   // «5 6», «3 2 1» — не одно значение
    return /^\d$/.test(m[1]) ? Number(m[1]) : words[m[1]];
  }
  // Ответ о частоте пишется сразу, только если в нём нет ничего, кроме частоты и слов о встречах.
  // «я каждый день на работе», «раз в неделю хожу в спортзал» — частота не встреч с человеком: сначала переспрос (замечание 36).
  const FREQ_PHRASES = [/кажд(ый|ую|ое|ая|ые)?\s+(день|вечер|утро|неделю|месяц|год|выходные|сезон)/g, /еже(дневн|недельн|месячн|годн)[а-я]*/g, /через день/g, /(\d+|[а-я]+\s+)?раз(а)?\s+в\s+(\d+\s+|[а-я]+\s+)?(дн[а-я]*|день|дня|недел[а-я]*|месяц[а-я]*|год[а-я]*|лет|квартал|сезон|полгода)/g, /по\s+(выходным|будням|понедельникам|вторникам|средам|четвергам|пятницам|субботам|воскресеньям)/g, /(несколько|пару)\s+раз\s+в\s+(год|месяц|неделю)/g, /(почти не|давно не|редко|реже|изредка|живем вместе)/g];
  const FREQ_FILLER = new Set("мы с со ним ней ними видимся виделись встречаемся созваниваемся общаемся пересекаемся переписываемся списываемся говорим болтаем обычно примерно где то где-то около бывает вместе да ну как правило раза раз в во по на и или иногда часто чаще всего тоже так вот точно стараемся получается это минимум максимум хотя бы не меньше больше наверное вроде".split(" "));
  function freqResidual(text) {
    let t = norm(text).replace(/[«»"'.!?;:,—–-]+/g, " ");
    for (const re of FREQ_PHRASES) t = t.replace(re, " ");
    return t.split(/\s+/).filter((w) => w && !FREQ_FILLER.has(w) && !/^\d+$/.test(w) && !/^[1-5]$/.test(w)).join(" ");
  }
  /** Интервал между встречами в днях → шкала кабинета: 1 каждый день, 2 неделя, 3 месяц, 4 несколько раз в год, 5 реже. */
  function toScale(days) {
    if (days <= 2) return 1;
    if (days <= 10) return 2;
    if (days <= 45) return 3;
    if (days <= 200) return 4;
    return 5;
  }
  function parseImportance(text) {
    const t = norm(text);
    // «4, но не всегда рядом»: число в начале, дальше пояснение — отрицание в пояснении не мешает
    if (NEG.test(t) && scaleNumber(t.trim()) == null) return null;
    const n = scaleNumber(t.trim()); if (n != null) return n;
    if (/(^|\s)\d/.test(t)) return null;   // число не по шкале («5 минут», «10 из 10») — переспросить
    if (/(очень важ|самый важ|главн)/.test(t)) return 5;
    if (/(не очень|не особо|мало)/.test(t)) return 2;
    return null;
  }
  const SCALE_HINT = { "Частота": "Скажите одним из вариантов: каждый день, каждую неделю, каждый месяц, несколько раз в год или реже.", "Важность": "Скажите числом от 1 до 5, где 5 — самый важный." };
  function goalAppendId(title) { let h = 5381; for (const ch of norm(title)) h = ((h << 5) + h + ch.charCodeAt(0)) >>> 0; return "G-C-" + h.toString(16).padStart(8, "0").slice(-8); }
  function writeForGap(snap, gap, text, today) {
    const key = snap.person.key;
    if (gap.field === "Частота" || gap.field === "Важность") {
      const v = gap.field === "Частота" ? parseFreq(text) : parseImportance(text);
      if (v == null) return { retry: true, hint: SCALE_HINT[gap.field] };
      const extra = gap.field === "Частота" && scaleNumber(norm(text).trim()) == null ? freqResidual(text) : "";
      return { sheet: "СФЕРА", op: "update", id: gap.node, set: { [gap.field]: v }, said: text, ...(extra ? { confirmFreq: true } : {}) };
    }
    const goal = (snap.goals || []).find((g) => g.id === gap.node);
    if (goal && goal.origin && goal.origin.sheet === "СРЕДА") {
      // цель из анкеты: первый ответ SMART переносит её в лист ЦЕЛИ новой строкой, дальше — правка этой строки
      return { sheet: "ЦЕЛИ", op: "append", row: { "ID": goalAppendId(goal.title), "Ключ_сущности": key, "Цель": goal.title, [gap.field]: text, "Статус": "в работе", "Создана": today } };
    }
    if (gap.node === key) return { sheet: "СРЕДА", op: "append", row: { "Ключ_сущности": key, "Блок": "Компаньон", "Слот": gap.field, "Значение": text, "Время_смысла": "сейчас", "Статус": "со слов", "Создан": today } };
    if (/^G-/.test(gap.node) || /^[SMART]$/.test(gap.field)) return { sheet: "ЦЕЛИ", op: "update", id: gap.node, set: { [gap.field]: text } };
    if (gap.field === "встреча" || gap.field === "интерес") return { sheet: "СРЕДА", op: "append", row: { "Ключ_сущности": key, "Блок": "Компаньон", "Слот": `${gap.field}:${gap.node}`, "Значение": text, "Время_смысла": gap.field === "встреча" ? (parseWhen(text, today) || today) : "сейчас", "Статус": "со слов", "Создан": today } };
    return { sheet: "СФЕРА", op: "update", id: gap.node, set: { [gap.field]: text } };
  }
  /** Сбор недели (замечание 24): после ответа о частоте — вопрос о следующем человеке без частоты, а когда спрошены все — готовый план.
   * Возвращает true, если ответ собран здесь. */
  function queueGoesOn(snap, state, gap, res, lead) {
    const q = state.gapQueue;
    if (!q || gap.field !== "Частота") { state.gapQueue = null; return false; }
    q.done = [...new Set([...(q.done || []), gap.node])];
    const nextId = q.nodes.find((id) => !q.done.includes(id) && snap._byId[id] && !snap._byId[id].attrs.frequency);
    if (nextId) {
      const g = gapForTopic(snap, { node: nextId, field: "frequency" });
      res.answer = askGap(g, state, lead); res.gap = g; return true;
    }
    state.gapQueue = null;
    const sc = weekScenario(snap, state, { text: q.text, max: 3, asked: q.done });
    res.scenario = sc; res.found = sc.items.length ? "yes" : "no"; res.nodes = sc.items.map((i) => i.nodeId).filter(Boolean);
    res.answer = sc.items.length ? `${lead} Теперь неделя собрана.\n${sc.text}` : `${lead} ${sc.text}`; return true;
  }
  function setDeadline(snap, g, text, base) {
    const d = PP().deadlineOf(text, base || snap._today); if (!d) return;
    g.deadline = d; const n = snap._byId[g.id]; if (n) n.attrs.deadline = d;
  }
  /** Применить запись к снимку в памяти, чтобы следующий ответ её учёл (до новой публикации — с пометкой «со слов»). */
  function applyWrite(snap, w, state) {
    prepare(snap);
    const key = snap.person.key;
    let node = key, topic = "note", text = "", date = null;
    if (w.sheet === "СРЕДА") {
      const m = String(w.row["Слот"]).match(/^(встреча|интерес|заметка):(.+)$/);
      if (m) { node = m[2]; topic = { встреча: "met", интерес: "interests", заметка: "note" }[m[1]]; }
      else topic = w.row["Слот"];
      text = w.row["Значение"]; date = /^\d{4}-/.test(w.row["Время_смысла"]) ? w.row["Время_смысла"] : null;
      const n = snap._byId[node];
      if (topic === "met" && n) { n.attrs.lastSeen = !n.attrs.lastSeen || date > n.attrs.lastSeen ? date : n.attrs.lastSeen; text = `${date ? date.split("-").reverse().join(".") : ""}: ${text}`; }
      if (topic === "goals") addGoalsFromText(snap, w.row["Значение"], w.row["ID_факта"] || `new-${snap.facts.length + 1}`, w.row["Создан"]);
      if (topic === "interests" && n) { n.attrs.interests.push(...norm(w.row["Значение"]).split(/[,;]\s*/)); text = `${n.name}: интересы — ${w.row["Значение"]}`; }
    } else if (w.sheet === "СФЕРА") {
      node = w.id; const col = Object.keys(w.set)[0], val = w.set[col], n = snap._byId[node];
      const map = { "Где_встречаемся": ["where", "where", "обычно видитесь"], "Полезен_мне": ["usefulToMe", "usefulToMe", "чем помогает вам, по вашим словам —"], "Знакомы": ["knownSince", "knownSince", "знакомы"], "Роль": ["role", "role", ""], "Я_полезен": ["iAmUseful", "iAmUseful", "чем вы полезны —"], "Важность": ["importance", "importance", "важность"], "Частота": ["frequency", "frequency", "видитесь"] };
      const [tp, attr, pre] = map[col] || ["note", null, ""];
      topic = tp; if (n && attr) n.attrs[attr] = val;
      if (n && col === "Частота") { n.attrs.frequencyDays = FREQ_DAYS[val] || null; }
      text = `${n ? n.name : node}: ${pre ? pre + " " : ""}${col === "Частота" ? FREQ_TEXT[val] || val : col === "Важность" ? val + " из 5" : val}`;
    } else if (w.sheet === "ЦЕЛИ" && w.op === "append") {
      const g = (snap.goals || []).find((x) => norm(x.title) === norm(w.row["Цель"]));
      const col = ["S", "M", "A", "R", "T"].find((k) => w.row[k]) || "S";
      if (!g) {   // цель, названная своими словами: новая цель в снимке, со своими вопросами SMART
        addGoal(snap, w.row["ID"], w.row["Цель"], w.row["T"] ? PP().deadlineOf(w.row["T"], w.row["Создана"]) : null, { sheet: "ЦЕЛИ", id: w.row["ID"] });
        const ng = snap.goals.find((x) => x.id === w.row["ID"]); for (const k of ["S", "M", "A", "R", "T"]) if (w.row[k]) { ng[k] = w.row[k]; snap.gaps = snap.gaps.filter((gp) => gp.id !== `GAP-${ng.id}-${k}`); }
        node = w.row["ID"]; topic = "goal"; text = `Цель: ${w.row["Цель"]}`;
      } else if (g) {
        const old = g.id; g.id = w.row["ID"]; g.origin = { sheet: "ЦЕЛИ", id: g.id }; g[col] = w.row[col];
        const n = snap._byId[old]; if (n) { n.id = g.id; snap._byId[g.id] = n; }
        snap._factsBy[g.id] = (snap._factsBy[old] || []); for (const f of snap._factsBy[g.id]) f.node = g.id;
        for (const gp of snap.gaps || []) if (gp.node === old) { gp.node = g.id; gp.id = gp.id.replace(old, g.id); }
        // уже заданные вопросы этой цели остаются заданными и под новым номером: пропущенный не повторяется
        if (state && state.gapsAsked) state.gapsAsked = state.gapsAsked.map((id) => (id.startsWith(`GAP-${old}-`) ? id.replace(old, g.id) : id));
        if (w.gapId) w.gapId = w.gapId.replace(old, g.id);
      }
      if (g) { node = w.row["ID"]; topic = "smart-" + col; text = w.row[col]; }
      if (g && col === "T") setDeadline(snap, g, text, w.row["Создана"]);
    } else if (w.sheet === "ЦЕЛИ") {
      node = w.id; const col = Object.keys(w.set)[0]; topic = "smart-" + col; text = w.set[col];
      const g = (snap.goals || []).find((x) => x.id === node); if (g) { g[col] = text; if (col === "T") setDeadline(snap, g, text, snap._today); }
    }
    const f = { id: `PF-NEW-${snap.facts.length + 1}`, node, topic, text, group: "со слов", source: { sheet: w.sheet, pending: true }, date };
    snap.facts.push(f); (snap._factsBy[node] = snap._factsBy[node] || []).push(f);
    if (w.gapId) snap.gaps = (snap.gaps || []).filter((g) => g.id !== w.gapId);
    return f;
  }

  // ---------- захват нового голосом ----------
  function capture(snap, text, today) {
    const body = text.replace(/^\s*(запомни|запиши|отметь|добавь|заметка)\s*(что|,|:)?\s*/i, "").trim();
    const t = norm(body);
    const nodes = matchNodes(snap, body).filter((n) => n.kind !== "goal");
    const n = nodes[0];
    const date = parseWhen(body, today);
    const key = snap.person.key;
    const future = /(увидимся|встретимся|созвонимся|поедем|поеду|планиру|договорились встретиться|собираемся)/.test(t);
    if (n && future) {
      return { write: { sheet: "СРЕДА", op: "append", row: { "Ключ_сущности": key, "Блок": "Компаньон", "Слот": `заметка:${n.id}`, "Значение": cap(body), "Время_смысла": date || "будет", "Статус": "со слов", "Создан": today } }, echo: `${n.name}: план${date ? " на " + human(date) : ""} — «${cap(body)}»` };
    }
    if (n && /(видел|встрет|созвон|ездил|катал|были у|был у|обедал|ужинал)/.test(t)) {
      if (!date && DATE_WORDS.test(t)) return { needDate: true, node: n, body: cap(body) };   // «в прошлом месяце»: не ставим сегодняшнюю дату молча
      return { write: { sheet: "СРЕДА", op: "append", row: { "Ключ_сущности": key, "Блок": "Компаньон", "Слот": `встреча:${n.id}`, "Значение": cap(body), "Время_смысла": date || today, "Статус": "со слов", "Создан": today } }, echo: `${n.name}: встреча ${human(date || today)} — «${cap(body)}»` };
    }
    if (n && /(любит|увлека|интересу|занимается)/.test(t)) {
      const what = body.replace(/^.*?(любит|увлекается|интересуется|занимается)\s*/i, "");
      return { write: { sheet: "СРЕДА", op: "append", row: { "Ключ_сущности": key, "Блок": "Компаньон", "Слот": `интерес:${n.id}`, "Значение": what, "Время_смысла": "сейчас", "Статус": "со слов", "Создан": today } }, echo: `${n.name}: интересы — «${what}»` };
    }
    return { write: { sheet: "СРЕДА", op: "append", row: { "Ключ_сущности": key, "Блок": "Компаньон", "Слот": n ? `заметка:${n.id}` : "заметка", "Значение": cap(body), "Время_смысла": date || today, "Статус": "со слов", "Создан": today } }, echo: `${n ? n.name + ": " : ""}заметка «${cap(body)}»`, unknownPerson: !n && /(^|\s)с [А-ЯЁ]/.test(text) };
  }

  // ---------- сценарии ----------
  function addGoalsFromText(snap, text, factId, today) {
    const parts = PP().splitGoals(text);
    parts.forEach((title, i) => {
      if ((snap.goals || []).some((g) => norm(g.title) === norm(title))) return;
      addGoal(snap, `G-S-${factId}-${i + 1}`, title, PP().deadlineOf(title, today), { sheet: "СРЕДА", id: factId });
    });
  }
  function addGoal(snap, id, title, deadline, origin) {
    const g = { id, title, S: "", M: "", A: "", R: "", T: "", deadline: deadline || null, status: "в работе", origin };
    (snap.goals = snap.goals || []).push(g);
    const n = { id, kind: "goal", name: title, circle: -1, facet: "Эксперт", status: "со слов", attrs: { deadline: g.deadline }, _stems: [] };
    snap.nodes.push(n); snap._byId[id] = n;
    ["S", "M", "A", "R", "T"].forEach((k, j) => (snap.gaps = snap.gaps || []).push({ id: `GAP-${id}-${k}`, node: id, field: k, question: ["Что именно должно получиться по цели «%»?", "Как вы поймёте, что цель «%» достигнута: какое число или событие?", "Что у вас уже есть для цели «%» и чего не хватает?", "Зачем вам цель «%», что изменится?", "К какой дате цель «%» и какой первый шаг?"][j].replace("%", title), hint: "SMART", priority: 3 + j }));
  }
  function goalsActive(snap) { return (snap.goals || []).filter((g) => !/достигнут|закрыт|отказ/.test(norm(g.status))); }
  function helpersFor(snap, need) {
    const out = [];
    for (const n of snap.nodes.filter((x) => x.id !== snap.person.key && ["person", "community", "organization"].includes(x.kind))) {
      const src = [n.attrs.usefulToMe, n.attrs.role, (n.attrs.interests || []).join(" ")].join(" ");
      const hit = overlap(need, src);
      if (hit.length) out.push({ node: n, why: n.attrs.usefulToMe || n.attrs.role, hit });
    }
    // кто может свести: связь «через»
    for (const n of snap.nodes) if (n.attrs && n.attrs.through) {
      const via = snap.nodes.find((x) => norm(x.name) === norm(n.attrs.through));
      const h = out.find((o) => o.node.id === n.id);
      if (via && h) h.via = via;
    }
    return out.sort((a, b) => b.hit.length - a.hit.length || (a.node.circle - b.node.circle));
  }
  function freeSlot(snap) {
    const t = norm((factsOf(snap, snap.person.key, "time")[0] || {}).text || "");
    if (/выходн/.test(t)) return { days: [6, 0], when: "днём", label: "по выходным" };
    if (/будн|вечер/.test(t)) return { days: [1, 2, 3, 4], when: "вечером", label: "в будни вечером" };
    return { days: [1, 2, 3, 4, 5, 6], when: "", label: "с понедельника по субботу" };
  }
  function weekScenario(snap, state, ctx) {
    const today = state.today;
    const slot = freeSlot(snap);
    const noFreq = people(snap).filter((n) => n.circle <= 2 && !n.attrs.frequency && !(n.attrs.through && n.status !== "подтверждено"));
    const cands = people(snap).filter((n) => n.circle <= 2 && n.attrs.frequency && n.attrs.frequency > 1).map((n) => {
      const since = n.attrs.lastSeen ? daysBetween(n.attrs.lastSeen, today) : null;
      const due = n.attrs.frequencyDays || FREQ_DAYS[n.attrs.frequency];
      return { n, since, due, ratio: since == null ? 0.9 : since / due };
    }).filter((c) => c.ratio >= 0.7).sort((a, b) => b.ratio - a.ratio || a.n.circle - b.n.circle);
    const goals = goalsActive(snap);
    const items = [];
    // Свободные вечера на 7 дней вперёд: одна встреча на вечер, встречи не накладываются.
    const free = [];
    for (let i = 1; i <= 7; i++) { const dd = addDays(today, i); if (slot.days.includes(toDate(dd).getUTCDay())) free.push(dd); }
    const max = ctx.max || 3, lacking = [];
    // 1) кого позвать: самые «просроченные», до max встреч; знакомство через посредника окна не занимает
    const chosen = []; let dated = 0;
    for (const c of cands) {
      c.intro2 = !!(c.n.attrs.through && c.n.status !== "подтверждено");
      if (c.intro2) { if (chosen.length < max + 1) chosen.push(c); continue; }
      if (dated < max) { chosen.push(c); dated++; }
    }
    // 2) окна: сначала день, который человек сам назвал («созваниваемся по вторникам»), потом ближайший свободный
    const dateOf = new Map();
    for (const c of chosen.filter((x) => !x.intro2)) {
      const wd = WD_STEMS.findIndex((s) => norm(c.n.attrs.where).includes(s));
      const i = wd < 0 ? -1 : free.findIndex((dd) => toDate(dd).getUTCDay() === wd);
      if (i >= 0) dateOf.set(c, free.splice(i, 1)[0]);
    }
    for (const c of chosen.filter((x) => !x.intro2 && !dateOf.has(x))) { if (free.length) dateOf.set(c, free.shift()); }
    for (const c of chosen) {
      const intro2 = c.intro2, d = dateOf.get(c) || null;
      if (!intro2 && !d) { lacking.push(c.n.name); continue; }
      const why = [];
      if (intro2) why.push(`лично вы пока не знакомы, свести может ${c.n.attrs.through}`);
      else if (c.since != null) why.push(`вы видитесь ${FREQ_TEXT[c.n.attrs.frequency]}, а с последней встречи прошло ${c.since} ${plural(c.since, "день", "дня", "дней")}`);
      else why.push(`вы видитесь ${FREQ_TEXT[c.n.attrs.frequency]}, но отметки о последней встрече у меня нет`);
      if (c.n.attrs.usefulToMe) why.push(`чем помогает вам: ${said(c.n.attrs.usefulToMe)}`);
      // что обсудить: цели, в которых этот человек может помочь, и кого он может свести
      const topics = [];
      for (const g of goals) if (overlap(g.title + " " + g.A, [c.n.attrs.usefulToMe, c.n.attrs.role, (c.n.attrs.interests || []).join(" ")].join(" ")).length) topics.push(`цель «${g.title}»`);
      const intro = snap.nodes.filter((x) => x.attrs && norm(x.attrs.through) === norm(c.n.name));
      for (const x of intro) topics.push(`знакомство: ${x.name} (${x.attrs.role})`);
      items.push({ nodeId: c.n.id, title: intro2 ? `${c.n.name}: познакомиться ближе, свести может ${c.n.attrs.through}` : `${c.n.name}: ${c.n.attrs.format === "онлайн" ? "созвониться" : "встретиться"} ${WEEKDAYS[toDate(d).getUTCDay()]}${d ? ", " + human(d) : ""} ${slot.when}`.trim(), date: d, where: intro2 ? "" : c.n.attrs.where || "", why: why.join("; "), discuss: topics });
    }
    items.sort((x, y) => String(x.date || "9").localeCompare(String(y.date || "9")));
    const short = lacking.length ? `\nСвободного времени на эту неделю не хватает ещё для: ${lacking.join(", ")}. По вашим отметкам вы свободны ${slot.label}, и эти дни уже заняты встречами выше; их стоит перенести на следующую неделю или найти другое время.` : "";
    const text = items.length
      ? `Кого стоит увидеть до ${human(addDays(today, 7))}:\n` + items.map((it, i) => `${i + 1}. ${it.title}${it.where ? `, ${it.where}` : ""}. Почему: ${dot(it.why)}${it.discuss.length ? ` Обсудить: ${it.discuss.join("; ")}.` : ""}`).join("\n") + short
      : lacking.length ? short.trim()
      : noFreq.length ? "" : "По вашим отметкам всех из ближнего круга вы видели вовремя. Скажите, если хотите собрать неделю под цель.";
    // люди без частоты встреч не отбрасываются молча: говорим, кого не учли, и спрашиваем
    if (noFreq.length) {
      const names = noFreq.slice(0, 5).map((n) => n.name).join(", ") + (noFreq.length > 5 ? ` и ещё ${noFreq.length - 5}` : "");
      if (ctx.asked) {   // после сбора: о ком частоту не назвали, тех не спрашиваем снова
        const line2 = items.length ? `\nНе учтены, потому что частоту встреч вы не назвали: ${names}.` : `Частоту встреч вы пока не назвали ни для кого, поэтому план недели не собрать. Скажите, если вспомните: «с … видимся каждую неделю».`;
        return { kind: "week", items, lacking, noFrequency: noFreq.map((n) => n.id), text: (text + line2).trim() };
      }
      const line = items.length ? `\nНе учтены, потому что я не знаю, как часто вы видитесь: ${names}.` : `Чтобы собрать неделю, мне не хватает одного: как часто вы видитесь с близкими. Не знаю этого для: ${names}.`;
      return { kind: "week", items, lacking, noFrequency: noFreq.map((n) => n.id), text: (text + line).trim(), gap: { node: noFreq[0].id, field: "frequency" } };
    }
    return { kind: "week", items, lacking, text };
  }
  function goalScenario(snap, state, ctx) {
    const goal = (ctx.text && matchGoal(snap, ctx.text)) || goalsActive(snap).sort((a, b) => String(a.deadline || "9").localeCompare(String(b.deadline || "9")))[0];
    if (!goal) return { kind: "goal", items: [], text: "Целей в вашей сфере пока нет. Назовёте одну цель на ближайшие три месяца?", gap: { node: snap.person.key, field: "goals" } };
    const today = state.today, items = [];
    const need = [goal.A, factsOf(snap, snap.person.key, "requests").map((f) => f.text).join(" ")].join(" ");
    const lacking = (goal.A.match(/не хватает ([^.;]+)/) || [])[1];
    const left = goal.deadline ? daysBetween(today, goal.deadline) : null;
    const missing = ["S", "M", "A", "R", "T"].filter((k) => !goal[k]);
    if (missing.length) items.push({ title: `Уточнить цель: ${missing.map((k) => ({ S: "что именно получится", M: "как измерить", A: "что есть и чего не хватает", R: "зачем", T: "срок и первый шаг" })[k]).join(", ")}`, why: "без этого я не смогу подобрать людей и шаги точно" });
    const helpers = helpersFor(snap, lacking || need).slice(0, 3);
    for (const h of helpers) items.push({ nodeId: h.node.id, title: `${h.node.name}: ${h.via ? `познакомиться, свести может ${h.via.name}` : "попросить о помощи"}`, why: h.node.attrs.usefulToMe ? said(h.node.attrs.usefulToMe) : h.why, circle: CIRCLES[h.node.circle] });
    const hyps = factsOf(snap, snap.person.key, "hypothesis").filter((f) => (f.basis || []).includes(goal.id));
    for (const f of hyps) items.push({ title: `Проверить догадку: ${f.text}`, why: "это найдено анализом, а не с ваших слов: верно ли?", hypothesis: f.id });
    const head = `Цель «${goal.title}»${goal.M ? `: ${goal.M}` : ""}${left == null ? "" : left === 0 ? ", срок сегодня" : left < 0 ? `, срок прошёл ${-left} ${plural(-left, "день", "дня", "дней")} назад` : `, до срока ${left} ${plural(left, "день", "дня", "дней")}`}.`;
    const text = head + (lacking ? ` Не хватает: ${lacking}.` : "") + "\n" + items.map((it, i) => `${i + 1}. ${it.title}. Почему: ${dot(it.why)}`).join("\n");
    return { kind: "goal", goalId: goal.id, items, text };
  }
  function connectScenario(snap) {
    const ppl = people(snap).filter((n) => n.circle <= 2);
    const items = [];
    for (let i = 0; i < ppl.length; i++) for (let j = i + 1; j < ppl.length; j++) {
      const a = ppl[i], b = ppl[j];
      if (a.category === "family" && b.category === "family") continue;
      const ia = (a.attrs.interests || []).map((x) => x.trim()).filter(Boolean), ib = (b.attrs.interests || []).map((x) => x.trim()).filter(Boolean);
      const common = ia.filter((x) => ib.some((y) => overlap(x, y).length));
      if (common.length) items.push({ pair: [a.id, b.id], title: `${a.name} и ${b.name}`, why: `общее увлечение: ${common.join(", ")}` });
    }
    for (const n of snap.nodes) if (n.attrs && n.attrs.through) items.push({ pair: [n.attrs.through, n.id], title: `${n.name}: свести вас может ${n.attrs.through}`, why: n.attrs.usefulToMe ? said(n.attrs.usefulToMe) : n.attrs.role });
    const text = items.length ? "Кого с кем свести:\n" + items.slice(0, 4).map((it, i) => `${i + 1}. ${it.title}. Почему: ${dot(it.why)}`).join("\n") : "Пока не вижу пар с общими интересами. Расскажите, чем увлекаются ваши близкие, и я подберу.";
    return { kind: "connect", items: items.slice(0, 4), text };
  }
  const RESORTS = [["ергак", "ergaki", "Ергаки"], ["золот", "zolotaya-dolina", "Золотая долина"]];
  function tripScenario(snap, state, ctx) {
    const t = norm(ctx.text || "");
    const named = matchNodes(snap, ctx.text || "");
    // место: названное в запросе место из сферы, затем известный курорт, затем ближайшее место сферы
    const placeNamed = named.find((n) => n.kind === "place");
    const placeNode = placeNamed || snap.nodes.filter((n) => n.kind === "place").sort((a, b) => a.circle - b.circle)[0];
    let resort = RESORTS.find(([k]) => t.includes(k)) || (placeNode && RESORTS.find(([k]) => norm(placeNode.name).includes(k)));
    const placeName = resort ? resort[2] : placeNode ? placeNode.name : null;
    const asked = named.filter((n) => n.kind === "person");
    const likes = people(snap).filter((n) => !asked.includes(n) && ((n.attrs.interests || []).some((i) => synGroup(i.split(" ")[0]) === 3 || /лыж|склон|гор/.test(i)) || /(катаем|лыж|склон)/.test(norm(n.attrs.role + " " + n.attrs.where))))
      .sort((a, b) => a.circle - b.circle);
    // названные люди — все; единомышленники дополняют список до трёх и предлагаются отдельно от названных
    const extra = likes.slice(0, Math.max(0, 3 - asked.length)), fellow = [...asked, ...extra], going = asked.length ? asked : extra, names = (l) => l.map((n) => n.name).join(" и ");
    const items = fellow.map((n) => ({ nodeId: n.id, title: `${n.name}`, why: [(n.attrs.interests || []).length ? `увлечения: ${n.attrs.interests.join(", ")}` : said(n.attrs.role), n.attrs.lastSeen ? `виделись ${human(n.attrs.lastSeen)}` : ""].filter(Boolean).join("; ") }));
    // люди, связанные с местом поездки по роли или словам о них («руководитель курорта Шерегеш»), — замечание 32
    const placeStems = placeName ? tokens(placeName).map(stem).filter((s) => s.length >= 4) : [];
    const onSite = placeStems.length ? people(snap).filter((n) => !fellow.includes(n) && tokens([n.attrs.role, n.attrs.usefulToMe, n.attrs.where].join(" ")).some((w) => placeStems.some((s) => w.startsWith(s)))).sort((a, b) => a.circle - b.circle).slice(0, 2) : [];
    for (const n of onSite) items.push({ nodeId: n.id, title: `${n.name}: на месте`, why: [n.attrs.role ? `по вашим отметкам — ${n.attrs.role}` : "", n.attrs.usefulToMe ? `чем помогает вам: ${said(n.attrs.usefulToMe)}` : ""].filter(Boolean).join("; ") });
    const ask = `${state.tripDays ? state.tripDays : "выходные"}, ${going.length + 1} ${plural(going.length + 1, "взрослый", "взрослых", "взрослых")}, горные лыжи${going.some((n) => (n.attrs.interests || []).some((i) => /бан/.test(i))) ? ", баня" : ""}`;
    const handoff = resort ? { module: "companion-resort", resortId: resort[1], ask } : null;
    const noPlan = !resort && placeName ? `\nПлан на месте для «${placeName}» Компаньон курорта пока не соберёт: этого места нет в его данных.` : "";
    const withWhom = (asked.length ? ` с ${asked.length > 1 ? "людьми, которых вы назвали" : "человеком, которого вы назвали"}: ${names(asked)}.${extra.length ? ` ${extra.length > 1 ? "Ещё разделяют" : "Ещё разделяет"} ваше увлечение: ${names(extra)}.` : ""}` : extra.length ? ` с людьми, которые разделяют ваше увлечение: ${names(extra)}.` : onSite.length ? "." : ". Из вашей сферы я пока не знаю, кто разделяет это увлечение.") + (onSite.length ? ` На месте можно связаться: ${onSite.map((n) => n.name).join(" и ")}.` : "");
    const text = (placeName ? `Поездка: ${placeName}` : "Поездка в горы") + withWhom + items.map((it, i) => `\n${i + 1}. ${it.title}. Почему: ${dot(it.why)}`).join("") + (handoff ? `\nПлан на курорте соберёт Компаньон курорта по запросу «${ask}».` : noPlan);
    return { kind: "trip", items, handoff, place: placeNode ? placeNode.id : null, text };
  }
  const CLARIFY = {
    focus: "Что сейчас важнее: люди, цель или отдых?",
    horizon: "На какой срок собрать: эта неделя, месяц или до конкретной даты?",
    who: "С кем хотите: с кем-то из близких или с новыми людьми?",
  };
  function scenario(snap, text, state) {
    const t = norm(text);
    let kind = state.scenarioKind || strictKind(text);
    if (state.awaitingScenario) {
      const ans = state.awaitingScenario;
      state.awaitingScenario = null;
      if (ans === "focus" && !SKIP.test(t)) kind = scenarioKind(text) || (/(люд|близк|семь|друз)/.test(t) ? "week" : /(цел|дел|работ)/.test(t) ? "goal" : /(отдых|гор)/.test(t) ? "trip" : null);
      if (ans === "horizon") state.horizon = /месяц/.test(t) ? 30 : /недел/.test(t) ? 7 : null;
    }
    if (!kind) {
      if ((state.clarifyAsked || 0) < 3) { state.clarifyAsked = (state.clarifyAsked || 0) + 1; state.awaitingScenario = "focus"; return { ask: CLARIFY.focus }; }
      kind = "week";
    }
    state.scenarioKind = kind;
    const ctx = { text: state.scenarioText ? state.scenarioText + " " + text : text, max: 3 };
    const sc = { week: weekScenario, goal: goalScenario, connect: connectScenario, trip: tripScenario }[kind](snap, state, ctx);
    state.scenarioKind = null; state.scenarioText = null; state.clarifyAsked = 0;
    return { scenario: sc };
  }

  // ---------- сводка ----------
  function summary(snap, text) {
    const t = norm(text);
    const circ = /(ядр)/.test(t) ? 0 : /ближн/.test(t) ? 1 : /дальн/.test(t) ? 2 : null;
    const ppl = snap.nodes.filter((n) => n.id !== snap.person.key && n.kind !== "goal");
    if (circ != null) {
      const list = ppl.filter((n) => n.circle === circ);
      return { answer: list.length ? `В круге «${CIRCLES[circ]}»: ${list.map((n) => `${n.name} (${n.attrs.role})`).join(", ")}.` : `В круге «${CIRCLES[circ]}» пока никого.`, nodes: list.map((n) => n.id) };
    }
    if (/цел/.test(t)) {
      const gs = goalsActive(snap);
      const per = /недел/.test(t) ? 7 : /месяц/.test(t) ? 31 : /квартал/.test(t) ? 92 : /полгода/.test(t) ? 183 : /(^|\s)год/.test(t) ? 366 : 0;
      if (per && gs.length && snap._today) {
        const due = gs.filter((g) => g.deadline && daysBetween(snap._today, g.deadline) >= 0 && daysBetween(snap._today, g.deadline) <= per);
        const lead = due.length ? `В этот срок попадают: ${due.map((g) => `«${g.title}» к ${humanY(g.deadline, snap._today)}`).join("; ")}.` : "Срока в этот период нет ни у одной цели.";
        return { answer: `${lead} Все цели: ` + gs.map((g) => `«${g.title}»${g.deadline ? ` к ${humanY(g.deadline, snap._today)}` : ", без срока"}`).join("; ") + ".", nodes: gs.map((g) => g.id) };
      }
      return { answer: gs.length ? "Ваши цели: " + gs.map((g) => `«${g.title}»${g.deadline ? ` к ${humanY(g.deadline, snap._today)}` : ", без срока"}`).join("; ") + "." : "Целей пока нет.", nodes: gs.map((g) => g.id) };
    }
    const about = me(snap).attrs.about;
    const byC = [0, 1, 2, 3].map((c) => [c, ppl.filter((n) => n.circle === c && n.kind === "person").map((n) => n.name)]).filter(([, l]) => l.length);
    const other = ppl.filter((n) => n.kind !== "person").map((n) => n.name);
    const answer = `${about ? cap(about) + ". " : ""}Люди в вашей сфере: ${byC.map(([c, l]) => `${CIRCLES[c]} — ${l.join(", ")}`).join("; ")}.${other.length ? ` Сообщества и места: ${other.join(", ")}.` : ""} Целей: ${goalsActive(snap).length}. Мне не хватает ответов на ${(snap.gaps || []).length} ${plural((snap.gaps || []).length, "вопрос", "вопроса", "вопросов")}; скажите «спроси меня», и я задам их по одному.`;
    return { answer, nodes: ppl.map((n) => n.id) };
  }

  // ---------- проверка чисел (для пересказа моделью) ----------
  function verifyNumbers(answer, facts, derived) {
    const nums = (s) => (String(s).match(/\d+/g) || []).filter((x) => x.length >= 1);
    const pool = new Set(facts.flatMap((f) => nums(f.text + " " + (f.date || "")).concat(f.date ? [String(toDate(f.date).getUTCDate())] : [])));
    for (const d of derived || []) pool.add(String(d));
    const bad = nums(answer).filter((x) => !pool.has(x) && Number(x) > 31);
    return { ok: bad.length === 0, unverified: bad };
  }
  function toSpeech(text) {
    return String(text).replace(/\s*\((вы рассказывали|отметил сам человек)\)/g, "").replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => `${Number(d)} ${MONTH_GEN[Number(mo) - 1]}`)
      .replace(/\b(\d{1,2})\.(\d{2})(?:\.\d{4})?\b/g, (m, d, mo) => (Number(mo) >= 1 && Number(mo) <= 12 ? `${Number(d)} ${MONTH_GEN[Number(mo) - 1]}` : m)).replace(/\n\d+\.\s*/g, ". ").replace(/\s+/g, " ").trim();
  }

  // ---------- главный ход ----------
  function respond(snap, state, text, opts = {}) {
    prepare(snap);
    state = Object.assign({ turns: 0, pending: null, awaitingGap: null, gapsAsked: [], writes: [], session: opts.session || "local" }, state || {});
    state.today = opts.today || state.today || new Date().toISOString().slice(0, 10);
    snap._today = state.today;
    state.turns++;
    const t0 = Date.now();
    const intent = state.awaitDate && !HALT.test(norm(text).trim()) ? "captureDate" : detectIntent(text, state, snap);
    const res = { intent, answer: "", found: null, facts: [], nodes: [], scenario: null, writes: [], gap: null };
    const name = (snap.person.name || "").split(" ")[0];
    if (intent !== "gapAnswer" && intent !== "gapSkip") state.awaitingGap = null;
    state.awaitGoalTitle = false;   // ждём название цели только одну реплику
    // неподтверждённая запись не живёт дольше одной реплики: иначе позднее «да» записало бы старое
    let dropped = false;
    if (state.pending && intent !== "confirm" && intent !== "reject" && intent !== "unsureConfirm") { state.pending = null; state.pendingAsked = false; dropped = true; }
    if (intent === "confirm" || intent === "reject") state.pendingAsked = false;

    if (intent === "unsureConfirm") {
      // запись остаётся ждать однозначного ответа; второй неоднозначный ответ её отменяет
      if (state.pendingAsked) { const p = state.pending; state.pending = null; state.pendingAsked = false; res.answer = "Не записываю: ответ так и остался неоднозначным." + (p.gap ? " " + askGap(p.gap, state, "Вернёмся к вопросу.") : ""); res.gap = p.gap || null; }
      else { state.pendingAsked = true; res.answer = "Не понял, записывать ли, поэтому пока не записываю. Если записать, скажите просто «да». Если нет, скажите «нет»."; res.found = "pending"; }
    } else if (intent === "stop") {
      state.awaitingGap = null; state.gapQueue = null; state.awaitDate = null; state.awaitingScenario = null;
      res.answer = "Хорошо, остановились. Ничего не записываю. Продолжить вопросы можно словами «Спроси меня».";
    } else if (intent === "injection") res.answer = "Я работаю только с вашей сферой: людьми, целями и планами, и отвечаю по вашим данным. Спросите о ком-то из близких или попросите собрать план.";
    else if (intent === "unclear") res.answer = "Не удалось расслышать. Повторите, пожалуйста.";
    else if (intent === "greeting") res.answer = `Здравствуйте${name ? ", " + name : ""}! Я помню ваших людей, цели и встречи. Могу ответить, когда вы с кем виделись, собрать план недели с людьми, шаг к цели или поездку. А если скажете «спроси меня», задам пару вопросов, чтобы знать вас лучше.`;
    else if (intent === "sensitive") res.answer = "О здоровье, деньгах и взглядах других людей я не спрашиваю и не записываю. Могу записать, что вы виделись, где и о чём договорились.";
    else if (intent === "confirm" || intent === "reject") {
      const p = state.pending; state.pending = null;
      if (p.gap && intent === "confirm") {
        // подтверждённый ответ на вопрос анкеты: запись и следующий вопрос
        applyWrite(snap, p.write, state); res.writes.push(p.write); state.writes.push(p.write);
        if (!queueGoesOn(snap, state, p.gap, res, "Записано.")) { const next = nextGap(snap, state); res.answer = next ? askGap(next, state, "Записано.") : "Записано. Больше вопросов у меня пока нет."; res.gap = next; }
      } else if (p.gap) {
        state.awaitingGap = p.gap;   // ответ мог быть расслышан неверно: тот же вопрос ещё раз
        res.answer = "Хорошо, не записываю. Скажите ответ ещё раз, «пропусти» или «стоп».";
        res.gap = p.gap;
      } else if (intent === "confirm") { applyWrite(snap, p.write, state); res.writes.push(p.write); state.writes.push(p.write); res.answer = "Записано." + (p.unknownPerson ? " Этого человека пока нет в вашей сфере: добавить его, когда будет минута, можно в «Мой мир»." : ""); }
      else res.answer = "Хорошо, не записываю.";
    } else if (intent === "otherGoal" || (intent === "newGoal" && otherGoal(snap, text))) {
      // «Цель Тихона стать директором» — цель другого человека, в ваши цели не пишется (замечание 37)
      const who = otherGoal(snap, text) || { sure: true, name: "" };
      res.answer = who.sure
        ? `Похоже, это цель другого человека${who.name ? `: ${who.name}` : ""}. В ваши цели её не записываю. Отметить её заметкой можно словами «запомни: …», а свою цель — «моя цель — …».`
        : `Не понял, чья это цель. Если ваша, скажите «моя цель — …». Если другого человека, скажите «запомни: …». Пока ничего не записываю.`;
    } else if (intent === "newGoal") {
      const raw = text.replace(NEW_GOAL_STRIP, "").replace(/[.\s]+$/, "").trim();
      const title = cap(raw);
      const dup = (snap.goals || []).find((g) => norm(g.title) === norm(title));
      if (title.length < 4) state.awaitGoalTitle = true;
      if (title.length < 4) res.answer = "Какую цель записать? Скажите её одной фразой, например: «моя цель — выпустить журнал к марту».";
      else if (dup) { res.answer = `Такая цель уже есть: «${dup.title}». Чтобы собрать шаги, спросите: «как мне достичь цели ${dup.title}?»`; res.found = "yes"; res.nodes = [dup.id]; }
      else {
        const dl = PP().deadlineOf(title, state.today);
        const row = { "ID": goalAppendId(title), "Ключ_сущности": snap.person.key, "Цель": title, "Статус": "в работе", "Создана": state.today };
        if (dl) row["T"] = dl;
        state.pending = { write: { sheet: "ЦЕЛИ", op: "append", row }, echo: `новая цель «${title}»${dl ? `, срок ${humanY(dl, state.today)}` : ""}` };
        res.answer = `Записать: ${state.pending.echo}? Скажите «да» или «нет».`; res.found = "pending";
      }
    } else if (intent === "capture") {
      const c = capture(snap, text, state.today);
      if (c.needDate) { state.awaitDate = c; res.answer = `Когда это было? Назовите день или дату, например: вчера, в субботу, 19.12.`; res.found = "pending"; }
      else { state.pending = c; res.answer = `Записать: ${c.echo}? Скажите «да» или «нет».`; res.found = "pending"; }
    } else if (intent === "captureDate") {
      const c = state.awaitDate; state.awaitDate = null;
      const d = parseWhen(text, state.today);
      if (!d) { res.answer = "Не получилось понять дату, поэтому не записываю. Повторите, пожалуйста, с датой: «запомни: виделись с … 19.12»."; }
      else {
        const p = { write: { sheet: "СРЕДА", op: "append", row: { "Ключ_сущности": snap.person.key, "Блок": "Компаньон", "Слот": `встреча:${c.node.id}`, "Значение": c.body, "Время_смысла": d, "Статус": "со слов", "Создан": state.today } }, echo: `${c.node.name}: встреча ${human(d)} — «${c.body}»` };
        state.pending = p; res.answer = `Записать: ${p.echo}? Скажите «да» или «нет».`; res.found = "pending";
      }
    } else if (intent === "gapAnswer") {
      const gap = state.awaitingGap; state.awaitingGap = null;
      const w = Object.assign(writeForGap(snap, gap, text.trim(), state.today), { gapId: gap.id });
      if (w.retry) { state.awaitingGap = gap; res.answer = `Не получилось понять ответ как число по шкале. ${w.hint}`; res.speech = toSpeech(res.answer); res.gap = gap; res.log = { intent, found: null, session: state.session, turn: state.turns }; res.cacheKey = null; return { state, result: res }; }
      delete w.retry; delete w.hint;
      const scaleNow = w.sheet === "СФЕРА" && w.set && ("Частота" in w.set || "Важность" in w.set) && !w.confirmFreq;
      if (w.confirmFreq) {
        // в ответе есть посторонние слова: переспросить частоту встреч, записать только после «да»
        delete w.confirmFreq; const n = snap._byId[gap.node];
        state.pending = { write: w, gap, echo: `${n ? n.name + ": " : ""}видитесь ${FREQ_TEXT[w.set["Частота"]]}` };
        res.answer = `В ответе есть не только частота встреч. Записать: ${state.pending.echo}? Скажите «да» или «нет».`; res.found = "pending";
      } else if (!scaleNow) {
        // свободный ответ сначала подтверждается, как «запомни»: случайная фраза или «ой, подожди» без «да» в таблицу не уходят (замечание 28)
        state.pending = { write: w, gap, echo: gapEcho(snap, gap, text.trim()) };
        res.answer = `Записать: ${state.pending.echo}? Скажите «да» или «нет».`; res.found = "pending";
      } else {
      applyWrite(snap, w, state); res.writes.push(w); state.writes.push(w);
      if (queueGoesOn(snap, state, gap, res, "Записано.")) { /* сбор недели продолжается */ }
      else {
        const next = nextGap(snap, state);
        res.answer = next ? askGap(next, state, "Записано.") : "Записано. Больше вопросов у меня пока нет.";
        res.gap = next;
      }
      }
    } else if (intent === "gapSkip" && state.gapQueue && queueGoesOn(snap, state, state.lastGap || {}, res, "Хорошо, пропустим.")) {
      /* пропуск внутри сбора недели: следующий человек или готовый план */
    } else if (intent === "gapSkip" || intent === "askMe") {
      state.gapQueue = null;
      const next = nextGap(snap, state);
      res.answer = next ? askGap(next, state, intent === "gapSkip" ? "Хорошо, пропустим." : "") : "Спасибо, всё, что мне нужно, вы уже рассказали.";
      res.gap = next;
    } else if (intent === "summary") {
      Object.assign(res, summary(snap, text)); res.found = "yes";
    } else if (intent === "scenario") {
      if (!state.scenarioText && !state.awaitingScenario) state.scenarioText = text;
      const out = scenario(snap, text, state);
      if (out.ask) res.answer = out.ask;
      else {
        res.scenario = out.scenario; res.answer = out.scenario.text; res.found = out.scenario.items.length ? "yes" : "no";
        res.nodes = out.scenario.items.map((i) => i.nodeId).filter(Boolean);
        const g = out.scenario.gap ? gapForTopic(snap, out.scenario.gap) : null;
        if (g) { res.answer = out.scenario.text + "\n" + askGap(g, state, ""); res.gap = g; }
        state.gapQueue = out.scenario.kind === "week" && (out.scenario.noFrequency || []).length > 1 ? { kind: "week", nodes: out.scenario.noFrequency.slice(), text: state.scenarioText || text } : null;
      }
    } else {
      const fa = factAnswer(snap, text, state);
      res.found = fa.found; res.facts = fa.facts; res.nodes = fa.nodes; res.derived = fa.derived;
      if (fa.found === "no") {
        const g = gapForTopic(snap, fa.gapFor);
        if (g) { res.answer = askGap(g, state, "Этого в ваших данных пока нет."); res.gap = g; }
        else res.answer = "Об этом в вашей сфере ничего нет. Расскажите, и я запишу: начните со слова «запомни».";
      } else {
        res.answer = fa.answer;
        if (fa.found === "partial") { const g = gapForTopic(snap, fa.gapFor); if (g) { res.answer += " " + askGap(g, state, "Про остальное данных нет."); res.gap = g; } }
      }
    }
    if (dropped && intent !== "stop") res.answer = "Не записываю: «да» не прозвучало. " + res.answer;
    res.speech = toSpeech(res.answer);
    res.cacheKey = ["fact", "summary"].includes(intent) && res.found === "yes" ? `${snap.version}:${norm(text).replace(/[^a-zа-я0-9 ]/g, "").replace(/\s+/g, " ").trim()}` : null;
    res.log = { ts: opts.now || null, session: state.session, turn: state.turns, input: text, intent, found: res.found, nodes: res.nodes, facts: res.facts.map((f) => f.id), writes: res.writes.length, ms: Date.now() - t0, from: "core", version: snap.version };
    return { state, result: res };
  }

  /** Подсказки для кнопок под разговором — из данных этого человека, а не из демо. */
  function suggestions(snap) {
    prepare(snap);
    const out = ["Кого мне пора увидеть на этой неделе?"];
    const g = goalsActive(snap)[0]; if (g) out.push(`Кто поможет с целью «${g.title}»?`);
    out.push("Кого с кем свести?");
    const pl = snap.nodes.filter((n) => n.kind === "place").sort((a, b) => a.circle - b.circle)[0];
    out.push(pl ? `Хочу поездку: ${pl.name}` : "Хочу поездку в горы с близкими");
    const p = people(snap).filter((n) => n.attrs.lastSeen).sort((a, b) => a.circle - b.circle)[0] || people(snap).sort((a, b) => a.circle - b.circle)[0];
    if (p) out.push(`${p.name}: когда мы последний раз виделись?`);
    out.push("Спроси меня", "Что ты обо мне знаешь?");
    return out;
  }
  return { respond, suggestions, prepare, detectIntent, matchNodes, parseFreq, parseImportance, SCALE_HINT, FREQ_TEXT, factAnswer, capture, applyWrite, writeForGap, weekScenario, goalScenario, connectScenario, tripScenario, summary, verifyNumbers, toSpeech, tokens, parseWhen };
});
