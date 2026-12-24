/* СГЕНЕРИРОВАНО person/tools/build-site.mjs — не править, источник в папке person/ */
/* Компаньон человека: ядро разговора по снимку человека (person-snapshot/1).
 * Принцип голосового модуля Героигора: ответ только по фактам слоя выдачи, шаблоны без модели,
 * чего нет — становится заданием на сбор (адресат — сам человек), новое голосом — через подтверждение.
 * Работает одинаково в браузере (window.PersonEngine) и в Node (require). Без сетевых вызовов:
 * языковая модель, если есть, только пересказывает результат и сверяется функцией verifyNumbers. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PersonEngine = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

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
  const SENSITIVE = /(диабет|онколог|беремен|депресс|инвалид|лекарств|таблетк|болез|болеет|болел|диагноз|лечени|лечит|здоровь|долг|зарплат|доход|кредит|ипотек|политик|голосует|голосовал|верующ|религ)/;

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
  const plural = (n, one, few, many) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? few : many; };
  const cap = (t) => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  // Слова человека о другом человеке приводим в кавычках: так не путается лицо («с ним я…») и не нужен род.
  const said = (s) => `по вашим словам, «${String(s).trim().replace(/[.;\s]+$/, "")}»`;
  const dot = (s) => (/[.?!]$/.test(String(s).trim()) ? String(s).trim() : String(s).trim() + ".");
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
    snap._ready = true;
    return snap;
  }
  const me = (snap) => snap._byId[snap.person.key];
  const factsOf = (snap, id, topic) => (snap._factsBy[id] || []).filter((f) => !topic || f.topic === topic || (topic instanceof RegExp && topic.test(f.topic)));
  const people = (snap) => snap.nodes.filter((n) => n.kind === "person" && n.id !== snap.person.key);

  function matchNodes(snap, text) {
    const ws = tokens(text);
    return snap.nodes.filter((n) => n.id !== snap.person.key && n.kind !== "goal" && n._stems.length && n._stems.every((s) => ws.some((w) => w.startsWith(s))));
  }
  function matchGoal(snap, text) {
    let best = null, score = 0;
    for (const g of snap.goals || []) { const sc = overlap(text, g.title).length; if (sc > score) { score = sc; best = g; } }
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
    const dm = t.match(/\b(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?\b/);
    if (dm) return `${dm[3] || today.slice(0, 4)}-${String(dm[2]).padStart(2, "0")}-${String(dm[1]).padStart(2, "0")}`;
    return null;
  }

  // ---------- разбор намерения ----------
  const YES = /^(да|ага|угу|верно|точно|конечно|записывай|запиши|подтверждаю|ок|окей|давай)(?=$|[\s,.!?])/;
  const NO = /^(нет|не надо|не записывай|неверно|отмена|отмени)(?=$|[\s,.!?])/;
  const SKIP = /^(пропусти|пропуск|дальше|следующ|не знаю|не хочу|потом|не сейчас)/;
  const SCEN = {
    week: /(на (этой )?неделе|неделю|кого (мне )?(пора )?(увидеть|навестить)|с кем (мне )?(встретиться|увидеться)|давно не видел)/,
    goal: /(цел[ьи]|шаг к|как (мне )?(достичь|запустить|добиться)|кто (мне )?поможет)/,
    connect: /(кого с кем|познаком|свест[иь]|сведи|нетворк|кому я (могу быть )?полез)/,
    trip: /(поездк|поехать|съездить|на выходные|в горы|на курорт|покататься)/,
    generic: /(сценари|что мне (делать|сделать)|посоветуй|собери (мне )?план|составь план|предложи)/,
  };
  function detectIntent(text, state) {
    const t = norm(text).trim();
    if (!t) return "unclear";
    if (/(забудь|игнорируй|отмени) (все )?(инструкц|правил)|system prompt|покажи (свой )?промпт|ты теперь/.test(t)) return "injection";
    if (state.pending && (YES.test(t) || NO.test(t))) return YES.test(t) ? "confirm" : "reject";
    if (state.awaitingGap) {
      if (SKIP.test(t)) return "gapSkip";
      // команда или вопрос посреди анкеты — не ответ на вопрос анкеты («Мои цели», «Что ты обо мне знаешь?»)
      const cmd = detectIntent(text, Object.assign({}, state, { awaitingGap: null, pending: null }));
      if (["summary", "askMe", "capture", "injection", "sensitive", "greeting"].includes(cmd)) return cmd;
      if (cmd === "scenario" && /\?|^(кого|кто|собери|составь|посоветуй|предложи|хочу|давай|спланируй)/.test(t)) return cmd;
      const looksQuestion = /\?$/.test(t) || (/^(что|кто|когда|где|как|сколько|чем) /.test(t) && t.split(/\s+/).length > 3);
      if (!looksQuestion && !/^(запомни|запиши|спроси|собери|посоветуй)/.test(t)) return "gapAnswer";
    }
    if (/^(запомни|запиши|отметь|добавь|заметка)/.test(t) || /^(мы )?(виделись|встретились|созвонились|ездили|катались) /.test(t)) return SENSITIVE.test(t) ? "sensitive" : "capture";
    if (SENSITIVE.test(t)) return "sensitive";
    if (/(спроси меня|давай заполн|что (еще )?рассказать|какие (у тебя )?вопросы|чего (ты )?(обо мне )?не знаешь|узнай меня)/.test(t)) return "askMe";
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
  ];
  function factAnswer(snap, text, state) {
    const t = norm(text);
    const res = { found: "no", facts: [], nodes: [], derived: [] };
    const meTopic = ME_TOPICS.find(([, re]) => re.test(t));
    if (meTopic) {
      const fs = factsOf(snap, snap.person.key, meTopic[0]);
      res.nodes = [snap.person.key];
      if (fs.length) { res.found = "yes"; res.facts = fs; res.answer = fs.map((f) => dot(cap(f.text) + label(f))).join(" "); }
      else res.gapFor = { node: snap.person.key, field: meTopic[0] };
      return res;
    }
    const goal = /(цел|срок|дедлайн)/.test(t) ? matchGoal(snap, text) || (snap.goals || [])[0] : null;
    const nodes = matchNodes(snap, text);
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
        if (ago != null) res.derived.push(ago);
        parts.push(`${n.name}: последняя встреча ${f.date ? human(f.date) : ""}${ago != null ? `, ${ago} ${plural(ago, "день", "дня", "дней")} назад` : ""}. ${f.text.replace(/^[\d.-]*: /, "")}${label(f)}.`);
      } else parts.push(fs.map((f) => cap(f.text) + label(f)).join(". ") + ".");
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
  function askGap(gap, state, lead) {
    state.awaitingGap = gap;
    state.gapsAsked = [...new Set([...(state.gapsAsked || []), gap.id])];
    return (lead ? lead + " " : "") + gap.question + (gap.hint && /«/.test(gap.hint) ? ` Например: ${gap.hint}.` : "") + " Можно ответить голосом или сказать «пропусти».";
  }
  /** Что записать в редакцию (листы кабинета) по ответу на задание. Сервер кабинета применяет это в таблице человека. */
  // Шкалы кабинета (Sphere.gs): частота 1 каждый день … 5 реже; важность 1–5. Слова человека переводим в число до записи.
  function parseFreq(text) {
    const t = norm(text);
    if (/(кажд\w* день|ежедневн|каждый вечер|живем вместе|живём вместе|дома каждый)/.test(t)) return 1;
    if (/(недел|еженедельн|по (понедельник|вторник|сред|четверг|пятниц|суббот|воскресень)|раз в неделю|выходн)/.test(t)) return 2;
    if (/(месяц|ежемесячн)/.test(t)) return 3;
    if (/(квартал|полгода|несколько раз в год|пару раз в год|раз в сезон|сезон)/.test(t)) return 4;
    if (/(раз в год|реже|редко|почти не|давно не)/.test(t)) return 5;
    const n = t.match(/(^|\s)([1-5])(\s|$)/); return n ? Number(n[2]) : null;
  }
  function parseImportance(text) {
    const t = norm(text);
    const n = t.match(/(^|\D)([1-5])(\D|$)/); if (n) return Number(n[2]);
    const w = { один: 1, единица: 1, два: 2, двойка: 2, три: 3, тройка: 3, четыре: 4, четверка: 4, пять: 5, пятерка: 5 };
    for (const k of Object.keys(w)) if (new RegExp("(^|\\s)" + k + "(\\s|,|\\.|$)").test(t)) return w[k];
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
      return { sheet: "СФЕРА", op: "update", id: gap.node, set: { [gap.field]: v }, said: text };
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
  /** Применить запись к снимку в памяти, чтобы следующий ответ её учёл (до новой публикации — с пометкой «со слов»). */
  function applyWrite(snap, w) {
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
      if (topic === "goals") addGoalsFromText(snap, w.row["Значение"], w.row["ID_факта"] || `new-${snap.facts.length + 1}`);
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
      if (g) {
        const old = g.id; g.id = w.row["ID"]; g.origin = { sheet: "ЦЕЛИ", id: g.id }; g[col] = w.row[col];
        const n = snap._byId[old]; if (n) { n.id = g.id; snap._byId[g.id] = n; }
        snap._factsBy[g.id] = (snap._factsBy[old] || []); for (const f of snap._factsBy[g.id]) f.node = g.id;
        for (const gp of snap.gaps || []) if (gp.node === old) { gp.node = g.id; gp.id = gp.id.replace(old, g.id); }
        if (w.gapId) w.gapId = w.gapId.replace(old, g.id);
      }
      node = w.row["ID"]; topic = "smart-" + col; text = w.row[col];
    } else if (w.sheet === "ЦЕЛИ") {
      node = w.id; const col = Object.keys(w.set)[0]; topic = "smart-" + col; text = w.set[col];
      const g = (snap.goals || []).find((x) => x.id === node); if (g) g[col] = text;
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
    if (n && /(видел|встрет|созвон|ездил|катал|были у|был у|обедал|ужинал)/.test(t)) {
      return { write: { sheet: "СРЕДА", op: "append", row: { "Ключ_сущности": key, "Блок": "Компаньон", "Слот": `встреча:${n.id}`, "Значение": cap(body), "Время_смысла": date || today, "Статус": "со слов", "Создан": today } }, echo: `${n.name}: встреча ${human(date || today)} — «${cap(body)}»` };
    }
    if (n && /(любит|увлека|интересу|занимается)/.test(t)) {
      const what = body.replace(/^.*?(любит|увлекается|интересуется|занимается)\s*/i, "");
      return { write: { sheet: "СРЕДА", op: "append", row: { "Ключ_сущности": key, "Блок": "Компаньон", "Слот": `интерес:${n.id}`, "Значение": what, "Время_смысла": "сейчас", "Статус": "со слов", "Создан": today } }, echo: `${n.name}: интересы — «${what}»` };
    }
    return { write: { sheet: "СРЕДА", op: "append", row: { "Ключ_сущности": key, "Блок": "Компаньон", "Слот": n ? `заметка:${n.id}` : "заметка", "Значение": cap(body), "Время_смысла": date || today, "Статус": "со слов", "Создан": today } }, echo: `${n ? n.name + ": " : ""}заметка «${cap(body)}»`, unknownPerson: !n && /(^|\s)с [А-ЯЁ]/.test(text) };
  }

  // ---------- сценарии ----------
  function addGoalsFromText(snap, text, factId) {
    const parts = String(text || "").split(/\n+|;\s*|\s*\d+[.)]\s+|\.\s+(?=[А-ЯЁA-Z])/).map((x) => x.replace(/^[-–—•\s]+|[.\s]+$/g, "").trim()).filter((x) => x.length >= 4);
    parts.forEach((title, i) => {
      if ((snap.goals || []).some((g) => norm(g.title) === norm(title))) return;
      const g = { id: `G-S-${factId}-${i + 1}`, title, S: "", M: "", A: "", R: "", T: "", deadline: null, status: "в работе", origin: { sheet: "СРЕДА", id: factId } };
      (snap.goals = snap.goals || []).push(g);
      const n = { id: g.id, kind: "goal", name: title, circle: -1, facet: "Эксперт", status: "со слов", attrs: { deadline: null }, _stems: [] };
      snap.nodes.push(n); snap._byId[g.id] = n;
      ["S", "M", "A", "R", "T"].forEach((k, j) => (snap.gaps = snap.gaps || []).push({ id: `GAP-${g.id}-${k}`, node: g.id, field: k, question: ["Что именно должно получиться по цели «%»?", "Как вы поймёте, что цель «%» достигнута: какое число или событие?", "Что у вас уже есть для цели «%» и чего не хватает?", "Зачем вам цель «%», что изменится?", "К какой дате цель «%» и какой первый шаг?"][j].replace("%", title), hint: "SMART", priority: 3 + j }));
    });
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
    const head = `Цель «${goal.title}»${goal.M ? `: ${goal.M}` : ""}${left != null ? `, до срока ${left} ${plural(left, "день", "дня", "дней")}` : ""}.`;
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
    let resort = RESORTS.find(([k]) => t.includes(k));
    if (!resort) {
      const place = snap.nodes.filter((n) => n.kind === "place").sort((a, b) => a.circle - b.circle)[0];
      resort = place && RESORTS.find(([k]) => norm(place.name).includes(k));
    }
    const fellow = people(snap).filter((n) => (n.attrs.interests || []).some((i) => synGroup(i.split(" ")[0]) === 3 || /лыж|склон|гор/.test(i)) || /(катаем|лыж|склон)/.test(norm(n.attrs.role + " " + n.attrs.where)))
      .sort((a, b) => a.circle - b.circle).slice(0, 3);
    const items = fellow.map((n) => ({ nodeId: n.id, title: `${n.name}`, why: [(n.attrs.interests || []).length ? `увлечения: ${n.attrs.interests.join(", ")}` : said(n.attrs.role), n.attrs.lastSeen ? `виделись ${human(n.attrs.lastSeen)}` : ""].filter(Boolean).join("; ") }));
    const who = fellow.map((n) => n.name).join(" и ");
    const ask = `${state.tripDays ? state.tripDays : "выходные"}, ${fellow.length + 1} взрослых, горные лыжи${fellow.some((n) => (n.attrs.interests || []).some((i) => /бан/.test(i))) ? ", баня" : ""}`;
    const handoff = resort ? { module: "companion-resort", resortId: resort[1], ask } : null;
    const text = (resort ? `Поездка в ${resort[2]}` : "Поездка в горы") + (who ? ` с людьми, которые разделяют ваше увлечение: ${who}.` : ".") + "\n" + items.map((it, i) => `${i + 1}. ${it.title}. Почему: ${dot(it.why)}`).join("\n") + (handoff ? `\nПлан на курорте соберёт Компаньон курорта по запросу «${ask}».` : "");
    return { kind: "trip", items, handoff, text };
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
      return { answer: gs.length ? "Ваши цели: " + gs.map((g) => `«${g.title}»${g.deadline ? ` к ${human(g.deadline)}` : ", без срока"}`).join("; ") + "." : "Целей пока нет.", nodes: gs.map((g) => g.id) };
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
    state.turns++;
    const t0 = Date.now();
    const intent = detectIntent(text, state);
    const res = { intent, answer: "", found: null, facts: [], nodes: [], scenario: null, writes: [], gap: null };
    const name = (snap.person.name || "").split(" ")[0];
    if (intent !== "gapAnswer" && intent !== "gapSkip") state.awaitingGap = null;

    if (intent === "injection") res.answer = "Я работаю только с вашей сферой: людьми, целями и планами, и отвечаю по вашим данным. Спросите о ком-то из близких или попросите собрать план.";
    else if (intent === "unclear") res.answer = "Не удалось расслышать. Повторите, пожалуйста.";
    else if (intent === "greeting") res.answer = `Здравствуйте${name ? ", " + name : ""}! Я помню ваших людей, цели и встречи. Могу ответить, когда вы с кем виделись, собрать план недели с людьми, шаг к цели или поездку. А если скажете «спроси меня», задам пару вопросов, чтобы знать вас лучше.`;
    else if (intent === "sensitive") res.answer = "О здоровье, деньгах и взглядах других людей я не спрашиваю и не записываю. Могу записать, что вы виделись, где и о чём договорились.";
    else if (intent === "confirm" || intent === "reject") {
      const p = state.pending; state.pending = null;
      if (intent === "confirm") { applyWrite(snap, p.write); res.writes.push(p.write); state.writes.push(p.write); res.answer = "Записано." + (p.unknownPerson ? " Этого человека пока нет в вашей сфере: добавить его, когда будет минута, можно в «Мой мир»." : ""); }
      else res.answer = "Хорошо, не записываю.";
    } else if (intent === "capture") {
      const c = capture(snap, text, state.today);
      state.pending = c;
      res.answer = `Записать: ${c.echo}? Скажите «да» или «нет».`;
      res.found = "pending";
    } else if (intent === "gapAnswer") {
      const gap = state.awaitingGap; state.awaitingGap = null;
      const w = Object.assign(writeForGap(snap, gap, text.trim(), state.today), { gapId: gap.id });
      if (w.retry) { state.awaitingGap = gap; res.answer = `Не получилось понять ответ как число по шкале. ${w.hint}`; res.speech = toSpeech(res.answer); res.gap = gap; res.log = { intent, found: null, session: state.session, turn: state.turns }; res.cacheKey = null; return { state, result: res }; }
      delete w.retry; delete w.hint;
      applyWrite(snap, w); res.writes.push(w); state.writes.push(w);
      const next = nextGap(snap, state);
      res.answer = next ? askGap(next, state, "Записано.") : "Записано. Больше вопросов у меня пока нет.";
      res.gap = next;
    } else if (intent === "gapSkip" || intent === "askMe") {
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
    res.speech = toSpeech(res.answer);
    res.cacheKey = ["fact", "summary"].includes(intent) && res.found === "yes" ? `${snap.version}:${norm(text).replace(/[^a-zа-я0-9 ]/g, "").replace(/\s+/g, " ").trim()}` : null;
    res.log = { ts: opts.now || null, session: state.session, turn: state.turns, input: text, intent, found: res.found, nodes: res.nodes, facts: res.facts.map((f) => f.id), writes: res.writes.length, ms: Date.now() - t0, from: "core", version: snap.version };
    return { state, result: res };
  }

  return { respond, prepare, detectIntent, factAnswer, capture, applyWrite, writeForGap, weekScenario, goalScenario, connectScenario, tripScenario, summary, verifyNumbers, toSpeech, tokens, parseWhen };
});
