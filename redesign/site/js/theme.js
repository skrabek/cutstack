/* Runs before the page is drawn, so the chosen light or dark theme never flashes. */
(function () {
  "use strict";
  var theme = "auto";
  try { theme = (JSON.parse(localStorage.getItem("cutstack-prefs")) || {}).theme || "auto"; } catch (e) { /* storage blocked: follow the device */ }
  var el = document.documentElement;
  el.setAttribute("data-color-mode", theme);
  el.setAttribute("data-light-theme", "light");
  el.setAttribute("data-dark-theme", "dark");
}());
