/* NAES-OAU shared light/dark mode switch */
(() => {
  const body = document.body;
  const button = document.getElementById('themeToggle');
  if (!button) return;

  const storageKey = 'naes-theme-mode';
  let saved = null;
  try {
    saved = localStorage.getItem(storageKey) || localStorage.getItem('naes-home-theme');
  } catch (error) {
    saved = null;
  }

  function applyTheme(mode) {
    const dark = mode === 'dark';
    body.setAttribute('data-theme', dark ? 'dark' : 'light');
    button.textContent = dark ? '☀' : '☾';
    button.setAttribute('aria-pressed', dark ? 'true' : 'false');
    button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    button.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.setAttribute('content', dark ? '#171522' : '#35105E');
  }

  applyTheme(saved === 'dark' ? 'dark' : 'light');
  button.addEventListener('click', () => {
    const next = body.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try { localStorage.setItem(storageKey, next); } catch (error) { /* storage may be unavailable */ }
  });
})();
