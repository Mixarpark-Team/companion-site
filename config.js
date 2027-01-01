/* Адреса серверной части. Пусто — приложение работает само, на данных устройства.
 * wikiUrl: вебхук n8n «Wiki · Компаньон» (пересказ Gemini и озвучка).
 * liveUrl: вебхук n8n «Компаньон · Склон сегодня» (какие склоны работают и часы сегодня, с сайта курорта; только Золотая долина).
 * ratingUrl: вебхук n8n «Компаньон · Оценки сценариев» (анонимная оценка 1–5 → лист «Оценки»).
 * gasUrl: веб-приложение Apps Script Компаньона (снимки, пробелы, кэш, вход и планы гостей). */
window.VP_CONFIG = {
  wikiUrl: "https://mixarpark.app.n8n.cloud/webhook/companion-wiki",
  liveUrl: "https://mixarpark.app.n8n.cloud/webhook/companion-live",
  ratingUrl: "https://mixarpark.app.n8n.cloud/webhook/companion-rating",
  gasUrl: "https://script.google.com/macros/s/AKfycbyVr_Es2RqG0vr6fY3OoGosPI3asmvurL9bhLyAGpEfIDvdxsIswL3E4q6k-gU-uh7eoA/exec",
  serverVoice: true,    // true — голос Gemini через n8n, при ошибке голос телефона; false — только голос телефона (решение 14.12, 01:22 UTC: голос Gemini)
  requireLogin: true    // true — путь гостя начинается со входа (нужен gasUrl)
};
