/* Appearance is a local display preference, independent of account and audio state. */
(function () {
  'use strict';
  const key = 'fsm_studio_theme';
  const root = document.documentElement;
  let theme = 'dark';
  try { if (localStorage.getItem(key) === 'light') theme = 'light'; } catch { /* Storage is optional. */ }

  function apply() {
    root.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f7f8fa' : '#0c1518');
    const button = document.getElementById('themeToggle');
    const label = document.getElementById('themeLabel');
    const english = root.lang === 'en';
    if (label) label.textContent = theme === 'light'
      ? (english ? 'Porcelain blue' : '暖白深藍')
      : (english ? 'Midnight teal' : '深色青綠');
    if (button) {
      const next = theme === 'light'
        ? (english ? 'Switch to midnight teal' : '切換為深色青綠風格')
        : (english ? 'Switch to porcelain blue' : '切換為暖白深藍風格');
      button.setAttribute('aria-pressed', String(theme === 'light'));
      button.setAttribute('aria-label', next);
      button.setAttribute('title', next);
    }
  }

  // Set before the stylesheet paints; unavailable storage falls back to the original theme.
  apply();
  document.addEventListener('DOMContentLoaded', function () {
    apply();
    document.getElementById('themeToggle')?.addEventListener('click', function () {
      theme = theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(key, theme); } catch { /* Keep the preference for this page. */ }
      apply();
    });
    document.getElementById('langToggle')?.addEventListener('click', function () {
      queueMicrotask(apply);
    });
  });
  window.addEventListener('storage', function (event) {
    if (event.key !== key && event.key !== null) return;
    theme = event.newValue === 'light' ? 'light' : 'dark';
    apply();
  });
})();
