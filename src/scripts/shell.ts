/** App shell behaviour: theme toggle, mobile menu, collapsible sidebar groups, search, scroll memory. */
export function initShell() {
  const root = document.documentElement;
  const store = {
    get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
  };

  // Theme (same key as the legacy pages so the choice carries across)
  document.querySelector('[data-theme-toggle]')?.addEventListener('click', () => {
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    store.set('aispulse-theme', next);
    document.dispatchEvent(new CustomEvent('sp:theme'));
  });

  // Mobile menu
  const menuBtn = document.querySelector<HTMLButtonElement>('[data-menu]');
  const setMenu = (open: boolean) => {
    document.body.classList.toggle('nav-open', open);
    menuBtn?.setAttribute('aria-expanded', String(open));
  };
  menuBtn?.addEventListener('click', () => setMenu(!document.body.classList.contains('nav-open')));
  document.querySelector('[data-menu-close]')?.addEventListener('click', () => setMenu(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

  const sb = document.querySelector<HTMLElement>('.sidebar');
  if (!sb) return;

  // Collapsible groups, remembered (active group always opens)
  let saved: Record<string, boolean> = {};
  try { saved = JSON.parse(store.get('ap-nav-open') || '{}'); } catch { saved = {}; }
  const groups = [...sb.querySelectorAll<HTMLElement>('.group[data-group]')];
  groups.forEach((g) => {
    const head = g.querySelector<HTMLButtonElement>('.group-head');
    if (saved[g.dataset.group!] && !g.classList.contains('open')) { g.classList.add('open'); head?.setAttribute('aria-expanded', 'true'); }
    head?.addEventListener('click', () => {
      const open = !g.classList.contains('open');
      g.classList.toggle('open', open); head.setAttribute('aria-expanded', String(open));
      const st: Record<string, boolean> = {};
      groups.forEach((x) => { st[x.dataset.group!] = x.classList.contains('open'); });
      store.set('ap-nav-open', JSON.stringify(st));
    });
  });

  // Search (header box filters the sidebar; Enter opens the first match)
  const q = document.querySelector<HTMLInputElement>('#tool-search');
  const links = [...sb.querySelectorAll<HTMLAnchorElement>('.nav-link[data-label]')];
  q?.addEventListener('input', () => {
    const t = q.value.trim().toLowerCase();
    sb.classList.toggle('searching', !!t);
    links.forEach((a) => a.classList.toggle('is-hidden', !!t && !a.dataset.label!.includes(t)));
    groups.forEach((g) => {
      const any = g.querySelector('.nav-link:not(.is-hidden)');
      g.classList.toggle('is-hidden', !!t && !any);
      g.classList.toggle('match', !!t && !!any);
    });
    if (t && window.innerWidth <= 900) setMenu(true);
  });
  q?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const first = links.find((a) => !a.classList.contains('is-hidden') && a.getAttribute('href') !== '/'); if (first) location.href = first.href; }
    if (e.key === 'Escape') { q.value = ''; q.dispatchEvent(new Event('input')); q.blur(); }
  });
  document.addEventListener('keydown', (e) => {
    const tag = (document.activeElement as HTMLElement | null)?.tagName ?? '';
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(tag)) { e.preventDefault(); q?.focus(); }
  });

  // Keep the sidebar scroll position between pages
  const y = sessionStorage.getItem('ap-nav-scroll');
  if (y !== null) sb.scrollTop = parseInt(y, 10) || 0;
  sb.querySelector('.nav-link.active')?.scrollIntoView({ block: 'nearest' });
  addEventListener('pagehide', () => { try { sessionStorage.setItem('ap-nav-scroll', String(sb.scrollTop)); } catch { /* ignore */ } });
}
