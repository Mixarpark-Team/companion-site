/* Компаньон курорта · встраивание на любой сайт (Mixarpark).
 * <script src="https://companion.mixarpark.com/embed.js" data-resort="zolotaya-dolina" data-lock="1" data-height="640"></script>
 * Создаёт iframe рядом со скриптом. События Компаньона приходят на window как CustomEvent «companion:ready», «companion:answer», «companion:plan», «companion:scenario», «companion:achievement».
 * Управление: window.MixarparkCompanion.ask("Как доехать?"), window.MixarparkCompanion.setResort("ergaki").
 */
(function () {
  var me = document.currentScript;
  var base = new URL(".", me.src).href;
  var resort = me.getAttribute("data-resort") || "";
  var lock = me.getAttribute("data-lock") === "1" ? "&lock=1" : "";
  var h = me.getAttribute("data-height") || "640";
  var f = document.createElement("iframe");
  f.src = base + "?embed=1" + (resort ? "&resort=" + encodeURIComponent(resort) : "") + lock;
  f.title = "Компаньон курорта";
  f.allow = "microphone; autoplay";
  f.loading = "lazy";
  f.style.cssText = "width:100%;max-width:520px;height:" + h + "px;border:0;border-radius:16px;box-shadow:0 2px 16px rgba(0,0,0,.12)";
  me.parentNode.insertBefore(f, me.nextSibling);
  var origin = new URL(base).origin;
  window.addEventListener("message", function (e) {
    if (e.origin !== origin || e.source !== f.contentWindow || !e.data || e.data.source !== "mixarpark-companion") return;
    window.dispatchEvent(new CustomEvent("companion:" + e.data.type, { detail: e.data }));
  });
  function send(msg) { msg.source = "mixarpark-companion-host"; f.contentWindow && f.contentWindow.postMessage(msg, origin); }
  window.MixarparkCompanion = { frame: f, ask: function (t) { send({ type: "ask", text: String(t) }); }, setResort: function (id) { send({ type: "resort", id: String(id) }); } };
})();
