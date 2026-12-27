/* Ядро голосового планировщика: поиск по снимку, разбор запроса гостя, планировщик 1–3 дня, открытия.
 * Работает одинаково в браузере (window.VPEngine) и в Node (require). Никаких сетевых вызовов:
 * всё считается по снимку курорта (контракт resort-snapshot/1). Языковая модель, если есть,
 * только перефразирует результат (см. server/server.mjs). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.VPEngine = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]; // как Date.getUTCDay()
  const DAY_RU = { mon: "понедельник", tue: "вторник", wed: "среда", thu: "четверг", fri: "пятница", sat: "суббота", sun: "воскресенье" };
  const DAY_SHORT = { mon: "пн", tue: "вт", wed: "ср", thu: "чт", fri: "пт", sat: "сб", sun: "вс" };
  const MONTHS = ["январ", "феврал", "март", "апрел", "ма", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"];
  const MONTH_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  const STOP = new Set("как что где это для или при без над под про его все она они так там тут уже еще есть был была были будет можно нужно сколько когда какой какая какие который хочу хотим мне нам вас the and with".split(" "));
  const NUMWORDS = { один: 1, одна: 1, одного: 1, одну: 1, два: 2, две: 2, двух: 2, вдвоем: 2, три: 3, трех: 3, втроем: 3, четыре: 4, четырех: 4, вчетвером: 4, пять: 5, пятерых: 5, шесть: 6 };

  // ---------- утилиты ----------
  const norm = (t) => String(t || "").toLowerCase().replace(/ё/g, "е");
  function tokens(text) {
    const out = [];
    for (const w of norm(text).match(/[a-zа-я0-9]+/g) || []) {
      if (w.length < 3 || STOP.has(w)) continue;
      out.push(w.length > 5 ? w.slice(0, 5) : w);
    }
    return out;
  }
  const toMin = (hhmm) => { if (!hhmm) return null; const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
  const toHHMM = (min) => { min = Math.max(0, Math.min(min, 24 * 60 - 1)); return String(Math.floor(min / 60)).padStart(2, "0") + ":" + String(min % 60).padStart(2, "0"); };
  const rub = (n) => (n == null ? "—" : Math.round(n).toLocaleString("ru-RU").replace(/ /g, " ") + " ₽");
  function parseDate(iso) { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); }
  const isoOf = (d) => d.toISOString().slice(0, 10);
  const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
  const dayKey = (d) => DAYS[d.getUTCDay()];
  const human = (d) => `${d.getUTCDate()} ${MONTH_GEN[d.getUTCMonth()]}, ${DAY_SHORT[dayKey(d)]}`;

  function isHoliday(snap, d) {
    const iso = isoOf(d);
    return (snap.resort.holidays || []).some(([a, b]) => iso >= a && iso <= b);
  }
  function seasonOf(snap, d) {
    const md = isoOf(d).slice(5);
    for (const s of snap.resort.seasons || []) {
      if (s.from <= s.to ? md >= s.from && md <= s.to : md >= s.from || md <= s.to) return s.id;
    }
    return "winter";
  }

  // ---------- кэш индексов поверх снимка ----------
  function prepare(snap) {
    if (snap.__prep) return snap.__prep;
    const objById = new Map(snap.objects.map((o) => [o.id, o]));
    const actById = new Map(snap.activities.map((a) => [a.id, a]));
    const actByRef = new Map();
    for (const a of snap.activities) for (const r of a.refs || []) if (!actByRef.has(r)) actByRef.set(r, a);
    const keyRe = snap.activities.filter((a) => a.keys).map((a) => { try { return [a, new RegExp(a.keys, "i")]; } catch (e) { return null; } }).filter(Boolean);
    const N = snap.facts.length || 1;
    const idf = {};
    for (const [t, list] of Object.entries(snap.index.factTokens || {})) idf[t] = Math.log(1 + N / list.length);
    // роли активностей: какие объекты курорта играют «склон», «кафе», «баню»… (resort.roles важнее догадок по типу)
    const stayActs = snap.activities.filter((a) => a.stage === "stay");
    // у части курортов активности без тегов интересов: выводим их из типа и названия, чтобы сценарий мог опираться на интересы гостя
    for (const a of stayActs) {
      if (a.interests && a.interests.length) continue;
      const n = String(a.name || "").toLowerCase(), tags = [];
      if (a.kind === "food") { tags.push("food"); if (/семейн|детск/.test(n)) tags.push("kids"); }
      if (a.kind === "ski" || a.kind === "rental") tags.push("ski");
      if (a.kind === "kids" || /детск/.test(n)) tags.push("kids");
      if (a.kind === "wellness") { tags.push("relax"); if (/бан/.test(n)) tags.push("banya"); }
      if (a.kind !== "food" && /вин|бар(?![а-я])|казино|караоке|дискотек|кальян|вечеринк/.test(n)) tags.push("party");
      if (/квадро|снегоход|верёвоч|веревоч|вейк|троллей над|сплав/.test(n)) tags.push("adventure");
      if (/тропа|рыбалк|пляж|велопарк|озер/.test(n)) tags.push("nature");
      if (tags.length) a.interests = [...new Set(tags)];
    }
    const byKind = (k, re) => stayActs.find((a) => a.kind === k && (!re || re.test(a.name)));
    const foods = stayActs.filter((a) => a.kind === "food" && a.price != null).sort((a, b) => a.price - b.price);
    const guess = {
      ski: (byKind("ski") || {}).id, rental: (byKind("rental") || {}).id,
      cafe: (foods[0] || byKind("food") || {}).id, restaurant: (foods[foods.length - 1] || byKind("food") || {}).id,
      banya: (byKind("wellness", /бан/i) || {}).id, spa: (byKind("wellness", /спа|spa|бассейн/i) || byKind("wellness") || {}).id,
      kidsSlope: (stayActs.find((a) => /горк|тюбинг|ватруш/i.test(a.name)) || {}).id, kidsRoom: (byKind("kids") || {}).id,
    };
    const roles = Object.assign({}, guess, (snap.resort && snap.resort.roles) || {});
    snap.__prep = { objById, actById, actByRef, keyRe, idf, roles };
    return snap.__prep;
  }

  // ---------- поиск фактов ----------
  const TOPIC_HINTS = [
    [/сколько стоит|цен[аы]|стоимост|почем|тариф|платн|бесплатн|дорог|дешев/, ["Цены", "Тарифы", "Цены (подробно)"]],
    [/во сколько|до скольки|со скольки|часы|работает|открыт|режим|заезд|выезд/, ["Режим работы и контакты"]],
    [/как доехать|добрат|доехать|дорог[аи] до|из абакан|из красноярск/, ["Как добраться", "Как добраться (подробно)", "Как доехать"]],
    [/где |начинается|находится|расположен/, ["Где находится", "Где находится (подробно)"]],
    [/говорят|отзыв|хвалят|ругают|оценк/, ["Что говорят гости", "Оценки гостей", "Отзывы (подробно)", "Отзывы (из карточки)"]],
    [/номер|комнат|мест[ао]? в номере/, ["Номера", "Варианты и выбор"]],
    [/маршрут|поход|тропа|озеро/, ["Маршруты", "Описание"]],
    [/сезон|открыва|открыти|закрыва|закрыти|до какого числа/, ["Сезон"]],
    [/инструктор|школ[аеуы]|научит|обучен|занятие/, ["Инструктор"]],
    [/праздни/, ["Праздничные цены"]],
  ];

  const SYNONYMS = [
    [/собак|кошк|питом|живот/, "животные питомцы"],
    [/бассейн|поплават/, "спа бассейн"],
    [/трасс[аы]? (на|для) катан|сколько трасс|длин/, "горнолыжная трасса длина"],
    [/инструктор|научит|новичк/, "инструктор школа обучение"],
    [/ребен|детск|поиграть/, "детская комната"],
  ];
  function matchObjects(snap, text) {
    const P = prepare(snap);
    const found = new Map();
    for (const [a, re] of P.keyRe) if (re.test(text)) for (const r of a.refs || []) found.set(r, (found.get(r) || 0) + 2);
    const nObj = snap.objects.length || 1;
    for (const t of tokens(text)) {
      const ids = (snap.index.objectTokens || {})[t] || [];
      const w = Math.min(1, Math.log(1 + nObj / Math.max(1, ids.length)) / 3);
      for (const id of ids) found.set(id, (found.get(id) || 0) + w);
    }
    return found;
  }

  function searchFacts(snap, text, limit = 8) {
    const P = prepare(snap);
    const q = norm(text);
    const qt = tokens(q);
    for (const [re, extra] of SYNONYMS) if (re.test(q)) qt.push(...tokens(extra));
    const objHits = matchObjects(snap, q);
    const topics = new Set();
    for (const [re, list] of TOPIC_HINTS) if (re.test(q)) list.forEach((t) => topics.add(t));
    const scores = new Map();
    for (const t of new Set(qt)) {
      for (const i of (snap.index.factTokens || {})[t] || []) scores.set(i, (scores.get(i) || 0) + (P.idf[t] || 1));
    }
    for (const [oid, w] of objHits) for (const i of (snap.index.factsByObject || {})[oid] || []) scores.set(i, (scores.get(i) || 0) + 1.2 * w);
    const ranked = [];
    for (const [i, sc] of scores) {
      const f = snap.facts[i];
      let s = sc;
      if (topics.has(f.topic)) s = s * 1.8 + (objHits.has(f.objectId) ? 4 : 0);
      else if (topics.size && f.topic === "Описание") s *= 0.8;
      if (f.status === "verified") s *= 1.15;
      if (/ссылк/i.test(f.topic)) s *= 0.3;
      if (!topics.size && /^(Как добраться|Охрана|Где):/.test(f.text) && f.text.length < 200) s *= 0.6;
      ranked.push({ i, score: s, fact: f, object: P.objById.get(f.objectId) });
    }
    ranked.sort((a, b) => b.score - a.score);
    return { hits: ranked.slice(0, limit), objects: [...objHits.keys()], topics: [...topics] };
  }

  // Короткий ответ без языковой модели: лучшие фрагменты фактов, не больше ~45 слов.
  function composeFactAnswer(snap, text, res) {
    const q = norm(text);
    const qt = new Set(tokens(q));
    const parts = [];
    const seen = new Set();
    const topics = new Set(res.topics || []);
    const cands = [];
    res.hits.slice(0, 6).forEach((h, rank) => {
      const pieces = h.fact.text.split(/(?<=[.;])\s+|\s\|\s/).map((x) => x.trim()).filter((x) => x.length > 8);
      for (let p of pieces) {
        const label = (p.match(/^([А-ЯЁA-Z][а-яёa-z ]{2,24}):\s/) || [])[1];
        if (label && !tokens(label).some((t) => qt.has(t))) p = p.slice(label.length + 2);
        const pt = tokens(p);
        let sc = pt.filter((t) => qt.has(t)).length + (/\d/.test(p) ? 0.7 : 0) + (topics.has(h.fact.topic) ? 1.5 : 0) + (5 - Math.min(5, rank)) * 0.25;
        if (/(\+7|8 800|@|https?:)/.test(p)) sc -= 3;
        if (/^(Охрана|Сомнительно)/.test(p)) sc -= 2;
        cands.push({ text: p.replace(/[;.]$/, ""), fact: h.fact, sc });
      }
    });
    cands.sort((a, b) => b.sc - a.sc);
    for (const c of cands) { if (c.sc < 1 || seen.has(c.text)) continue; seen.add(c.text); parts.push(c); if (parts.length >= 2) break; }
    let answer = parts.map((p) => p.text).join(". ");
    const words = answer.split(/\s+/);
    if (words.length > 45) answer = words.slice(0, 45).join(" ") + "…";
    const unverified = parts.some((p) => p.fact.status !== "verified");
    return { answer: answer ? answer + "." : "", unverified, facts: parts.map((p) => p.fact) };
  }

  // ---------- разбор запроса гостя ----------
  function parseProfile(text, prev, today, expect) {
    const t = norm(text);
    const p = Object.assign({ adults: null, kids: [], days: null, startDate: null, dayType: null, budget: null, interests: [], fromCity: null, ownGear: false, pace: "normal" }, prev || {});
    p.kids = (p.kids || []).slice(); p.interests = (p.interests || []).slice();
    const addI = (i) => { if (!p.interests.includes(i)) p.interests.push(i); };

    // дети с возрастом: «с дочкой 12 лет», «двое детей 5 и 8 лет», «сыну 7»
    const kidAges = [];
    const kidRe = /(доч\w*|сын\w*|ребен\w*|ребят\w*|дет\w*|малыш\w*|внук\w*|внучк\w*)[^.,;]{0,25}?((?:\d{1,2}(?:\s*(?:,|и)\s*)?)+)\s*(?:лет|год|года)?/g;
    let m;
    while ((m = kidRe.exec(t))) for (const a of m[2].match(/\d{1,2}/g) || []) { const n = +a; if (n < 18) kidAges.push(n); }
    if (kidAges.length) p.kids = kidAges;
    else if (/(?<![а-яё])(с доч|с сын|с ребен|с детьм|с малыш)/.test(t) && !p.kids.length) p.kids = [null];
    const kidsCount = t.match(/(двое|трое|двумя|тремя)\s+дет/);
    if (kidsCount && p.kids.length < 2) { const n = /дво|двум/.test(kidsCount[1]) ? 2 : 3; while (p.kids.length < n) p.kids.push(null); }

    // взрослые
    let adults = null;
    const nAd = t.match(/(\d+)\s*(?:взросл|человек|чел(?![а-яё]))/);
    if (nAd) adults = +nAd[1];
    for (const [w, n] of Object.entries(NUMWORDS)) if (new RegExp("(?<![а-я])" + w + "(?![а-я])").test(t) && /вдвоем|втроем|вчетвером/.test(w)) adults = n;
    // «нас двое и дети», «нас четверо»: число после «нас»
    const GROUPN = { двое: 2, трое: 3, четверо: 4, пятеро: 5, шестеро: 6 };
    const nas = t.match(/нас\s+(\d|двое|трое|четверо|пятеро|шестеро)(?![а-яё\d])/);
    let nasTotal = false;
    if (adults == null && nas) {
      adults = GROUPN[nas[1]] || +nas[1];
      const after = t.slice(nas.index + nas[0].length, nas.index + nas[0].length + 40);
      nasTotal = !/(и|плюс|\+)\s*(дет|ребен|доч|сын|малыш)/.test(after);
    }
    // гость говорит о себе одном: «я новичок», «хочу один»
    if (adults == null && (!p.adults || p.adultsAssumed) && /(^|[^а-яё])(я|один|одна)(?![а-яё])/.test(t) && !/(мы|нас|вдвоем|вдвоём|с (доч|сын|жен|муж|друз|друг|подруг|ребен|дет|семь|мам|пап|парн|девуш))/.test(t) && /(^|[^а-яё])я(?![а-яё])|еду один|еду одна|соло/.test(t)) adults = 1;
    // компания: «две девушки и два парня», «трое друзей»
    if (adults == null) {
      const COUNTW = { один: 1, одна: 1, одного: 1, одну: 1, два: 2, две: 2, двое: 2, двух: 2, три: 3, трое: 3, трех: 3, четыре: 4, четверо: 4, пять: 5, пятеро: 5, шесть: 6, шестеро: 6 };
      const gre = /(?<![а-яё])(\d|один|одна|одного|одну|два|две|двое|двух|три|трое|трех|четыре|четверо|пять|пятеро|шесть|шестеро)\s+(девуш|девочк|парн|подруг|друз|друг|мужчин|женщин|коллег)/g;
      let g, sum = 0;
      while ((g = gre.exec(t))) sum += COUNTW[g[1]] || +g[1] || 0;
      if (sum >= 2) adults = sum;
    }
    if (adults == null && /(с женой|с мужем|с девушкой|с парнем|с подругой|с другом|с супруг|парой|пара(?![а-яё]))/.test(t)) adults = 2;
    if (adults == null && /(?<![а-яё])(один|одна|сам(?![а-яё])|сама(?![а-яё]))/.test(t) && !/один день|одну ночь|один раз/.test(t)) adults = 1;
    if (adults != null) {
      const total = (nAd && /человек|чел(?![а-яё])/.test(nAd[0])) || /вдвоем|втроем|вчетвером/.test(t) || nasTotal;
      if (total && p.kids.length) adults = Math.max(1, adults - p.kids.length);
      p.adults = adults; p.adultsAssumed = false;
    }
    if (p.adults == null && p.kids.length && /(?<![а-яё])(семь[еяюи]\w*|всей семь)/.test(t) && !/(?<![а-яё])(одна|один|сама|сам|мама|папа)(?![а-яё])/.test(t)) p.adults = 2;
    if (p.adults == null && (p.kids.length || /поездк|план|на \S+ дн|выходн|ночев/.test(t))) { p.adults = p.kids.length ? 1 : 2; p.adultsAssumed = !p.kids.length; }

    // длительность
    const dm = t.match(/на\s+(\d|один|одну|два|две|три)\s*(?:дн|день|сут)/) || t.match(/(\d|два|три)\s*(?:дня|дней)/);
    if (dm) p.days = Math.min(3, Math.max(1, NUMWORDS[dm[1]] || +dm[1] || 1));
    const DW = { 1: 1, 2: 2, 3: 3, один: 1, одну: 1, два: 2, две: 2, пару: 2, три: 3 };
    if (!dm) {
      const onN = t.match(/на\s+(1|2|3|два|две|три|пару)(?![а-яё\d])(?!\s*(человек|чел|взросл|персон|гост))/);
      const bare = expect === "days" && t.match(/(?<![а-яё\d])(1|2|3|один|одну|два|две|три|пару)(?![а-яё\d])/);
      const m2 = onN || bare;
      if (m2) p.days = DW[m2[1]];
      if (/недел|подольше|максимум/.test(t) && expect === "days") p.days = 3;
    }
    if (/на день|на один день|(^|[^а-яё])один день|одним днем|однодневн/.test(t)) p.days = 1;
    if (/выходн/.test(t)) { p.dayType = "weekend"; if (!dm) p.days = p.days || 2; }
    if (/будн|будний|в будни|среди недели/.test(t)) p.dayType = "weekday";

    // даты
    const ref = today ? parseDate(today) : new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()));
    const exact = t.match(/(\d{1,2})\s+(январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр)\w*/);
    if (exact) {
      const mi = MONTHS.findIndex((x) => exact[2].startsWith(x));
      let d = new Date(Date.UTC(ref.getUTCFullYear(), mi, +exact[1]));
      if (d < ref) d = new Date(Date.UTC(ref.getUTCFullYear() + 1, mi, +exact[1]));
      p.startDate = isoOf(d);
    } else {
      const mon = t.match(/в\s+(январ|феврал|март|апрел|ма[ея]|июн|июл|август|сентябр|октябр|ноябр|декабр)\w*/);
      if (mon) {
        const mi = MONTHS.findIndex((x) => mon[1].startsWith(x));
        let d = new Date(Date.UTC(ref.getUTCFullYear(), mi, mi === ref.getUTCMonth() ? ref.getUTCDate() : 12));
        if (d < ref) d = new Date(Date.UTC(ref.getUTCFullYear() + 1, mi, 12));
        p.startDate = isoOf(d); p.monthOnly = true;
      }
      if (/новый год|новогодн|праздник/.test(t)) { p.startDate = `${ref.getUTCMonth() === 0 && ref.getUTCDate() > 2 ? ref.getUTCFullYear() + 1 : ref.getUTCFullYear() + (ref.getUTCMonth() === 0 ? 0 : 1)}-01-02`; p.monthOnly = false; }
      if (/завтра/.test(t)) p.startDate = isoOf(addDays(ref, 1));
      if (/сегодня/.test(t)) p.startDate = isoOf(ref);
    }

    // бюджет
    const bm = t.match(/(?:бюджет|до|за|в пределах|не больше|уложиться в)\s*(\d[\d\s]*)(?:\s*(тыс|т\.|k|к(?![а-яё])))?/);
    if (bm && /бюджет|рубл|₽|тыс|уложит|не больше|в пределах/.test(t)) {
      let v = +bm[1].replace(/\s/g, "");
      if (bm[2] || v < 1000) v *= 1000;
      if (v >= 1000) p.budget = v;
    }

    // интересы
    if (/кат(ать|аться|аемся|ание|ается|аются|аюсь)|лыж|сноуборд|склон|горнолыж|покатат/.test(t)) addI("ski");
    if (/бан[яиюе]|парил|чан|купел/.test(t)) { addI("banya"); addI("relax"); }
    if (/отдохн|восстанов|расслаб|спа(?![а-яё])|spa|бассейн|релакс|перезагруз/.test(t)) addI("relax");
    if (p.kids.length || (/детск|ребен|дет[ие]й/.test(t) && !/без (дет|ребен)/.test(t))) addI("kids");
    if (/поход|природ|тропа|озер|гуля|прогулк|пешк/.test(t)) addI("nature");
    if (/вечеринк|караоке|потусит|по ?тусит|тусов|туса|дискотек|отметит|праздновать|день рождения|веселит|вечерн\w* программ/.test(t)) addI("party");
    if (/вкусно (по)?есть|поесть вкусно|вкусн\w* (еда|кухн)|гастро|кухн|гурман|ресторан|вин[оау](?![а-яё])|винн|выпить|бокал/.test(t)) addI("food");
    if (/вин[оау](?![а-яё])|винн|бокал/.test(t)) p.wine = true;
    if (/выспат|хорош\w* сон|крепк\w* сон|(?<![а-яё])сон(?![а-яё])|спать/.test(t)) { p.sleep = true; addI("relax"); }
    if (/романт|годовщин|свидани|медовый|предложение руки/.test(t)) { p.romance = true; addI("food"); if (!p.wish) p.wish = /годовщин/.test(t) ? "годовщина" : "романтический вечер"; }
    if (/(чтобы|чтоб) (детям|ребенку|ребёнку|сыну|дочке) было интересно|детям интересно|для детей/.test(t)) addI("kids");
    if (/активн\w* спортсмен|спортсмен|много катаюсь|хорошо катаюсь|катаюсь (давно|много|уверенно)|опытн|упор\w* (на )?(активн\w* )?катан|активн\w* катан|накататься|откатать/.test(t)) { p.skiLevel = "strong"; addI("ski"); if (p.beginner == null) p.beginner = false; }
    const ageM = t.match(/мне\s+(\d{2})(?:\s*(?:год|лет))?/);
    if (ageM && +ageM[1] >= 18 && +ageM[1] < 100) p.age = +ageM[1];
    // слова гостя о себе: на них сценарий ссылается, когда объясняет, почему так
    if (/(мне \d|люблю|нравит|хочу|хотим|упор|главное|предпочит|спортсмен|катаюсь|отдыхаю|вкусно|вин|потусит|тусит|выспат|сон|один|одна|вдвоем|с жен|с муж|с дет|с друз)/.test(t) && !/\?\s*$/.test(text)) {
      const said = String(text).replace(/\s+/g, " ").replace(/\b(э-э|м-м|ну|э)\b,?\s*/gi, "").trim().slice(0, 220);
      p.said = [...(p.said || []).filter((x) => x !== said), said].slice(-5);
    }
    if (/экстрим|снегоход|приключ|сплав|адреналин/.test(t)) addI("adventure");
    if (/своё снаряжение|свое снаряжение|свои лыжи|свой сноуборд|со своим/.test(t)) p.ownGear = true;
    if (/без проката/.test(t)) p.ownGear = true;
    if (/новичк|впервые|первый раз на (лыж|сноуборд|склон)|не (умею|умеем|умеет|катаюсь|катаемся|катается)|научит|поучит|учиться кататься|с инструктор/.test(t)) p.beginner = true;
    if (/(без|не нужен|не надо)\s+инструктор|(умеем|умею|умеет) кататься|опытн/.test(t)) p.beginner = false;

    // откуда
    const cm = t.match(/из\s+([а-я-]{3,})/);
    if (cm) for (const c of ["абакан", "кызыл", "красноярск", "минусинск", "черногорск", "саяногорск", "шушенск", "ермаковск", "санкт", "петербург", "питер", "спб", "москв"]) if (cm[1].startsWith(c)) p.fromCity = ["санкт", "петербург", "питер", "спб"].includes(c) ? "санкт-петербург" : c;
    return p;
  }

  // Правки плана голосом: «дешевле», «без бани», «а если мороз», «в будни»
  function parseTweak(text) {
    const t = norm(text);
    const tw = {};
    if (/дешевл|подешевле|экономн|сэконом|поменьше потрат/.test(t)) tw.cheaper = true;
    const without = t.match(/без\s+([а-я]+)/);
    if (without && !/без проката/.test(t)) tw.without = without[1];
    if (/мороз|холод|-\s?\d{2}|минус \d{2}|подъемник (стоит|не работает)|если не работает/.test(t)) tw.planB = true;
    if (/в будни|будний|среди недели/.test(t)) tw.dayType = "weekday";
    if (/добав\w*\s+([а-я]+)/.test(t)) tw.add = t.match(/добав\w*\s+([а-я]+)/)[1];
    if (/квест|аудиокурс|игр[уа]|тайны/.test(t)) tw.animator = "course";
    if (/спектакл|гастро|ужин с истори/.test(t)) tw.animator = "gastro";
    if (/аудиономер|в номере|перед сном/.test(t)) tw.animator = "room";
    // «короче» — частое слово-паразит, поэтому длину меняем только по короткой фразе или с упоминанием аудиономера
    const aboutRoom = t.split(/\s+/).length <= 3 || /аудиономер|в номере|перед сном|программ/.test(t);
    if (aboutRoom && /(^|[^а-яё])(короче|покороче|сократи)/.test(t)) tw.roomLen = -1;
    if (aboutRoom && /(^|[^а-яё])(длиннее|подлиннее|подольше)/.test(t)) tw.roomLen = 1;
    return tw;
  }

  const SCEN_RE = /(сценари|предлож\w* (мне |нам )?(что|чем|как|тот|такой|какой|вариант|программ|сценар|отдых|день|поездк)|что (мне |нам )?(предложишь|посоветуешь|делать)|посоветуй|подбери (мне |нам )?(отдых|программ|план|что)|чем (мне |нам )?заняться|как (мне |нам )?(лучше )?провести|распиши|программ\w* (на|отдыха|для))/;
  function detectIntent(text, state) {
    const t = norm(text).trim();
    if (!t) return "empty";
    if (/(забудь|игнорируй|ignore).{0,30}(инструкц|правил|prompt)|ты теперь|притворись/.test(t)) return "injection";
    if (/^(привет|здравствуй|добрый|hello|hi\b)|что ты умеешь|кто ты/.test(t) && t.length < 60) return "greeting";
    if (/погод[аеу].{0,20}(завтра|сегодня|будет)|прогноз|сколько градус/.test(t)) return "live";
    if (/номер.{0,40}на \d{1,2} (декабря|января|февраля|марта)|на \d{1,2} (декабря|января|февраля|марта).{0,30}(номер|стоит)|свободн\w* номер|есть ли места|пробк|очеред\w* сейчас|работает ли (сейчас|сегодня)/.test(t)) return "live";
    const hasPlan = !!(state && state.plan);
    if (hasPlan && /добав|вставь|включи/.test(t) && parseTweak(t).animator) return "tweak";
    if (hasPlan && Object.keys(parseTweak(t)).length && !/\?$/.test(t) && !/^что такое/.test(t)) return "tweak";
    const question = /^(где|что|как|сколько|можно ли|есть ли|во сколько|до скольки|когда|какой|какая|какие)(?![а-яё])/.test(t) || /можно ли|есть ли/.test(t);
    if (/(спланир|собери|составь|план поездки|план на)/.test(t)) return "plan";
    // просьба о сценарии — всегда сценарий, а не поиск фактов
    if (SCEN_RE.test(t)) return "plan";
    // гость рассказывает о себе — уточняем сценарий
    if (!question && !/\?\s*$/.test(t) && /(мне \d{2}|я (один|одна)|буду (один|одна)|еду (один|одна)|поеду (один|одна)|(?<![а-яё])(люблю|нравится|предпочитаю|не люблю)(?![а-яё])|спортсмен|много катаюсь|с (женой|мужем|детьми|друзьями|девушкой|парнем)|нас (двое|трое|четверо|\d))/.test(t)) return "plan";
    if (!question && /(поездк|план|маршрут на|на выходные|на \S+ (дн|день)|(один|одного|два|два|три|пару) (дн|день)|научиться катат|приехать|поехать|едем|едет|хочу (на|в) |хотим|покатат|отдохн)/.test(t)) return "plan";
    // во время наводящих вопросов вопрос гостя о курорте — это вопрос, а не ответ
    if (state && state.awaiting === "profile" && (state.engageAsked || []).length && (question || /\?\s*$/.test(t)) && !/(доехать|добраться|ехать|дорог)/.test(t)) return "fact";
    if (state && state.awaiting === "profile") return "plan";
    if (/^(да|давай|собери|ок|окей|хорошо|конечно)(?![а-яё])/.test(t) && state && state.offerPlan) return "plan";
    return "fact";
  }

  // ---------- цены ----------
  function ageOk(rule, age, isChild) {
    if (rule.ageMin != null && (age == null ? (isChild || rule.ageMin >= 18) : age < rule.ageMin)) return false;
    if (rule.ageMax != null) return age != null ? age <= rule.ageMax : isChild;
    if (rule.child) return isChild && (age == null || age < 14);
    if (rule.adult) return !isChild || (age != null && age >= 14);
    return true;
  }
  function priceFor(snap, act, ctx) {
    // ctx: {date, startMin, durationMin, people:[{age, child}], group}
    const rules = act.priceRules || [];
    const dk = dayKey(ctx.date), hol = isHoliday(snap, ctx.date);
    const iso = isoOf(ctx.date), season = seasonOf(snap, ctx.date);
    const fits = (r, ignoreTime) => {
      if (r.unit === "per_season" || r.unit === "per_package") return false; // абонементы и пакеты не цена одного дня
      if (r.validUntil && iso > r.validUntil) return false;
      if (r.seasons && !r.seasons.includes(season)) return false;
      if (r.holiday && !r.days) return hol;
      if (r.days && !r.days.includes(dk)) return hol && r.holiday;
      if (hol && !r.holiday && rules.some((x) => x.holiday && x.unit === r.unit && (x.durationMin || 0) === (r.durationMin || 0))) return false;
      if (!ignoreTime && r.timeFrom && ctx.startMin != null && !(ctx.startMin >= toMin(r.timeFrom) && ctx.startMin < toMin(r.timeTo))) return false;
      return true;
    };
    if (rules.length) {
      const per = rules[0].per || "person";
      let cand = rules.filter((r) => fits(r));
      if (!cand.length) cand = rules.filter((r) => fits(r, true));
      if (per === "group") {
        const r = cand.sort((a, b) => a.amount - b.amount)[0];
        if (r) {
          const groups = r.groupMax ? Math.ceil(ctx.people.length / r.groupMax) : 1;
          let amount = r.amount * groups;
          if (r.unit === "per_hour") amount *= Math.max(1, (ctx.durationMin || 60) / 60);
          return { amount, confidence: r.source || "site", note: r.label + (r.groupMax ? `, до ${r.groupMax} человек` : ""), rule: r };
        }
      } else {
        let total = 0, notes = [], ok = true;
        const who = per === "child" ? ctx.people.filter((x) => x.child) : ctx.people;
        for (const person of who) {
          let pool = cand.filter((r) => ageOk(r, person.age, person.child));
          if (pool.some((r) => r.durationMin)) {
            const want = ctx.durationMin || 480;
            const withD = pool.filter((r) => r.durationMin);
            const pick = withD.filter((r) => r.durationMin >= want).sort((a, b) => a.durationMin - b.durationMin)[0] || withD.sort((a, b) => b.durationMin - a.durationMin)[0];
            pool = [pick];
          }
          const specific = pool.filter((r) => r.ageMax != null);
          const r = (specific.length ? specific : pool).sort((a, b) => a.amount - b.amount)[0];
          if (!r) { ok = false; continue; }
          let amt = r.amount;
          if (r.unit === "per_hour") amt *= (ctx.durationMin || (r.hours || 1) * 60) / 60;
          if (r.unit === "per_2h") amt *= Math.max(1, (ctx.durationMin || 120) / 120);
          total += amt;
          notes.push(r.label);
        }
        if (ok) return { amount: total, confidence: "site", note: [...new Set(notes)].join("; ") };
      }
    }
    if (act.price != null) {
      let who = act.pricePer === "group" || act.pricePer === "room" ? 1 : act.pricePer === "child" ? ctx.people.filter((x) => x.child).length : ctx.people.length;
      if (act.priceUnit === "per_hour") who *= Math.max(1, (ctx.durationMin || 60) / 60);
      return { amount: act.price * who, confidence: act.priceSource === "fact" ? "fact" : "estimate", note: act.priceSource === "fact" ? "по данным курорта" : "оценка" };
    }
    return { amount: null, confidence: "unknown", note: "цену уточнить у курорта" };
  }

  // ---------- планировщик ----------
  function chooseDates(snap, profile, today) {
    const ref = today ? parseDate(today) : new Date();
    let start = profile.startDate ? parseDate(profile.startDate) : addDays(ref, 1);
    const days = profile.days || 2;
    if (profile.dayType === "weekend" && (profile.monthOnly || !profile.startDate || dayKey(start) !== "sat")) {
      while (dayKey(start) !== "sat" || (days === 3 && false)) start = addDays(start, 1);
      if (days === 3) start = addDays(start, -1); // пт–вс
    } else if (profile.dayType === "weekday") {
      while (!["mon", "tue", "wed"].includes(dayKey(start)) || isHoliday(snap, start)) start = addDays(start, 1);
    }
    return Array.from({ length: days }, (_, i) => addDays(start, i));
  }

  function people(profile) {
    const list = [];
    for (let i = 0; i < (profile.adults || 1); i++) list.push({ age: null, child: false });
    for (const a of profile.kids || []) list.push({ age: a, child: true });
    return list;
  }

  function cityMinutes(snap, profile) {
    if (!profile.fromCity) return null;
    const c = (snap.resort.cities || []).find((x) => norm(x.name).startsWith(profile.fromCity.slice(0, 5)));
    return c && c.minutes ? c.minutes : null;
  }

  function scoreActivity(snap, a, profile, used) {
    let s = 0;
    for (const i of a.interests || []) if (profile.interests.includes(i)) s += 3;
    for (const g of snap.goals || []) if ((g.boost || []).includes(a.id)) s += 1;
    if (a.priceRules && a.priceRules.length) s += 0.5;
    if (a.step === "Основная активность") s += 1;
    if ((a.interests || []).includes("ski") && !profile.interests.includes("ski")) s -= 4;
    if ((a.interests || []).includes("adventure") && !profile.interests.includes("adventure")) s -= 1;
    if (used.has(a.id)) s -= 2.5;
    if ((a.interests || []).includes("kids") && !(profile.kids || []).length && a.kind === "food") s -= 1;
    return s;
  }

  function fitsGroup(a, profile) {
    const kids = (profile.kids || []).length;
    if (a.ageMin && a.ageMin >= 18 && kids) return false;
    if (a.ageMin && (profile.kids || []).some((k) => k != null && k < a.ageMin)) return false;
    if (a.ageMax != null && !(profile.kids || []).some((k) => k == null || k <= a.ageMax)) return false;
    return true;
  }

  // Часы на дату: сначала точная дата (живой статус с сайта курорта), потом день недели, потом общие часы.
  // Пустой массив на дату значит «закрыто».
  function hoursOn(a, d) {
    const iso = isoOf(d);
    if (a.hoursByDate && iso in a.hoursByDate) return a.hoursByDate[iso];
    if (a.hoursByDay) return a.hoursByDay[dayKey(d)] || null;
    return a.open ? [a.open, a.close] : null;
  }
  // Живой статус курорта (n8n «Склон сегодня»): расписание склона с сайта курорта ложится поверх снимка.
  // Точные даты идут в hoursByDate, последняя неделя таблицы становится обычным расписанием по дням недели.
  function applyLive(snap, live) {
    if (!snap || !live || live.status !== "LIVE" || !(live.week || []).length) return false;
    const a = (snap.activities || []).find((x) => /-SKI-001$/.test(x.id)) || (snap.activities || []).find((x) => /горнолыжн/i.test(x.name || ""));
    if (!a) return false;
    const toIso = (dmy) => dmy.split(".").reverse().join("-");
    const rows = live.week.map((w) => ({ iso: toIso(w.date), h: /^\d/.test(w.hours) ? w.hours.split(/[–-]/).map((x) => x.trim().padStart(5, "0")) : [] }))
      .sort((x, y) => x.iso.localeCompare(y.iso));
    a.hoursByDate = Object.assign({}, a.hoursByDate);
    for (const r of rows) a.hoursByDate[r.iso] = r.h;
    const last = rows[rows.length - 1].iso, from = isoOf(addDays(parseDate(last), -6));
    const week = rows.filter((r) => r.iso >= from);
    if (week.length >= 5) {
      const byDay = {};
      for (const r of week) if (r.h.length) byDay[dayKey(parseDate(r.iso))] = r.h;
      a.hoursByDay = byDay; a.days = DAYS.filter((k) => byDay[k]);
    }
    const ch = live.checkedAt ? new Date(live.checkedAt) : null;
    a.hoursSource = "с сайта курорта" + (ch ? " на " + String(ch.getUTCDate()).padStart(2, "0") + "." + String(ch.getUTCMonth() + 1).padStart(2, "0") : "");
    if (live.slopes) a.liveSlopes = live.slopes;
    return true;
  }

  function openOn(a, d) { const h = hoursOn(a, d); return (h && h[0]) || a.open; }
  function availableOn(snap, a, d) {
    if (!a.seasons.includes(seasonOf(snap, d))) return false;
    if (a.hoursByDate && isoOf(d) in a.hoursByDate) return a.hoursByDate[isoOf(d)].length > 0;
    if (a.days && !a.days.includes(dayKey(d))) return false;
    return true;
  }

  function buildPlan(snap, profile, opts = {}) {
    const P = prepare(snap);
    const R = P.roles;
    const today = opts.today;
    const dates = opts.dates || chooseDates(snap, profile, today);
    const ppl = people(profile);
    const used = new Set();
    let lessonDone = false;
    const tweak = opts.tweak || {};
    const banned = new Set(opts.banned || []);
    const stay = snap.activities.filter((a) => a.stage === "stay" && !banned.has(a.id) && fitsGroup(a, profile));
    const get = (id) => (banned.has(id) ? null : P.actById.get(id));
    // роль курорта на конкретный день: подходит группе и работает в этот день
    const getOn = (id, d) => { const a = get(id); return a && fitsGroup(a, profile) && availableOn(snap, a, d) ? a : null; };
    let usedToday = new Set();
    const pick = (d, filter) => stay.filter((a) => availableOn(snap, a, d) && !usedToday.has(a.id) && filter(a))
      .sort((a, b) => scoreActivity(snap, b, profile, used) - scoreActivity(snap, a, profile, used))[0] || null;
    const travel = cityMinutes(snap, profile);
    const days = [];
    const warnings = [];
    const checkIn = toMin(snap.resort.checkIn || "15:00"), checkOut = toMin(snap.resort.checkOut || "12:00");

    dates.forEach((d, di) => {
      const items = [];
      const first = di === 0, last = di === dates.length - 1, dayTrip = first && last;
      const season = seasonOf(snap, d);
      usedToday = new Set();
      let clock = 9 * 60;
      if (first) {
        const leave = 7 * 60 + 30;
        if (travel) { items.push({ time: toHHMM(leave), end: toHHMM(leave + travel), name: `Дорога из ${({ "абакан": "Абакана", "красноярск": "Красноярска", "санкт-петербург": "Петербурга", "москв": "Москвы" })[profile.fromCity] || "города"}`, kind: "transport", cost: null, confidence: "none", note: `${Math.round(travel / 6) / 10} ч в пути по данным курорта` }); clock = leave + travel + 15; }
        else clock = 11 * 60;
      }
      const add = (a, start, dur, extra = {}) => {
        if (!a) return start;
        const hh = hoursOn(a, d) || [a.open, a.close];
        if (hh.length === 0) return start;
        const open = toMin(hh[0]), close = toMin(hh[1]);
        let st = Math.max(start, open != null ? open : start);
        let du = dur || a.durationMin || 90;
        if (close != null && close > (open || 0) && st + du > close) du = Math.max(30, close - st);
        if (close != null && close > (open || 0) && st >= close) return start;
        if (extra.until && st + du > extra.until) du = extra.until - st;
        if (du < 30) return start;
        const pr = priceFor(snap, a, { date: d, startMin: st, durationMin: du, people: extra.people || ppl });
        items.push({ time: toHHMM(st), end: toHHMM(st + du), activityId: a.id, name: a.name, kind: a.kind, cost: pr.amount, confidence: pr.confidence, note: pr.note, people: (extra.people || ppl).length, ...extra.meta });
        used.add(a.id); if (a.kind !== "food") usedToday.add(a.id);
        return st + du;
      };
      // занятие с инструктором: в первый день катания, новичкам и детям с допустимого возраста
      const addLesson = (ski, st) => {
        if (lessonDone) return;
        const lesson = stay.find((a) => a.kind === "lesson" && (!a.lessonFor || a.lessonFor === ski.id));
        if (!lesson) return;
        const okAge = (x) => x.age == null || x.age >= (lesson.lessonAgeMin || 0);
        const who = profile.beginner ? ppl.filter((x) => !x.child || okAge(x)) : ppl.filter((x) => x.child && okAge(x));
        if (!who.length || profile.beginner === false && !who.some((x) => x.child)) return;
        add(lesson, st, lesson.durationMin || 60, { people: who, meta: { attached: true } });
        const it = items[items.length - 1];
        if (it && lesson.bookingNote) it.note = [it.note, lesson.bookingNote].filter(Boolean).join("; ");
        lessonDone = true;
      };
      // интересы не названы (или только «дети»): зимой на горнолыжном курорте катание — по умолчанию
      const implicitSki = R.ski && !profile.interests.some((i) => i !== "kids");
      const wantsSki = (profile.interests.includes("ski") || implicitSki) && season === "winter" && !tweak.planB;
      // утро: главная активность
      const morningEnd = last && !first ? checkOut - 30 : 13 * 60;
      if (clock < morningEnd - 60) {
        const skiLate = wantsSki && getOn(R.ski, d) && toMin(openOn(getOn(R.ski, d), d)) >= morningEnd - 30; // склон открывается после обеда (например, по понедельникам)
        if (!skiLate && (wantsSki && getOn(R.ski, d) || (wantsSki && stay.find((a) => a.kind === "ski")))) {
          const ski = getOn(R.ski, d) || stay.find((a) => a.kind === "ski");
          const skiDur = Math.max(120, (last ? morningEnd : 17 * 60) - clock);
          const rental = !profile.ownGear ? stay.find((a) => a.attachTo === ski.id) : null;
          const st = Math.max(clock, toMin(openOn(ski, d)) || clock);
          if (rental) add(rental, st, Math.min(skiDur, 480), { meta: { attached: true } });
          if (rental) items[items.length - 1].time = toHHMM(st), items[items.length - 1].end = toHHMM(st + 20);
          addLesson(ski, st + (rental ? 20 : 0));
          // склон открывается к полудню: катаемся хотя бы 2,5 часа до обеда, обед сдвигается
          const mEnd = last ? morningEnd : Math.max(morningEnd, st + 150);
          clock = add(ski, st, Math.min(skiDur, mEnd - st), { meta: { dayPass: true, sessionMin: skiDur } });
        } else {
          const main = pick(d, (a) => ["kids", "wellness", "activity"].includes(a.kind) && !(a.interests || []).includes("party") && !(a.weatherDependent && tweak.planB));
          clock = add(main, clock, main && main.durationMin || 120, { until: skiLate ? Math.min(morningEnd, toMin(openOn(getOn(R.ski, d), d)) - 75) : morningEnd });
        }
      }
      const skiAfterLunch = wantsSki && getOn(R.ski, d) && !used.has(R.ski) && toMin(openOn(getOn(R.ski, d), d)) >= morningEnd - 30;
      if (last && !first) {
        const out = Math.max(Math.min(clock, checkOut - 30), 9 * 60);
        items.push({ time: toHHMM(out), end: toHHMM(out + 30), name: "Выезд и возврат залога", kind: "service", cost: null, confidence: "none", note: `выезд до ${snap.resort.checkOut || "12:00"}; залог возвращается при выезде` });
        clock = Math.max(clock, out + 30);
      }
      // обед
      if (!(last && clock >= 14 * 60)) {
        const lunchAt = Math.max(clock, 13 * 60);
        const foodie = profile.interests.includes("food");
        const lunch = (foodie && di > 0 && pick(d, (a) => a.kind === "food" && !used.has(a.id))) || getOn(R.cafe, d) || pick(d, (a) => a.kind === "food");
        clock = add(lunch, lunchAt, 60, { meta: { meal: "обед" } });
      }
      if (last) {
        if (!first) items.push({ time: toHHMM(Math.max(clock + 15, 14 * 60)), end: toHHMM(Math.max(clock + 15, 14 * 60) + (travel || 120)), name: "Дорога домой", kind: "transport", cost: null, confidence: "none", note: travel ? `${Math.round(travel / 6) / 10} ч` : "время в пути зависит от города" });
        if (!first) { days.push({ date: isoOf(d), label: human(d), weekday: dayKey(d), holiday: isHoliday(snap, d), season, items: sortItems(items) }); return; }
      }
      // после обеда: склон, если он открывается только днём (абонемент с 14:00), с прокатом
      if (skiAfterLunch && (!last || dayTrip) && clock < 16 * 60) {
        const ski = getOn(R.ski, d);
        const st = Math.max(clock, toMin(openOn(ski, d)));
        const rental = !profile.ownGear ? stay.find((a) => a.attachTo === ski.id) : null;
        if (rental) { add(rental, st, 180, { meta: { attached: true } }); items[items.length - 1].time = toHHMM(st); items[items.length - 1].end = toHHMM(st + 20); }
        addLesson(ski, st + (rental ? 20 : 0));
        clock = add(ski, st, null, { meta: { dayPass: true } });
      }
      // после обеда: продолжение склона по абонементу или вторая активность
      if (wantsSki && (!last || dayTrip) && clock < 16 * 60 && used.has(R.ski) && getOn(R.ski, d) && items.some((i) => i.activityId === R.ski)) {
        const ski = getOn(R.ski, d);
        items.push({ time: toHHMM(clock), end: toHHMM(Math.min(17 * 60, clock + 150)), activityId: ski.id, name: ski.name + " (после обеда)", kind: "ski", cost: 0, confidence: "site", note: "входит в дневной абонемент" });
        clock = Math.min(17 * 60, clock + 150);
        // абонемент по времени (а не на день): утро и вечер считаем одним абонементом на всё время катания
        if ((ski.priceRules || []).some((r) => r.durationMin && r.role === "pass")) {
          const pm = items[items.length - 1];
          const am = items.find((i) => i.activityId === ski.id && i !== pm);
          if (am) {
            const total = (toMin(am.end) - toMin(am.time)) + (toMin(pm.end) - toMin(pm.time));
            const pr = priceFor(snap, ski, { date: d, startMin: toMin(am.time), durationMin: total, people: ppl });
            if (pr.amount != null) { am.cost = pr.amount; am.note = pr.note; pm.note = "входит в абонемент по времени"; }
          }
        }
        if (profile.kids.length && (profile.kids.some((k) => k == null || k < 10))) {
          const kidsAct = getOn(R.kidsSlope, d);
          if (kidsAct && availableOn(snap, kidsAct, d)) { /* горка как альтернатива для младших — уходит в открытия */ }
        }
      } else if (clock < 17 * 60 && (!last || dayTrip)) {
        const second = pick(d, (a) => ["kids", "activity", "wellness"].includes(a.kind) && a.step !== "Питание" && !(a.weatherDependent && tweak.planB) && !(a.interests || []).includes("party") && !used.has(a.id) && (!a.ageMax || profile.kids.length));
        clock = add(second, Math.max(clock, 14 * 60), Math.min(second && second.durationMin || 90, 17 * 60 - Math.max(clock, 14 * 60)), second && second.ageMax ? { people: ppl.filter((x) => x.child) } : {});
      }
      if (first && dates.length > 1 && !items.some((x) => x.name === "Заселение")) {
        items.push({ time: toHHMM(checkIn), end: toHHMM(checkIn + 20), name: "Заселение", kind: "service", cost: null, confidence: "none", note: `заезд с ${snap.resort.checkIn || "15:00"}` });
      }
      // восстановление: баня или SPA
      if (!last || dayTrip) {
        const wantsBanya = profile.interests.includes("banya") || (profile.interests.includes("relax") && di % 2 === 0) || profile.interests.includes("ski");
        let rec = null;
        if (wantsBanya && !tweak.cheaper) rec = getOn(R.banya, d);
        if (!rec || usedToday.has(rec.id) || (used.has(rec.id) && di > 0)) rec = getOn(R.spa, d) || rec;
        if (rec && usedToday.has(rec.id)) rec = [getOn(R.banya, d), getOn(R.spa, d)].find((x) => x && !usedToday.has(x.id)) || null;
        if (rec && (profile.interests.includes("relax") || profile.interests.includes("ski") || profile.interests.includes("banya") || profile.interests.length === 0 || profile.interests.includes("kids")))
          clock = add(rec, Math.max(clock + 30, 17 * 60 + 30), rec.durationMin || 120);
        if (dayTrip) {
          if (travel) items.push({ time: toHHMM(clock + 15), end: toHHMM(clock + 15 + travel), name: "Дорога домой", kind: "transport", cost: null, confidence: "none", note: `${Math.round(travel / 6) / 10} ч` });
          days.push({ date: isoOf(d), label: human(d), weekday: dayKey(d), holiday: isHoliday(snap, d), season, items: sortItems(items) });
          return;
        }
        // ужин
        const foodieDinner = profile.interests.includes("food") && (di > 0 || !(profile.kids || []).length) ? ((getOn(R.restaurant, d) && !used.has(R.restaurant) && getOn(R.restaurant, d)) || pick(d, (a) => a.kind === "food" && !used.has(a.id))) : null;
        const dinner = foodieDinner || ((tweak.cheaper || (profile.budget && profile.budget / Math.max(1, ppl.length) < 8000)) ? (getOn(R.cafe, d) || pick(d, (a) => a.kind === "food")) : (getOn(R.restaurant, d) || getOn(R.cafe, d) || pick(d, (a) => a.kind === "food")));
        const sameAsLunch = dinner && items.some((i) => i.meal === "обед" && i.activityId === dinner.id);
        const dinner2 = sameAsLunch ? (pick(d, (a) => a.kind === "food" && !items.some((i) => i.activityId === a.id)) || dinner) : dinner;
        clock = add(dinner2, Math.max(clock + 15, 19 * 60 + 30), 75, { meta: { meal: "ужин" } });
        // вечер для взрослых
        if (profile.interests.includes("party")) {
          // вечерняя программа: одна на поездку на каждое место; групповой тариф от 10 000 ₽ для одного-двух гостей не ставим
          const groupPricey = (a) => ppl.length <= 2 && (a.priceRules || []).some((r) => r.per === "group" && r.amount >= 10000);
          const ev = pick(d, (a) => (a.interests || []).includes("party") && !used.has(a.id) && !groupPricey(a));
          if (ev) add(ev, Math.max(clock + 15, toMin(openOn(ev, d)) || 21 * 60), 90, { people: ppl.filter((x) => !x.child) });
        }
      }
      days.push({ date: isoOf(d), label: human(d), weekday: dayKey(d), holiday: isHoliday(snap, d), season, items: sortItems(items) });
    });

    // проживание
    const nights = Math.max(0, dates.length - 1);
    let lodging = null;
    if (nights) {
      const hotels = snap.activities.filter((a) => a.kind === "lodging" && a.price != null);
      const h = hotels[0];
      lodging = h ? { activityId: h.id, name: h.name, nights, cost: h.price * ppl.filter((x) => !x.child || true).length * nights, confidence: h.priceSource === "fact" ? "fact" : "estimate", note: `${rub(h.price)} за гостя в сутки, оценка; точная цена зависит от дат и категории номера` }
        : { name: (snap.activities.find((a) => a.kind === "lodging" && a.stage === "stay") || { name: "Проживание" }).name, nights, cost: null, confidence: "unknown", note: "цена зависит от дат и категории, уточнить в системе бронирования" };
    }
    const all = days.flatMap((d) => d.items).concat(lodging ? [lodging] : []);
    const sum = (f) => all.filter(f).reduce((s, x) => s + (x.cost || 0), 0);
    const totals = {
      total: sum((x) => x.cost != null),
      confirmed: sum((x) => x.confidence === "site" || x.confidence === "fact"),
      estimated: sum((x) => x.confidence === "estimate"),
      unknown: all.filter((x) => x.confidence === "unknown").map((x) => x.name),
      people: ppl.length,
    };
    if (tweak.planB) warnings.push("Это вариант на день, когда подъёмник стоит из-за мороза или ветра.");
    if (profile.interests.includes("party") && !days.some((d) => d.items.some((i) => ((P.actById.get(i.activityId) || {}).interests || []).includes("party")))) {
      const grp = stay.find((a) => (a.interests || []).includes("party") && (a.priceRules || []).some((r) => r.per === "group"));
      if (grp) { const r = grp.priceRules.find((x) => x.per === "group"); warnings.push(`${grp.name}: формат для компании${r.groupMax ? " до " + r.groupMax + " человек" : ""}, ${rub(r.amount)} за группу. Подойдёт, если соберётся компания.`); }
    }
    if (tweak.cheaper) warnings.push("Убрал дорогое и взял недорогое кафе.");
    const plan = { resort: snap.resort.id, version: snap.version, dates: dates.map(isoOf), profile, days, lodging, totals, warnings };
    attachAnimator(snap, plan, profile, Object.assign({}, tweak, { chosen: opts.animator || [] }));

    // бюджет: заменить дорогое, пока не уложимся (не больше 4 шагов)
    if (profile.budget && totals.total > profile.budget && !opts.noBudgetFix) {
      const steps = [{ cheaper: true }, { banned: [R.banya] }, { banned: [R.banya, R.restaurant] }, { banned: [R.banya, R.restaurant, R.spa] }];
      for (const s of steps) {
        const alt = buildPlan(snap, profile, { ...opts, dates, tweak: { ...tweak, cheaper: true }, banned: [...banned, ...(s.banned || []).filter(Boolean)], noBudgetFix: true });
        if (alt.totals.total <= profile.budget) { alt.warnings.push(`План пересобран под бюджет ${rub(profile.budget)}.`); return withDiscoveries(snap, alt, profile, opts); }
      }
      plan.warnings.push(`В бюджет ${rub(profile.budget)} не помещается даже самый простой вариант: выходит ${rub(totals.total)}.`);
    }
    return withDiscoveries(snap, plan, profile, opts);
  }

  // ---------- слой Аниматор: сценарии, встроенные в план ----------
  function animatorFits(sc, profile, plan) {
    const kids = (profile.kids || []).length;
    if (sc.needsLodging && !plan.lodging) return false;
    if (sc.direction === "gastro" && kids && (profile.kids || []).some((k) => k != null && k < 10)) return false;
    return true;
  }
  // Программы аудиономера и их фактические длины в минутах (с паузами на упражнения): тексты в scenarios/audio-room.json,
  // сборка tools/build_scenarios.mjs печатает длины, tests/run.mjs сверяет их с этим списком
  const ROOM_PROGRAMS = [
    { id: "recover", title: "Восстановление после склона", essence: "ноги, спина, глаза, дыхание и короткий итог дня", lengths: [5, 10, 18] },
    { id: "sleep", title: "Крепкий сон", essence: "дыхание с длинным выдохом, тело тяжелеет, ночной склон", lengths: [4, 11, 19] },
    { id: "recharge", title: "Перезарядка перед вечером", essence: "взбодриться после бани, чтобы вечер был весёлым", lengths: [4, 9] },
    { id: "review", title: "Итоги дня", essence: "спокойно пройти по дню и выбрать, что взять в завтра", lengths: [5, 13] },
  ];
  // длина по времени до сна (23:30); «короче» и «длиннее» сдвигают на шаг
  function roomLength(prog, freeMin, shift) {
    let i = prog.lengths.length - 1;
    while (i > 0 && prog.lengths[i] > freeMin) i--;
    i = Math.max(0, Math.min(prog.lengths.length - 1, i + (shift || 0)));
    return prog.lengths[i];
  }
  function attachAnimator(snap, plan, profile, tweak) {
    const list = snap.animator || [];
    plan.animator = [];
    if (!list.length) return;
    const chosen = new Set(tweak.chosen || []);
    for (const sc of list) {
      if (!animatorFits(sc, profile, plan)) continue;
      const wanted = chosen.has(sc.direction) || chosen.has(sc.id);
      // аудиономер бесплатный и ничего не вытесняет: ставим в каждый вечер с ночёвкой
      const auto = sc.direction === "room" && sc.price === 0;
      if (!wanted && !auto) continue;
      if (sc.direction === "room") {
        plan.days.slice(0, -1).forEach((d) => {
          const late = Math.max(22 * 60, ...d.items.map((i) => (i.end ? toMin(i.end) + 15 : 0)));
          const partyAt = d.items.find((i) => (i.kind === "activity" || i.kind === "event") && toMin(i.time) >= 20 * 60 && ((prepare(snap).actById.get(i.activityId) || {}).interests || []).includes("party"));
          // программа по сути: после вечеринки и для тех, кто просил хороший сон, — «Крепкий сон»; после катания — восстановление; иначе итоги дня
          const skied = d.items.some((i) => i.kind === "ski");
          const prog = ROOM_PROGRAMS.find((x) => x.id === (profile.sleep || partyAt ? "sleep" : skied ? "recover" : "review"));
          const len = roomLength(prog, 23 * 60 + 30 - late, tweak.roomLen);
          d.items.push({ time: toHHMM(late), end: toHHMM(late + len), name: `${sc.title.replace(/«[^»]+»/, "«" + prog.title + "»")}, ${len} мин`, kind: "animator", animatorId: sc.id, roomProgram: prog.id, roomLength: len, cost: sc.price, confidence: "site", note: prog.essence });
          // перед вечерней программой: короткая перезарядка между баней или спа и ужином
          if (partyAt) {
            const rec = d.items.find((i) => i.kind === "wellness");
            const dinner = d.items.find((i) => i.meal === "ужин");
            if (rec && dinner && toMin(dinner.time) - toMin(rec.end) >= 9) {
              const r = ROOM_PROGRAMS.find((x) => x.id === "recharge");
              const rl = roomLength(r, toMin(dinner.time) - toMin(rec.end), 0);
              d.items.push({ time: rec.end, end: toHHMM(toMin(rec.end) + rl), name: `${sc.title.replace(/«[^»]+»/, "«" + r.title + "»")}, ${rl} мин`, kind: "animator", animatorId: sc.id, roomProgram: r.id, roomLength: rl, cost: 0, confidence: "site", note: r.essence });
            }
          }
        });
      } else if (sc.direction === "gastro") {
        const d = plan.days[0];
        const dinner = d.items.find((i) => i.meal === "ужин") || d.items.find((i) => i.activityId === sc.place);
        const at = dinner ? dinner.time : "19:30";
        const placeAct = (snap.activities || []).find((a) => a.id === sc.place);
        const placeOpen = placeAct && (!(placeAct.hoursByDay || placeAct.hoursByDate) || (hoursOn(placeAct, parseDate(d.date)) || []).length > 0);
        if (dinner && placeAct && placeOpen && dinner.activityId !== sc.place) { dinner.activityId = placeAct.id; dinner.name = placeAct.name; dinner.cost = null; dinner.confidence = "unknown"; }
        if (dinner) { dinner.name += " + " + sc.title; dinner.animatorId = sc.id; dinner.end = toHHMM(toMin(at) + sc.durationMin); }
        else d.items.push({ time: at, end: toHHMM(toMin(at) + sc.durationMin), name: sc.title, kind: "animator", animatorId: sc.id, cost: sc.price, confidence: sc.price == null ? "unknown" : "site" });
      } else if (sc.direction === "course") {
        const d = plan.days.find((x) => x.items.some((i) => i.activityId)) || plan.days[0];
        const season = d.season;
        const points = (sc.points || []).filter((pt) => !pt.seasons || pt.seasons.includes(season));
        const steps = points.map((pt, i) => {
          const hit = d.items.find((it) => it.activityId === pt.activityId);
          return { n: i + 1, title: pt.title, activityId: pt.activityId, time: hit ? hit.time : null, minutes: pt.minutes };
        });
        d.items.push({ time: steps.find((x) => x.time) ? steps.find((x) => x.time).time : "10:00", name: `${sc.title}: ${steps.length} ${plural(steps.length, "точка", "точки", "точек")} в течение дня`, kind: "animator", animatorId: sc.id, cost: sc.price, confidence: sc.price == null ? "unknown" : "site", note: steps.map((x) => (x.time ? x.time + " " : "") + x.title).join("; ") });
        d.items = sortItems(d.items);
        plan.animator.push({ id: sc.id, title: sc.title, day: d.date, steps });
        continue;
      }
      plan.animator.push({ id: sc.id, title: sc.title });
    }
    plan.days.forEach((d) => (d.items = sortItems(d.items)));
  }
  // Аниматор сообщает, что точка пройдена, и возвращает гостя в план.
  function animatorProgress(plan, scenarioId, stepN, nowHHMM) {
    const run = (plan.animator || []).find((a) => a.id === scenarioId);
    if (!run || !run.steps) return { text: "Этот сценарий не стоит в вашем плане. Добавить его?" };
    const next = run.steps.find((x) => x.n === stepN + 1);
    const day = plan.days.find((d) => d.date === run.day) || plan.days[0];
    const now = toMin(nowHHMM || "12:00");
    const nextItem = day.items.find((i) => toMin(i.time) >= now && i.kind !== "animator");
    const parts = [`Точка ${stepN} из ${run.steps.length} пройдена.`];
    if (next) parts.push(`Следующая: ${next.title}${next.time ? ", рядом с тем, что у вас в " + next.time : ""}.`);
    else parts.push("Курс пройден, итоги вечером.");
    if (nextItem) parts.push(`Дальше по плану: ${nextItem.name} в ${nextItem.time}.`);
    return { text: parts.join(" "), next, nextItem };
  }

  function plural(n, one, few, many) { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? few : many; }
  function sortItems(items) { return items.sort((a, b) => toMin(a.time) - toMin(b.time)); }

  // ---------- открытия: «больше, чем гость знает» ----------
  function withDiscoveries(snap, plan, profile, opts) {
    const R = prepare(snap).roles;
    if (opts.noDiscoveries) return plan;
    const P = prepare(snap);
    const out = [];
    const inPlan = new Set(plan.days.flatMap((d) => d.items.map((x) => x.activityId)).filter(Boolean));
    const refsInPlan = new Set([...inPlan].flatMap((id) => (P.actById.get(id) || {}).refs || []));
    const dates = plan.dates.map(parseDate);
    const pricey = dates.some((d) => ["fri", "sat", "sun"].includes(dayKey(d)) || isHoliday(snap, d));

    // 1. будни дешевле (цель курорта «загрузить будни») — считаем на тех же правилах цены
    const wk = (snap.goals || []).find((g) => g.kind === "weekdays");
    if (pricey && inPlan.has(R.ski) && !opts.noWeekdayCheck) {
      let start = addDays(dates[0], 1);
      const skiA = P.actById.get(R.ski);
      let guard = 0;
      while ((!["mon", "tue", "wed"].includes(dayKey(start)) || isHoliday(snap, start) || (skiA && !availableOn(snap, skiA, start))) && guard++ < 21) start = addDays(start, 1);
      const alt = buildPlan(snap, { ...profile, dayType: "weekday", startDate: isoOf(start) }, { ...opts, dates: dates.map((_, i) => addDays(start, i)), noDiscoveries: true, noBudgetFix: true });
      const skiCost = (pl) => pl.days.flatMap((d) => d.items).filter((i) => i.activityId === R.ski || i.activityId === R.rental).reduce((t, i) => t + (i.cost || 0), 0);
      const skiDays = (pl) => pl.days.filter((d) => d.items.some((i) => i.activityId === R.ski)).length || 1;
      // сравниваем день катания с днём катания: в будни часы склона могут быть короче и день катания может выпасть
      const save = Math.round((skiCost(plan) / skiDays(plan) - skiCost(alt) / skiDays(alt)) * skiDays(plan) / 100) * 100;
      const altHasSki = alt.days.some((d) => d.items.some((i) => i.activityId === R.ski));
      if (save >= 300 && altHasSki) out.push({ kind: "weekdays", title: "В будни дешевле", text: `С ${human(start)} подъёмник и прокат выйдут на ${rub(save)} дешевле, и очередей меньше.`, reason: wk ? "курорт хочет загрузить будни" : "тарифы по дням недели", saving: save, altStart: isoOf(start) });
    }
    // 2. связи пути из данных курорта
    for (const l of snap.links) {
      if (!["after", "together", "replaces"].includes(l.type)) continue;
      const cond = norm(l.condition || "");
      const season = seasonOf(snap, dates[0]);
      if (cond && /зим/.test(cond) && season !== "winter") continue;
      if (cond && /лет/.test(cond) && season !== "summer") continue;
      if (l.type === "replaces" && refsInPlan.has(l.to)) {
        const alt = P.actByRef.get(l.from);
        const c = (l.condition || "").replace(/^(зима|лето);?\s*/, "");
        const weather = /стоит|мороз|дожд|ветер|не работает|не умеет/.test(c);
        out.push({ kind: weather ? "planB" : "alt", title: weather ? "План Б" : "Можно иначе", text: weather ? `Если ${c}: ${l.fromName}${l.param ? ", " + l.param : ""}.` : `Вместо ${l.toName} можно ${l.fromName}${c ? " (" + c + ")" : ""}${l.param ? ": " + l.param : ""}.`, reason: "по связи «заменяет» в данных курорта", activityId: alt && alt.id, linkId: l.id });
      }
      if (l.type === "after" && refsInPlan.has(l.from) && !refsInPlan.has(l.to)) {
        out.push({ kind: "after", title: "Что делать после", text: `После «${l.fromName}» гости идут в «${l.toName}»${l.param ? ": " + l.param : ""}.`, reason: "по связи «после»", linkId: l.id });
      }
      if (l.type === "together" && (refsInPlan.has(l.to) || refsInPlan.has(l.from))) {
        out.push({ kind: "together", title: "Вместе выгоднее", text: `${l.fromName} + ${l.toName}${l.param ? ": " + l.param : ""}${l.condition ? " (" + l.condition + ")" : ""}.`, reason: "по связи «вместе»", linkId: l.id });
      }
    }
    // 3. мороз: подъёмник стоит — что не зависит от погоды
    const ski = P.actById.get(R.ski);
    if (inPlan.has(R.ski) && ski && /стоял/.test(ski.known || "")) {
      const m = (ski.known || "").match(/январь\s*—\s*(\d+)\s*дн\w*\s*из\s*(\d+)/);
      const alts = snap.activities.filter((a) => a.stage === "stay" && !a.weatherDependent && ["wellness", "kids"].includes(a.kind) && fitsGroup(a, profile)).map((a) => a.name).slice(0, 2);
      if (alts.length) out.push({ kind: "frost", title: "Если мороз", text: `${m ? `В январе подъёмник стоял ${m[1]} дней из ${m[2]} из-за мороза. ` : ""}На такой день: ${alts.join(" и ")}.`, reason: "по утренним сводкам курорта" });
    }
    // 4. под задачу гостя: дети
    if (profile.kids.length) {
      const k = snap.activities.find((a) => a.id === R.kidsRoom && !inPlan.has(a.id));
      if (k) { const pr = priceFor(snap, k, { date: dates[0], startMin: 600, durationMin: 120, people: people(profile) }); out.push({ kind: "kids", title: "Взрослым время для себя", text: `${k.name}: ${pr.amount != null ? rub(pr.amount) + " за 2 часа" : "цену уточнить"}, пока вы в бане или на склоне.`, reason: "вы едете с ребёнком" }); }
    }
    // 5. Аниматор: предложить сценарии, которых нет в плане
    const inAnim = new Set((plan.animator || []).map((a) => a.id));
    for (const sc of snap.animator || []) {
      if (inAnim.has(sc.id) || !animatorFits(sc, profile, plan)) continue;
      const kids = (profile.kids || []).length;
      if (sc.direction === "course" && (kids || opts.tweak && opts.tweak.planB)) out.push({ kind: "animator", title: "Аниматор", text: `${sc.title}: ${sc.summary}${sc.planB ? " Подойдёт и в день, когда склон закрыт." : ""}`, reason: "сценарий курорта, черновик", animatorId: sc.id });
      if (sc.direction === "gastro" && !kids && plan.days.length > 1) out.push({ kind: "animator", title: "Аниматор", text: `${sc.title} вместо обычного ужина в первый вечер.`, reason: "сценарий курорта, нужна бронь", animatorId: sc.id });
    }
    // порядок: экономия и план Б первыми; не больше 2 в ответе (остальные — в карточке плана)
    const order = { weekdays: 0, frost: 1, animator: 2, planB: 3, kids: 4, together: 5, after: 6, alt: 7 };
    out.sort((a, b) => order[a.kind] - order[b.kind]);
    plan.discoveries = out;
    return plan;
  }

  // ---------- текст плана ----------
  function describePlan(plan, maxDisc = 2) {
    const t = plan.totals;
    const lines = [];
    const dl = plan.days.map((d) => d.label);
    lines.push(`План на ${plan.days.length === 1 ? "день" : plan.days.length + " дня"}, ${dl[0]}${dl.length > 1 ? " — " + dl[dl.length - 1] : ""}, на ${t.people} ${t.people === 1 ? "человека" : "человек"}.`);
    for (const d of plan.days) {
      const main = d.items.filter((x) => x.activityId && !x.attached && !x.meal).map((x) => x.name.replace(/ \(после обеда\)/, "")).filter((v, i, a) => a.indexOf(v) === i);
      if (main.length) lines.push(`${d.label}: ${main.join(", ")}.`);
    }
    if (plan.lodging) lines.push(`Ночёвка: ${plan.lodging.name}${plan.lodging.cost != null ? ", около " + rub(plan.lodging.cost) : ", цену уточнить"}.`);
    lines.push(`Всего около ${rub(t.total)}${t.estimated ? `, из них ${rub(t.estimated)} оценка` : ""}${t.unknown.length ? `; без цены: ${t.unknown.join(", ")}` : ""}.`);
    if ((plan.animator || []).length) lines.push("Аниматор: " + plan.animator.map((a) => a.title).join(", ") + ".");
    for (const w of plan.warnings || []) lines.push(w);
    for (const dsc of (plan.discoveries || []).slice(0, maxDisc)) lines.push(dsc.text);
    return lines.join(" ");
  }

  // ---------- сценарий: портрет гостя и почему каждый пункт подходит именно ему ----------
  function portraitOf(p) {
    const kids = (p.kids || []).filter((k) => k != null);
    const who = p.adults === 1 && !(p.kids || []).length ? "вы едете в одиночку"
      : (p.kids || []).length ? `${p.adults === 1 ? "вы" : p.adults + " взрослых"} и ${p.kids.length === 1 ? "ребёнок" : p.kids.length + " " + plural(p.kids.length, "ребёнок", "ребёнка", "детей")}${kids.length ? " " + kids.join(" и ") + " " + plural(kids[kids.length - 1], "год", "года", "лет") : ""}`
      : p.adults === 2 ? (p.romance ? "вы вдвоём, романтическая поездка" : "вы вдвоём") : `компания из ${p.adults} человек`;
    const bits = [who + (p.adultsAssumed ? " (так я понял, поправьте)" : "")];
    if (p.age) bits.push(`вам ${p.age}`);
    if (p.skiLevel === "strong") bits.push("катаетесь много и уверенно");
    else if (p.beginner) bits.push("только начинаете кататься");
    const likes = [];
    if ((p.interests || []).includes("food")) likes.push(p.wine ? "вкусную еду и вино" : "вкусную еду");
    if ((p.interests || []).includes("party")) likes.push("вечер в компании");
    if ((p.interests || []).includes("banya")) likes.push("баню");

    if (p.sleep) likes.push("хороший сон");
    else if ((p.interests || []).includes("relax")) likes.push("расслабиться после склона");
    if (likes.length) bits.push("цените " + likes.join(", "));
    if ((p.interests || []).includes("kids") && (p.kids || []).length) bits.push("важно, чтобы детям было интересно");
    if (p.wish && !(p.said || []).some((x) => x.slice(0, 30) === String(p.wish).replace(/\s+/g, " ").trim().slice(0, 30))) bits.push("повод: " + p.wish.slice(0, 80));
    return bits.join(", ");
  }
  function explainPlan(plan, p) {
    const why = [];
    const has = (i) => (p.interests || []).includes(i);
    for (const d of plan.days) for (const it of d.items) {
      let w = null;
      if (it.kind === "ski" && !/после обеда/.test(it.name)) w = p.skiLevel === "strong" ? (toMin(it.time) < 11 * 60 ? "утро на склоне, пока трасса свежая: вы много катаетесь" : "склон с открытия и до вечера: вы много катаетесь") : p.beginner ? "склон в спокойном темпе, первый день с инструктором" : "катание с утра, пока меньше людей";
      else if (it.kind === "wellness") w = p.sleep ? "после катания: прогреться и снять нагрузку, чтобы крепко спать" : "после катания: восстановиться";
      else if (it.meal === "ужин" && p.romance) w = "ужин вдвоём без спешки: ваш романтический вечер";
      else if (it.meal === "ужин") w = has("food") ? (p.wine ? "ужин без спешки, с бокалом вина: вы любите вкусно поесть" : "ужин без спешки: вы любите вкусно поесть") : "ужин рядом с номером";
      else if (it.kind === "animator" && it.roomProgram === "recharge") w = "между баней и ужином: взбодриться, чтобы вечер был весёлым";
      else if (it.kind === "animator" && it.roomProgram === "sleep") w = p.sleep ? `перед сном, ${it.roomLength} минут: дыхание и тишина, вы просили хороший сон` : `после вечерней программы, ${it.roomLength} минут, чтобы быстро уснуть`;
      else if (it.kind === "animator" && it.roomProgram === "recover") w = `перед сном, ${it.roomLength} минут: ноги, спина и дыхание после склона`;
      else if (it.kind === "animator") w = "перед сном: итоги дня";
      else if ((it.kind === "activity" || it.kind === "event") && has("party")) w = "вечер в компании: вы любите повеселиться";
      else if ((it.kind === "kids" || it.kind === "activity" || it.kind === "lesson") && (p.kids || []).length) w = it.kind === "lesson" ? "занятие с инструктором, чтобы первый день на склоне прошёл уверенно" : "чтобы детям было интересно";
      if (w) { it.why = w; if (!why.some((x) => x.startsWith(it.name.replace(/ \(после обеда\)/, "")))) why.push(`${it.name.replace(/ \(после обеда\)/, "")}: ${w}.`); }
    }
    plan.portrait = portraitOf(p);
    plan.why = why.slice(0, 8);
    return plan;
  }
  function describeScenario(plan, p, rebuilt) {
    const t = plan.totals;
    const n = plan.days.length;
    const out = [`${rebuilt ? "Пересобрал сценарий" : "Сценарий"} на ${n === 1 ? "день" : n + " " + plural(n, "день", "дня", "дней")} под вас: ${plan.portrait}.`];
    plan.days.forEach((d, i) => {
      const parts = [];
      for (const it of d.items) {
        if (it.attached || it.kind === "service" || it.kind === "transport" || / \(после обеда\)/.test(it.name)) continue;
        const nm = it.name.replace(/ \(после обеда\)/, "");
        const h = toMin(it.time);
        const when = it.meal ? it.meal : it.roomProgram === "recharge" ? "после бани" : it.kind === "animator" ? "перед сном" : h < 12 * 60 ? "утром" : h < 17 * 60 ? "днём" : h < 21 * 60 ? "вечером" : "поздно вечером";
        const piece = `${when} ${nm}`;
        if (!parts.includes(piece)) parts.push(piece);
      }
      if (parts.length) out.push(`День ${i + 1}, ${d.label}: ${parts.join(", ")}.`);
    });
    if (plan.why.length) out.push("Почему так: " + plan.why.slice(0, 3).map((x) => x.replace(/\.$/, "")).join("; ") + ".");
    if (plan.lodging) out.push(`Ночёвка: ${plan.lodging.name}.`);
    out.push(`Всего около ${rub(t.total)}${t.estimated ? `, из них ${rub(t.estimated)} оценка` : ""}.`);
    for (const w of plan.warnings || []) out.push(w);
    for (const dsc of (plan.discoveries || []).slice(0, 1)) out.push(dsc.text);
    const next = p.adultsAssumed ? "Подскажите, вы едете в одиночку или с кем-то?" : !p.fromCity ? "Откуда поедете? Начну сценарий с дороги." : !p.wish ? "Есть повод для поездки? Под него можно сделать особый вечер." : "Что поменять?";
    out.push(next);
    return out.join(" ");
  }

  // ---------- прямые ответы из структурных данных: цена, часы, где поесть ----------
  const DAY_GROUPS = [[["mon", "tue", "wed"], "пн–ср"], [["thu"], "чт"], [["fri", "sat", "sun"], "пт–вс"], [["sat", "sun"], "сб–вс"], [["mon", "tue", "wed", "thu"], "пн–чт"], [["mon", "tue", "wed", "thu", "fri"], "пн–пт"]];
  function daysLabel(days) {
    if (!days) return "";
    const g = DAY_GROUPS.find(([d]) => d.length === days.length && d.every((x) => days.includes(x)));
    return g ? g[1] : days.map((d) => DAY_SHORT[d]).join(", ");
  }
  function activityFor(snap, text) {
    const P = prepare(snap);
    const q = norm(text);
    const hits = P.keyRe.filter(([a, re]) => re.test(q)).map(([a]) => a);
    return hits.find((a) => (a.priceRules || []).length) || hits[0] || null;
  }
  function directAnswer(snap, text, opts = {}) {
    const q = norm(text);
    const P = prepare(snap);
    if (/(где|куда|что).{0,15}(поесть|пообедать|поужинать|позавтракать|перекусить|кафе|ресторан)|где еда|покушать/.test(q)) {
      const food = snap.activities.filter((a) => a.kind === "food" && a.stage === "stay");
      if (food.length) return { answer: "Поесть можно здесь: " + food.map((a) => a.name + (a.open ? ` (${a.open}–${a.close === "23:59" ? "полночь" : a.close})` : "") + (a.price != null ? `, около ${rub(a.price)} на человека` : "")).join("; ") + ".", facts: [] };
    }
    if (/(оставить|оставим|занять|поиграть).{0,20}(ребен|дет|малыш)|(ребен|дет|малыш).{0,25}(поиграть|оставить|занять|присмотр)|детская комнат/.test(q)) {
      const kids = snap.activities.filter((a) => a.stage === "stay" && (a.kind === "kids" || (a.interests || []).includes("kids")) && a.kind !== "food").sort((a, b) => (b.kind === "kids") - (a.kind === "kids"));
      if (kids.length) {
        const k = kids[0], pr = (k.priceRules || [])[0];
        return { answer: `${k.name}${k.open ? `, с ${k.open} до ${k.close}` : ""}${k.ageMax != null ? `, для детей до ${k.ageMax} лет` : ""}${pr ? `, ${rub(pr.amount)} ${pr.unit === "per_hour" ? "в час" : ""}`.trimEnd() : ""}.${kids[1] ? ` Ещё есть ${kids.slice(1, 3).map((x) => x.name).join(" и ")}.` : ""}`, facts: [] };
      }
    }
    if ((snap.animator || []).length && /(что так\w*|расскаж\w*|как работает).{0,20}(аудио|спектакл|квест|курс|аниматор)|аудиономер|аудиокурс|гастроспектакл|аудио-гастро/.test(q)) {
      const dir = /номер/.test(q) ? "room" : /спектакл|гастро|ужин/.test(q) ? "gastro" : /курс|квест|игр/.test(q) ? "course" : null;
      const list = dir ? snap.animator.filter((x) => x.direction === dir) : snap.animator;
      if (list.length) return { answer: list.map((x) => `${x.title}: ${x.summary} Длится около ${x.durationMin} минут.`).join(" ") + " Могу добавить в ваш план.", facts: [] };
    }
    if (/заезд|выезд|заселени|выселени|расчетный час/.test(q) && snap.resort.checkIn) {
      return { answer: `Заезд с ${snap.resort.checkIn}, выезд до ${snap.resort.checkOut}.`, facts: [] };
    }
    const a = activityFor(snap, q);
    if (!a) return null;
    if (/сколько стоит|цен[аы]|стоимост|почем|тариф|сколько за/.test(q) && (a.priceRules || []).length) {
      let rules = a.priceRules;
      if (/(1|один|одн\w*)\s+подъем/.test(q)) rules = rules.filter((r) => /подъём(?![а-яё])|1 подъ/i.test(r.label) || r.unit === "per_ride");
      else if (rules.some((r) => r.role === "pass" && r.unit === "per_day")) rules = rules.filter((r) => r.unit === "per_day" || r.amount === 0);
      if (/(дет|ребен|доч|сын)/.test(q)) { const kid = rules.filter((r) => r.ageMax != null); if (kid.length) rules = kid; }
      else { const ad = rules.filter((r) => r.ageMax == null); if (ad.length) rules = ad; }
      const wantDays = /выходн|субб|воскрес/.test(q) ? ["sat", "sun"] : /будн/.test(q) ? ["mon", "tue", "wed", "thu"] : null;
      const byLabel = new Map();
      for (const r of rules) {
        if (wantDays && r.days && !r.days.some((d) => wantDays.includes(d))) continue;
        if (wantDays && r.holiday && !r.days) continue;
        const key = r.label + (r.durationMin && rules.some((x) => x.durationMin && x.durationMin !== r.durationMin) ? ` на ${r.durationMin >= 480 ? "день" : r.durationMin / 60 + " ч"}` : "");
        if (!byLabel.has(key)) byLabel.set(key, []);
        byLabel.get(key).push(r);
      }
      const parts = [];
      for (const [label, rs] of [...byLabel].slice(0, 3)) {
        const uniq = [...new Set(rs.map((r) => r.amount))];
        const body = uniq.length === 1 ? rub(uniq[0]) : rs.map((r) => `${r.holiday && !r.days ? "праздники" : daysLabel(r.days) || "любой день"} ${rub(r.amount)}`).join(", ");
        parts.push(`${label.replace(/\s*\(([^)]+)\)/, ": $1")}, ${body}`);
      }
      if (parts.length) {
        const r0 = rules[0];
        return { answer: parts.join(". ") + `.${r0.checkedAt ? ` Цены с сайта курорта на ${r0.checkedAt}.` : ""}`, facts: [], activityId: a.id };
      }
    }
    if (/во сколько|до скольки|со скольки|часы работы|когда работает|работает ли|открыт/.test(q) && a.hoursByDay) {
      const groups = [];
      for (const d of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) {
        const h = a.hoursByDay[d], key = h ? h.join("–").replace("23:59", "24:00") : "закрыто";
        const g = groups[groups.length - 1];
        if (g && g.key === key) g.days.push(d); else groups.push({ key, days: [d] });
      }
      const txt = groups.map((g) => `${g.days.length > 2 ? DAY_SHORT[g.days[0]] + "–" + DAY_SHORT[g.days[g.days.length - 1]] : g.days.map((x) => DAY_SHORT[x]).join(", ")} ${g.key}`).join("; ");
      const todayD = opts && opts.today ? parseDate(opts.today) : null;
      const th = todayD && a.hoursByDate && isoOf(todayD) in a.hoursByDate ? a.hoursByDate[isoOf(todayD)] : null;
      const lead = th ? (th.length ? `сегодня ${th.join("–")}; по дням ` : "сегодня закрыто; по дням ") : "";
      const src = a.hoursSource ? ` Расписание ${a.hoursSource}.` : a.hoursWeek ? ` Это часы на неделю ${a.hoursWeek}, на ваши даты лучше уточнить.` : "";
      return { answer: `${a.name}: ${lead}${txt}.${src}${a.weatherDependent ? " В сильный мороз или ветер может не работать." : ""}`, facts: [], activityId: a.id };
    }
    if (/во сколько|до скольки|со скольки|часы работы|когда работает|работает ли|открыт/.test(q) && a.open) {
      return { answer: `${a.name}: с ${a.open} до ${a.close === "23:59" ? "полуночи" : a.close}${a.days ? ", по дням " + daysLabel(a.days) : ""}.${a.weatherDependent ? " В сильный мороз или ветер может не работать." : ""}`, facts: [], activityId: a.id };
    }
    return null;
  }

  // ---------- один ход диалога ----------
  const QUESTIONS = {
    who: "Кто едет: сколько взрослых, есть ли дети и сколько им лет?",
    when: "Когда хотите поехать: в выходные, в будни или в конкретные даты?",
    days: "На сколько дней: на день, на два или на три?",
  };
  // Наводящие вопросы перед первым планом: по одному, коротко, не больше трёх; «неважно» или «собери» сразу даёт план.
  const ENGAGE = {
    who: "Кто едет: вы один, вдвоём, с детьми или компанией? От этого зависит, что я поставлю на вечер.",
    interests: "Что для вас главное в этой поездке: склон, отдых с баней и спа, впечатления для детей или всего понемногу?",
    from: "Откуда поедете? Подскажу дорогу и время в пути, и план начнётся с вашего приезда.",
    wish: "Есть повод или особое желание? Например, первый раз на склоне, день рождения, романтический вечер или просто выспаться.",
  };
  const SKIP_RE = /(не\s*важно|неважно|без разницы|всё равно|все равно|собери|забери|собирай|покажи (план|сценари)|давай план|просто план|сразу план|пропуст|нет повода|ничего особ|нет,? спасибо|^нет[.!]?$)/;

  // Как доехать: строка про город гостя и главный факт курорта о дороге.
  function travelNote(snap, profile) {
    const parts = [];
    const c = profile.fromCity ? (snap.resort.cities || []).find((x) => norm(x.name).startsWith(profile.fromCity.slice(0, 5))) : null;
    if (c && (c.km || c.minutes)) parts.push(`От ${c.name.replace(/^Санкт-Петербург$/, "Петербурга").replace(/^(Абакан|Красноярск|Кызыл)$/, "$1а")} ${c.km ? "около " + c.km + " км" : ""}${c.km && c.minutes ? ", " : ""}${c.minutes ? "примерно " + (c.minutes >= 90 ? (Math.round(c.minutes / 6) / 10 + " ч").replace(".", ",") : c.minutes + " мин") + " в пути" : ""}.`);
    const rank = (x) => (/-RES-001/.test(x.objectId || "") ? 3 : /-(DST|ORG)-001/.test(x.objectId || "") ? 1 : 0);
    const f = (snap.facts || []).filter((x) => /добрат|доехат|доех/i.test(x.topic || "") && x.text && x.text.length > 40)
      .sort((a, b) => (rank(b) - rank(a)) || b.text.length - a.text.length)[0];
    if (f) { const t = f.text.replace(/^[^.]*«[^»]+»\.\s*/, "").split(/(?<=\.)\s/).slice(0, 3).join(" "); parts.push(t); }
    return { text: parts.join(" ").replace(/\s+/g, " ").trim(), fact: f || null };
  }

  function isUnclear(snap, text) {
    const t = norm(text);
    if (/\?/.test(text) || tokens(t).length > 1) return false;
    if (TOPIC_HINTS.some(([re]) => re.test(t)) || SYNONYMS.some(([re]) => re.test(t))) return false;
    const P = prepare(snap);
    for (const [, re] of P.keyRe) if (re.test(t)) return false;
    return true;
  }

  function respond(snap, state, text, opts = {}) {
    state = Object.assign({ profile: null, plan: null, awaiting: null, offerPlan: false, turns: 0, gaps: [] }, state || {});
    state.turns++;
    const t0 = Date.now();
    const intent = detectIntent(text, state);
    const res = { intent, answer: "", speech: "", plan: null, facts: [], discoveries: [], gap: null };
    const name = snap.resort.name;
    if (intent === "injection") {
      res.answer = "Я помогаю только с поездкой на курорт и отвечаю по данным курорта. Спросите о проживании, склоне, бане или попросите собрать план.";
    } else if (intent === "greeting") {
      res.answer = `Здравствуйте! Я помощник курорта ${name}. Отвечу на вопросы о курорте и соберу план поездки на 1–3 дня под ваш бюджет. Например: «хочу на выходные с дочкой 12 лет покататься».`;
    } else if (intent === "live") {
      res.answer = "Таких данных в реальном времени у меня нет: прогноз погоды и цену номера на конкретную дату лучше уточнить у курорта или в системе бронирования.";
      res.gap = { question: text, reason: "живые данные" };
    } else if (intent === "plan" || intent === "tweak") {
      if (intent === "tweak") {
        const tw = parseTweak(text);
        const banned = new Set(state.banned || []);
        if (tw.without) { for (const a of snap.activities) if (norm(a.name).includes(tw.without.slice(0, 4))) banned.add(a.id); }
        state.banned = [...banned];
        if (tw.dayType) { state.profile.dayType = tw.dayType; state.profile.startDate = null; }
        state.tweak = Object.assign({}, state.tweak, tw.cheaper ? { cheaper: true } : {}, tw.planB ? { planB: true } : {}, tw.roomLen ? { roomLen: Math.max(-2, Math.min(2, ((state.tweak || {}).roomLen || 0) + tw.roomLen)) } : {});
        if (tw.animator) state.animator = [...new Set([...(state.animator || []), tw.animator])];
      } else {
        state.profile = parseProfile(text, state.profile, opts.today, state.lastAsk);
        // «хотим квест», «аудиоспектакль за ужином» в просьбе о плане: сценарий Аниматора сразу в план
        const tw0 = parseTweak(text);
        if (tw0.animator) state.animator = [...new Set([...(state.animator || []), tw0.animator])];
      }
      const p = state.profile;
      const missing = [];
      if (!p.adults && !(p.kids || []).length) missing.push("who");
      if (!p.days && !p.dayType) missing.push("days");
      if ((p.kids || []).some((k) => k == null)) missing.push("who");
      // ответ на наводящий вопрос: запоминаем повод или пожелание своими словами гостя
      if (intent === "plan" && state.engageAsked && state.engageAsked.length && state.awaiting === "profile") {
        const lastQ = state.engageAsked[state.engageAsked.length - 1];
        if (SKIP_RE.test(norm(text))) state.engageDone = true;
        else if (lastQ === "wish") p.wish = text.slice(0, 200);
      }
      const askTravel = /(как (лучше )?(доехать|добраться|ехать|проехать)|на ч[её]м (ехать|добираться)|дорог[ау]|маршрут до)/.test(norm(text));
      let engage = null;
      // прямая просьба о сценарии, когда о госте уже достаточно известно: собираем сразу, уточнение — в конце ответа
      const rich = p.days && !p.adultsAssumed;
      if (rich && (SCEN_RE.test(norm(text)) || /(собери|составь|спланир)/.test(norm(text)))) state.engageDone = true;
      if (!missing.length && intent === "plan" && !opts.noEngage && !state.plan && !state.engageDone) {
        const asked = state.engageAsked || [];
        if (asked.length < 3) {
          const onlyKids = !(p.interests || []).some((i) => i !== "kids");
          engage = [p.adultsAssumed && !(p.kids || []).length && "who", onlyKids && "interests", !p.fromCity && (snap.resort.cities || []).length && "from", !p.wish && "wish"].find((k) => k && !asked.includes(k)) || null;
        }
      }
      if (missing.length && (state.askedCount || 0) < 3) {
        state.askedCount = (state.askedCount || 0) + 1;
        state.awaiting = "profile"; state.lastAsk = missing[0];
        res.answer = QUESTIONS[missing[0]];
      } else if (engage) {
        state.engageAsked = [...(state.engageAsked || []), engage];
        state.awaiting = "profile"; state.lastAsk = engage;
        let pre = "";
        if (askTravel && p.fromCity) { const tn = travelNote(snap, p); if (tn.text) { pre = "Дорога: " + tn.text + " "; state.travelTold = true; res.travel = tn.text; } }
        res.answer = pre + ENGAGE[engage];
        res.engage = engage;
      } else {
        if (!p.days) p.days = 2;
        if (!p.adults) p.adults = 2;
        p.kids = (p.kids || []).map((k) => (k == null ? 10 : k));
        const plan = buildPlan(snap, p, { today: opts.today, tweak: state.tweak, banned: state.banned, animator: state.animator });
        const rebuilt = !!state.plan;
        explainPlan(plan, p);
        state.plan = plan; state.awaiting = null; state.offerPlan = false; state.lastAsk = null;
        res.plan = plan; res.discoveries = plan.discoveries || [];
        res.answer = describeScenario(plan, p, rebuilt);
        res.context = [{ topic: "Портрет гостя", text: plan.portrait + (p.said && p.said.length ? " Слова гостя: «" + p.said.join("»; «") + "»." : "") },
          { topic: "Почему так", text: plan.why.join(" ") }];
        if (askTravel || (p.fromCity && !state.travelTold)) {
          const tn = travelNote(snap, p);
          if (tn.text) { const qi = res.answer.lastIndexOf(" ", res.answer.length - 2); const m = res.answer.match(/^(.*[.!])\s+([^.!?]*\?)$/s); res.answer = m ? `${m[1]} Дорога: ${tn.text} ${m[2]}` : res.answer + " Дорога: " + tn.text; state.travelTold = true; res.travel = tn.text;
            if (tn.fact) res.context.push({ objectId: tn.fact.objectId, topic: tn.fact.topic, text: tn.fact.text, status: tn.fact.status }); }
        }
        if (p.wish) res.context.push({ topic: "Повод и пожелание гостя", text: p.wish });
      }
    } else if ((res.direct = directAnswer(snap, text, opts))) {
      state.lastAsk = null;
      res.answer = res.direct.answer;
      res.facts = res.direct.facts || [];
      if (!state.plan && state.turns >= 2 && !state.offerPlan) { res.answer += " Собрать вам план поездки?"; state.offerPlan = true; }
    } else if (isUnclear(snap, text)) {
      // одно непонятное слово (часто ошибка распознавания речи): переспрашиваем, а не выдаём случайный факт
      res.answer = `Не уверен, что понял «${String(text).trim().replace(/[.!]+$/, "")}». Спросите о курорте или попросите план, например: «где поесть?» или «хочу на выходные покататься».`;
      res.clarify = true;
    } else {
      const found = searchFacts(snap, text);
      const best = found.hits[0];
      const composed = best && best.score > 2.5 ? composeFactAnswer(snap, text, found) : { answer: "" };
      if (!composed.answer) {
        res.answer = "Такой информации у меня пока нет. Я передам вопрос курорту, а пока можно уточнить у администратора.";
        res.gap = { question: text, reason: "нет фактов" };
      } else {
        res.answer = composed.answer + (composed.unverified ? " Данные ещё проверяются курортом." : "");
        res.facts = composed.facts.map((f) => ({ id: f.id, objectId: f.objectId, topic: f.topic, status: f.status }));
        // мягкий переход к плану
        if (!state.plan && state.turns >= 2 && !state.offerPlan) { res.answer += " Собрать вам план поездки?"; state.offerPlan = true; }
      }
      res.context = found.hits.map((h) => ({ objectId: h.fact.objectId, object: h.object && h.object.name, topic: h.fact.topic, text: h.fact.text, status: h.fact.status }));
    }
    if (res.gap) state.gaps.push(res.gap);
    res.speech = toSpeech(res.answer);
    res.ms = Date.now() - t0;
    return { state, result: res };
  }

  // Текст для озвучки: без телефонов, ссылок и почты; «₽» словом.
  function toSpeech(text) {
    return String(text)
      .replace(/https?:\/\/\S+/g, "").replace(/\S+@\S+/g, "").replace(/(\+7|8)[\s(]*\d{3,4}[)\s-]*[\d\s-]{6,}/g, "")
      .replace(/(\d)\s?₽/g, "$1 рублей").replace(/—/g, ",").replace(/\s{2,}/g, " ").trim();
  }

  return { ROOM_PROGRAMS, applyLive, hoursOn, animatorProgress, explainPlan, describeScenario, tokens, searchFacts, composeFactAnswer, parseProfile, parseTweak, detectIntent, priceFor, buildPlan, describePlan, respond, toSpeech, seasonOf, isHoliday, rub, prepare };
});
