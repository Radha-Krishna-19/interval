// Runs before anything is drawn, so a dark-theme user never sees a white flash.
(function () {
  try {
    var t = localStorage.getItem('iv_theme');
    if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t;
  } catch {
    /* storage blocked: the system theme is used */
  }
})();
