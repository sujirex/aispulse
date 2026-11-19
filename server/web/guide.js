const THEME_KEY = 'aispulse-theme';
let theme = document.documentElement.getAttribute('data-theme') || 'light';

function applyTheme(t) {
  theme = t;
  document.documentElement.setAttribute('data-theme', t);
  if (arguments[1] !== false) { try { localStorage.setItem(THEME_KEY, t); } catch (e) {} }
  const btn = document.getElementById('btn-theme');
  btn.innerHTML = t === 'dark'
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M2 12h2M20 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
}

document.getElementById('btn-theme').addEventListener('click', () => applyTheme(theme === 'dark' ? 'light' : 'dark'));
applyTheme(theme, false);
