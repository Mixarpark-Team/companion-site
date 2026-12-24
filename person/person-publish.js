/* СГЕНЕРИРОВАНО person/tools/build-site.mjs — не править, источник в папке person/ */
/* Публикация снимка человека (person-snapshot/1) из выгрузки «Кабинет человека · Мастер-база».
 * Принцип голосового модуля Героигора: редакция (листы кабинета) и выдача (снимок) разделены.
 * Работает в браузере (window.PersonPublish) и в Node (require), без сети и без зависимостей.
 * Так сайт-хозяин может подать блоку свою выгрузку, и снимок соберётся прямо у человека в браузере. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PersonPublish = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  // Версия снимка: 12 hex-знаков от содержимого (cyrb53 × 2), одинаково в браузере и в Node.
  function hash12(str) {
    const h = (seed) => { let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed; for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); } h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909); return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0"); };
    return (h(0) + h(1)).slice(0, 12);
  }
  // Шкалы кабинета (habitat-26/Sphere.gs): круг 0..3, частота 1..5, расстояние 1..5.
  const CIRCLES = { 0: "ядро", 1: "ближнее", 2: "дальнее", 3: "периферия" };
  const FREQ_DAYS = { 1: 1, 2: 7, 3: 30, 4: 120, 5: 365 };
  const FREQ_TEXT = { 1: "каждый день", 2: "каждую неделю", 3: "каждый месяц", 4: "несколько раз в год", 5: "реже" };
  const DIST_TEXT = { 1: "рядом", 2: "в том же городе", 3: "в регионе", 4: "в стране", 5: "в другой стране" };
  const KIND = { "Человек": "person", "Сообщество": "community", "Бизнес": "organization", "Территория": "place" };

  // Темы анкеты (habitat-26/Habitat.gs, HABITAT_SLOTS): вопрос для задания на сбор, если темы нет в СРЕДА.
  const SLOTS = [
    ["competence", "Компетенции и навыки", "Чем вы занимаетесь как эксперт? Что умеете делать лучше всего?"],
    ["experience", "Опыт и проекты", "Расскажите о главных проектах: что сделали, чем гордитесь?"],
    ["style", "Стиль работы и жизни", "Как вы любите работать: в команде или в одиночку, в каком ритме?"],
    ["time", "Время", "Сколько часов в неделю вы готовы отдавать новым проектам и людям?"],
    ["geo", "География", "Где вы живёте и работаете, куда готовы ездить?"],
    ["priorities", "Приоритеты и ценности", "Что для вас сейчас важнее всего?"],
    ["goals", "Цели", "Каких целей вы хотите достичь за ближайшие три месяца?"],
    ["requests", "Запросы", "Что вам сейчас нужно от других: люди, знания, площадки?"],
    ["give", "Что могу дать", "Что вы можете дать другим: научить, помочь, свести?"],
    ["strategy", "Стратегия", "Как вы планируете идти к целям, что первым шагом?"],
  ];

  // Один порядок рассказа о человеке (спецблоки 20.12): колонка СФЕРА → вопрос и подсказка.
  const STORY = [
    ["Роль", "{n}: кто это для вас, кем приходится?", "«Это мой старший брат»"],
    ["Знакомы", "{n}: как давно вы знакомы и как это началось?", "«Дружим с института, двадцать лет»"],
    ["Частота", "{n}: как часто вы видитесь?", "«Раз в месяц»"],
    ["Где_встречаемся", "{n}: где вы обычно видитесь?", "«У него на даче или созваниваемся»"],
    ["Важность", "{n}: насколько это важный для вас человек, от 1 до 5, и почему?", "«Пять: обсуждаю с этим человеком все решения»"],
    ["Полезен_мне", "{n}: чем помогает вам, что значит в вашей жизни?", "«Поддерживает, когда трудно»"],
    ["Я_полезен", "{n}: чем вы полезны этому человеку?", "«Помогаю с маркетингом его школы»"],
    ["Через", "{n}: с кем может вас свести?", "«Знаком с директором курорта»"],
  ];
  const SMART = [
    ["S", "Что именно должно получиться по цели «%»?"],
    ["M", "Как вы поймёте, что цель «%» достигнута: какое число или событие?"],
    ["A", "Что у вас уже есть для цели «%» и чего не хватает?"],
    ["R", "Зачем вам цель «%», что изменится?"],
    ["T", "К какой дате цель «%» и какой первый шаг?"],
  ];

  const s = (v) => (v == null ? "" : String(v).trim());
  const num = (v) => (v === "" || v == null || !isFinite(Number(v)) ? null : Number(v));
  const dateOf = (v) => (/^\d{4}-\d{2}-\d{2}/.test(s(v)) ? s(v).slice(0, 10) : null);
  const groupOf = (status, source) => {
    const st = s(status).toLowerCase(), src = s(source).toLowerCase();
    if (/подтвержд/.test(st)) return "подтверждено";
    if (/гипотез|ждёт ответа|сигнал/.test(st)) return "гипотеза";
    if (/отклон|скрыт/.test(st)) return "скрыто";
    return src === "от других" ? "от других" : "со слов";
  };
  // Чужие здоровье, деньги и взгляды не публикуются (спецблоки 20.12, data-model.md §5).
  const SENSITIVE = /(диабет|онколог|беремен|депресс|инвалид|лекарств|таблетк|болезн|болеет|диагноз|лечени|здоровь|долг|зарплат|доход|кредит|ипотек|политик|голосует|вер(ит|ующ)|религ)/i;

  /** Собрать снимок. viewer — кто будет читать: владелец видит всё, кроме скрытого; другим — только подтверждённое в открытых гранях. */
  const normT = (v) => String(v || "").toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, " ").trim();
  /** Ответ анкеты «Цели» → отдельные цели: по строкам, «;», нумерации и предложениям. */
  function splitGoals(text) {
    return String(text || "").split(/\n+|;\s*|\s*\d+[.)]\s+|\.\s+(?=[А-ЯЁA-Z])/).map((x) => goalTitle(x.replace(/^[-–—•\s]+|[.\s]+$/g, ""))).filter((x) => x.length >= 4);
  }
  /** «Цель: …», «Моя цель — …» → название без слова «цель» (замечание 25 повторного теста). */
  function goalTitle(x) {
    const s0 = String(x || "").trim(), t = s0.replace(/^(моя\s+|главная\s+)?цель(\s*№?\s*\d+)?\s*[:—–-]\s*/i, "").trim();
    return t === s0 ? t : t.charAt(0).toUpperCase() + t.slice(1);
  }
  // Срок цели словами: «за три месяца», «через месяц», «в течение года», «до 1 марта», «к 15.03», «к концу года».
  const MONTHS_GEN = ["январ", "феврал", "март", "апрел", "ма[яй]", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"];
  const NUM_WORDS = { один: 1, одну: 1, одна: 1, одного: 1, одной: 1, два: 2, две: 2, двух: 2, пару: 2, пара: 2, пары: 2, три: 3, трех: 3, четыре: 4, четырех: 4, пять: 5, пяти: 5, шесть: 6, шести: 6, семь: 7, семи: 7, восемь: 8, восьми: 8, девять: 9, девяти: 9, десять: 10, десяти: 10, двенадцать: 12, двенадцати: 12 };
  const iso = (d) => d.toISOString().slice(0, 10);
  /** Дата срока по тексту цели; base — от какой даты считать «через месяц» (дата записи или публикации). null, если срока нет. */
  function deadlineOf(text, base) {
    const t = String(text || "").toLowerCase().replace(/ё/g, "е");
    const b = new Date((/^\d{4}-\d{2}-\d{2}/.test(String(base || "")) ? String(base).slice(0, 10) : new Date().toISOString().slice(0, 10)) + "T00:00:00Z");
    const m0 = t.match(/(^|\D)(\d{4}-\d{2}-\d{2})/); if (m0) return m0[2];
    const future = (d) => { if (d < b) d.setUTCFullYear(d.getUTCFullYear() + 1); return iso(d); };
    const m1 = t.match(/(?:^|[^\p{L}])(?:до|к|по)\s+(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/u);
    if (m1) { const y = m1[3] ? (m1[3].length === 2 ? 2000 + Number(m1[3]) : Number(m1[3])) : b.getUTCFullYear(); const d = new Date(Date.UTC(y, Number(m1[2]) - 1, Number(m1[1]))); return m1[3] ? iso(d) : future(d); }
    const m2 = t.match(new RegExp("(?:^|[^\\p{L}])(?:до|к|по)\\s+(\\d{1,2})\\s+(" + MONTHS_GEN.join("|") + ")", "u"));
    if (m2) { const mi = MONTHS_GEN.findIndex((x) => new RegExp("^" + x).test(m2[2])); return future(new Date(Date.UTC(b.getUTCFullYear(), mi, Number(m2[1])))); }
    const SEASON = [[/(за|до конца|к концу)\s+зим|к весне/, 1, 28], [/(за|до конца|к концу)\s+весн|к лету/, 4, 31], [/(за|до конца|к концу)\s+лет[оа]|к осени/, 7, 31], [/(за|до конца|к концу)\s+осен|к зиме/, 10, 30]];
    for (const [re, mo, day] of SEASON) if (re.test(t)) return future(new Date(Date.UTC(b.getUTCFullYear(), mo, day)));
    if (/к концу года|до конца года/.test(t)) return b.getUTCFullYear() + "-12-31";
    if (/к концу месяца|до конца месяца/.test(t)) return iso(new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, 0)));
    // «за ближайшие три месяца», «в течение следующих двух недель», «в ближайший год» (замечание 31)
    const ADJ = "(?:(?:ближайш|следующ|эти|эту|этот|этих|предстоящ)[а-я]*\\s+)?";
    const m4 = t.match(/(?:^|[^а-я])в\s+(?:ближайш|следующ)[а-я]*\s+(день|неделю|месяц|год|полгода)/);
    if (m4) { const d = new Date(b); const u = m4[1]; if (u === "день") d.setUTCDate(d.getUTCDate() + 1); else if (u === "неделю") d.setUTCDate(d.getUTCDate() + 7); else if (u === "месяц") d.setUTCMonth(d.getUTCMonth() + 1); else if (u === "полгода") d.setUTCMonth(d.getUTCMonth() + 6); else d.setUTCFullYear(d.getUTCFullYear() + 1); return iso(d); }
    if (new RegExp("(за|через|в течение|в течении)\\s+" + ADJ + "пол(года|угода)").test(t)) { const d = new Date(b); d.setUTCMonth(d.getUTCMonth() + 6); return iso(d); }
    if (/(за|через|в течение|в течении)\s+полгода/.test(t)) { const d = new Date(b); d.setUTCMonth(d.getUTCMonth() + 6); return iso(d); }
    const m3 = t.match(new RegExp("(?:^|[^а-я])(за|через|в течение|в течении)\\s+" + ADJ + "(?:(\\d+|[а-я]+)\\s+)?(дн|день|дня|недел|месяц|год|года|лет)"));
    if (m3) {
      const n = m3[2] ? (/^\d+$/.test(m3[2]) ? Number(m3[2]) : NUM_WORDS[m3[2]]) : 1;
      if (!n) return null;
      const d = new Date(b), u = m3[3];
      if (/^д/.test(u)) d.setUTCDate(d.getUTCDate() + n); else if (/^недел/.test(u)) d.setUTCDate(d.getUTCDate() + 7 * n);
      else if (/^месяц/.test(u)) d.setUTCMonth(d.getUTCMonth() + n); else d.setUTCFullYear(d.getUTCFullYear() + n);
      return iso(d);
    }
    return null;
  }
  function publish(base, opts = {}) {
    const owner = opts.owner || base.owner;
    const viewer = opts.viewer || owner;
    const isOwner = viewer === owner;
    const sh = base.sheets || {};
    const rows = (name) => (sh[name] || []).filter((r) => [r["Ключ_владельца"], r["Ключ_сущности"]].includes(owner));
    const me = rows("ЛЮДИ")[0] || { "Ключ_сущности": owner, "Имя": "" };
    const facets = rows("ГРАНИ").map((f) => ({ id: f["ID_грани"], name: f["Название"], visibility: s(f["Видимость"]) || "только я", aiRead: s(f["Модель_ИИ_может_читать"]) === "да" }));
    const facetVis = Object.fromEntries(facets.map((f) => [f.name, f.visibility]));
    const visible = (facetName, group) => {
      if (group === "скрыто") return false;
      if (isOwner) return true;
      if (group !== "подтверждено") return false; // «со слов» и гипотезы — только автору сферы
      return facetVis[facetName] === "публично" || (facetVis[facetName] === "по ключу" && (opts.keyHolders || []).includes(viewer));
    };

    const nodes = [{ id: owner, kind: "person", name: s(me["Имя"]) || "Я", circle: -1, facet: "Эксперт", status: "подтверждено", attrs: { about: s(me["О_себе"]) } }];
    const links = [], facts = [], gaps = [], warnings = [];
    let fid = 0;
    const addFact = (node, topic, text, group, source, extra = {}) => {
      text = s(text);
      if (!text) return;
      const about = nodes.find((x) => x.id === node);
      if (about && about.kind === "person" && node !== owner && SENSITIVE.test(text)) { warnings.push(`факт о ${node} (${topic}) не опубликован: похоже на здоровье, деньги или взгляды другого человека`); return; }
      facts.push(Object.assign({ id: `PF-${++fid}`, node, topic, text, group, source }, extra));
    };

    // ---------- сфера: люди, сообщества, места ----------
    const sphere = rows("СФЕРА");
    const byName = {};
    for (const r of sphere) {
      const group = groupOf(r["Статус"], r["Источник"]);
      if (!visible(r["Грань"], group)) continue;
      const circle = num(r["Круг"]);
      const freq = num(r["Частота"]);
      const n = {
        id: r["ID"], kind: KIND[s(r["Тип"])] || "person", name: s(r["Имя"]), circle: circle == null ? 3 : circle,
        category: s(r["Категории"]).split(",")[0] || "", facet: s(r["Грань"]), status: group,
        attrs: {
          role: s(r["Роль"]), importance: num(r["Важность"]), frequency: freq, frequencyDays: freq ? FREQ_DAYS[freq] : null,
          distance: num(r["Расстояние"]), format: s(r["Формат"]), knownSince: s(r["Знакомы"]), where: s(r["Где_встречаемся"]),
          usefulToMe: s(r["Полезен_мне"]), iAmUseful: s(r["Я_полезен"]), through: s(r["Через"]), size: num(r["Количество"]),
          interests: [], lastSeen: null,
        },
      };
      nodes.push(n); byName[n.name.toLowerCase()] = n.id;
      const src = { sheet: "СФЕРА", id: r["ID"] };
      addFact(n.id, "role", n.attrs.role && `${n.name}: ${n.attrs.role}`, group, src);
      addFact(n.id, "circle", `${n.name}: круг «${CIRCLES[n.circle] || "периферия"}»`, group, src);
      if (freq) addFact(n.id, "frequency", `${n.name}: видитесь ${FREQ_TEXT[freq]}`, group, src);
      addFact(n.id, "where", n.attrs.where && `${n.name}: обычно видитесь ${n.attrs.where}`, group, src);
      addFact(n.id, "knownSince", n.attrs.knownSince && `${n.name}: знакомы ${n.attrs.knownSince}`, group, src);
      addFact(n.id, "usefulToMe", n.attrs.usefulToMe && `${n.name}: чем помогает вам, по вашим словам — «${n.attrs.usefulToMe}»`, group, src);
      addFact(n.id, "iAmUseful", n.attrs.iAmUseful && `${n.name}: чем вы полезны, по вашим словам — «${n.attrs.iAmUseful}»`, group, src);
      if (n.attrs.importance) addFact(n.id, "importance", `${n.name}: важность ${n.attrs.importance} из 5`, group, src);
      links.push({ id: `L-${r["ID"]}`, from: owner, to: n.id, type: n.kind === "community" ? "member_of" : n.kind === "place" ? "visited" : "knows", status: group, facet: n.facet, circle: n.circle, source: "СФЕРА" });
      // задания на сбор: один порядок рассказа, сначала ядро и ближний круг
      if (isOwner && n.kind === "person" && n.circle <= 2) {
        for (const [col, q, hint] of STORY) {
          if (col === "Через" || (col === "Я_полезен" && n.circle > 1)) continue;
          if (n.category === "family" && (col === "Знакомы" || col === "Я_полезен")) continue;
          if (!s(r[col])) gaps.push({ id: `GAP-${r["ID"]}-${col}`, node: n.id, field: col, question: q.replace("{n}", n.name), hint, priority: n.circle * 10 + STORY.findIndex((x) => x[0] === col) });
        }
      }
    }
    // связь «через кого»
    for (const n of nodes) {
      // в колонке «Через» кабинет может хранить ID узла (S-…): показываем имя, а служебный номер наружу не выходит (замечание 29)
      if (n.attrs && n.attrs.through && /^[A-Z]{1,4}-[\w-]+$/.test(n.attrs.through)) {
        const byIdNode = nodes.find((x) => x.id === n.attrs.through);
        n.attrs.throughId = n.attrs.through;
        n.attrs.through = byIdNode ? byIdNode.name : "";
      }
      const via = n.attrs && n.attrs.through && (n.attrs.throughId ? (nodes.some((x) => x.id === n.attrs.throughId) ? n.attrs.throughId : null) : byName[n.attrs.through.toLowerCase()]);
      if (via) links.push({ id: `L-VIA-${n.id}`, from: via, to: n.id, type: "knows", status: n.status, facet: n.facet, source: "СФЕРА.Через" });
    }

    // ---------- среда: факты о себе и заметки Компаньона ----------
    const have = new Set();
    for (const r of rows("СРЕДА")) {
      const group = groupOf(r["Статус"]);
      if (!isOwner && (group !== "подтверждено" || facetVis["Эксперт"] !== "публично")) continue; // «О себе» = грань «Эксперт»
      const slot = s(r["Слот"]);
      const src = { sheet: "СРЕДА", id: r["ID_факта"] };
      const m = slot.match(/^(встреча|интерес|заметка):(.+)$/);
      if (m) {
        const n = nodes.find((x) => x.id === m[2]);
        if (!n) continue;
        if (m[1] === "встреча") {
          const d = dateOf(r["Время_смысла"]);
          if (d && (!n.attrs.lastSeen || d > n.attrs.lastSeen)) n.attrs.lastSeen = d;
          addFact(n.id, "met", `${d ? d.split("-").reverse().join(".") : ""}: ${s(r["Значение"])}`.replace(/^: /, ""), group, src, { date: d });
        } else if (m[1] === "интерес") {
          n.attrs.interests.push(...s(r["Значение"]).toLowerCase().split(/[,;]\s*/).filter(Boolean));
          addFact(n.id, "interests", `${n.name}: интересы — ${s(r["Значение"])}`, group, src);
        } else addFact(n.id, "note", s(r["Значение"]), group, src, { date: dateOf(r["Время_смысла"]) });
        continue;
      }
      have.add(slot);
      addFact(owner, slot, s(r["Значение"]), group, src, { timeSense: s(r["Время_смысла"]) });
    }
    if (isOwner) for (const [id, name, q] of SLOTS) if (!have.has(id) && !(id === "goals" && (isOwner ? rows("ЦЕЛИ") : []).length)) gaps.push({ id: `GAP-ME-${id}`, node: owner, field: id, question: q, hint: name, priority: 5 + SLOTS.findIndex((x) => x[0] === id) });

    // ---------- цели (SMART) ----------
    const goals = [];
    for (const r of isOwner ? rows("ЦЕЛИ") : []) {
      const title = goalTitle(s(r["Цель"]));
      const g = { id: r["ID"], title, S: s(r["S"]), M: s(r["M"]), A: s(r["A"]), R: s(r["R"]), T: s(r["T"]), deadline: dateOf(r["T"]) || deadlineOf(r["T"], dateOf(r["Создана"]) || opts.now) || deadlineOf(title, dateOf(r["Создана"]) || opts.now), status: s(r["Статус"]) };
      goals.push(g);
      nodes.push({ id: g.id, kind: "goal", name: title, circle: -1, facet: "Эксперт", status: "со слов", attrs: { deadline: g.deadline } });
      links.push({ id: `L-${g.id}`, from: owner, to: g.id, type: "plans", status: "со слов", facet: "Эксперт", source: "ЦЕЛИ" });
      const src = { sheet: "ЦЕЛИ", id: g.id };
      addFact(g.id, "goal", `Цель: ${title}${g.deadline ? `, срок ${g.deadline.split("-").reverse().join(".")}` : ""}`, "со слов", src);
      for (const [k] of SMART) if (g[k]) addFact(g.id, "smart-" + k, g[k], "со слов", src);
      SMART.forEach(([k, q], i) => { if (!g[k]) gaps.push({ id: `GAP-${g.id}-${k}`, node: g.id, field: k, question: q.replace("%", title), hint: "SMART", priority: 3 + i }); });
    }

    // ---------- цели из разговора анкеты: СРЕДА, слот goals (кабинет пишет цели туда, а не в ЦЕЛИ) ----------
    if (isOwner) for (const r of rows("СРЕДА").filter((x) => s(x["Слот"]) === "goals")) {
      splitGoals(s(r["Значение"])).forEach((title, i) => {
        if (goals.some((g) => normT(g.title) === normT(title))) return;     // уже перенесена в лист ЦЕЛИ
        const g = { id: `G-S-${s(r["ID_факта"]) || "x"}-${i + 1}`, title, S: "", M: "", A: "", R: "", T: "", deadline: deadlineOf(title, dateOf(r["Создан"]) || opts.now), status: "в работе", origin: { sheet: "СРЕДА", id: s(r["ID_факта"]) } };
        goals.push(g);
        nodes.push({ id: g.id, kind: "goal", name: title, circle: -1, facet: "Эксперт", status: groupOf(r["Статус"]), attrs: { deadline: g.deadline } });
        links.push({ id: `L-${g.id}`, from: owner, to: g.id, type: "plans", status: groupOf(r["Статус"]), facet: "Эксперт", source: "СРЕДА.goals" });
        addFact(g.id, "goal", `Цель: ${title}${g.deadline ? `, срок ${g.deadline.split("-").reverse().join(".")}` : ""}`, groupOf(r["Статус"]), { sheet: "СРЕДА", id: s(r["ID_факта"]) });
        SMART.forEach(([k, q], j) => gaps.push({ id: `GAP-${g.id}-${k}`, node: g.id, field: k, question: q.replace("%", title), hint: "SMART", priority: 3 + j }));
      });
    }

    // ---------- гипотезы: только владельцу и только как вопрос ----------
    if (isOwner) for (const r of rows("ГИПОТЕЗЫ")) {
      if (!/ждёт|новая|сигнал/.test(s(r["Статус"]))) continue;
      addFact(owner, "hypothesis", s(r["Текст"]), "гипотеза", { sheet: "ГИПОТЕЗЫ", id: r["ID"] }, { basis: s(r["Основания"]).split(/,\s*/).filter(Boolean), confidence: num(r["Уверенность"]) });
    }

    gaps.sort((a, b) => a.priority - b.priority);
    const body = { person: { key: owner, name: s(me["Имя"]), about: s(me["О_себе"]) }, facets, nodes, links, facts, goals, gaps };
    const version = hash12(JSON.stringify(body));
    return Object.assign({ schema: "person-snapshot/1", version, publishedAt: opts.now || new Date().toISOString(), viewer, synthetic: /СИНТЕТИЧ/.test(base.note || "") }, body, { warnings });
  }

  /** Граф в едином формате spatial-graph/1 (contract/GRAPH.md): узлы и связи без фактов «со слов» для чужих глаз. */
  function toGraph(snap) {
    return {
      schema: "spatial-graph/1", owner: snap.person.key, version: snap.version,
      nodes: snap.nodes.map((n) => ({ id: n.id, kind: n.kind, name: n.name, status: n.status, facts: snap.facts.filter((f) => f.node === n.id).map((f) => ({ topic: f.topic, text: f.text, status: f.group, source: f.source.sheet })), attrs: { circle: n.circle, facet: n.facet } })),
      links: snap.links,
    };
  }


  return { publish, toGraph, splitGoals, goalTitle, deadlineOf, CIRCLES, FREQ_DAYS, FREQ_TEXT, DIST_TEXT, SLOTS, STORY, hash12 };
});
