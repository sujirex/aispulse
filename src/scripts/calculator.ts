import type { CalculatorSpec, Values } from '../calculators/types';

/** Binds a rendered CalculatorPage to its spec: read inputs → compute → update results. */
export function mount(spec: CalculatorSpec) {
  const root = document.querySelector<HTMLElement>(`[data-calc="${spec.key}"]`);
  if (!root) return;
  const $ = (sel: string) => root.querySelector<HTMLElement>(sel);
  const setText = (sel: string, text: string | undefined) => { const el = $(sel); if (el) el.textContent = text ?? ''; };

  // Restore values from a shared link (?P=50&rpm=1500…)
  const params = new URLSearchParams(location.search);
  for (const i of spec.inputs) {
    const p = params.get(i.id);
    if (p === null) continue;
    if (i.kind === 'number' || i.kind === 'select') { const el = root.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${i.id}"]`); if (el) el.value = p; }
    else if (i.kind === 'chips') { const el = root.querySelector<HTMLInputElement>(`[name="${i.id}"][value="${CSS.escape(p)}"]`); if (el) el.checked = true; }
    else { const el = root.querySelector<HTMLInputElement>(`[name="${i.id}"]`); if (el) el.checked = p === '1'; }
  }

  function read(): Values {
    const v: Values = {};
    for (const i of spec.inputs) {
      if (i.kind === 'number') {
        const raw = root!.querySelector<HTMLInputElement>(`[name="${i.id}"]`)?.value.trim() ?? '';
        v[i.id] = raw === '' ? null : Number(raw);
      } else if (i.kind === 'select') {
        v[i.id] = root!.querySelector<HTMLSelectElement>(`[name="${i.id}"]`)?.value ?? i.default;
      } else if (i.kind === 'chips') {
        v[i.id] = root!.querySelector<HTMLInputElement>(`[name="${i.id}"]:checked`)?.value ?? i.default;
      } else {
        v[i.id] = root!.querySelector<HTMLInputElement>(`[name="${i.id}"]`)?.checked ?? i.default;
      }
    }
    return v;
  }

  function render() {
    const values = read();
    // conditional fields (mode switches)
    root!.querySelectorAll<HTMLElement>('[data-show-id]').forEach((el) => {
      el.hidden = !(el.dataset.showIn ?? '').split('|').includes(String(values[el.dataset.showId!]));
    });
    // select hints (e.g. material strengths)
    root!.querySelectorAll<HTMLElement>('[data-sub-for]').forEach((h) => {
      const sel = root!.querySelector<HTMLSelectElement>(`[name="${h.dataset.subFor}"]`);
      h.textContent = sel?.selectedOptions[0]?.dataset.sub ?? '';
    });
    let out;
    try { out = spec.compute(values); } catch (e) { out = { error: e instanceof Error ? e.message : 'Calculation error' }; }
    const card = $('[data-r="card"]')!;
    card.classList.remove('pass', 'warn', 'fail', 'info');
    const dg = $('[data-diagram]');
    if ('error' in out) {
      card.classList.add('fail');
      setText('[data-r="badge"]', 'INPUT');
      setText('[data-r="verdict"]', out.error);
      ['hero-value', 'side-value', 'meter-pct'].forEach((k) => setText(`[data-r="${k}"]`, '—'));
      ['hero-unit', 'detail', 'side-sub', 'meter-text'].forEach((k) => setText(`[data-r="${k}"]`, ''));
      const mf = $('[data-r="meter-fill"]'); if (mf) mf.style.width = '0%';
      if (dg && spec.diagram) dg.innerHTML = spec.diagram(values, null);
      for (let k = 0; k < spec.valueCount; k++) setText(`[data-v-value="${k}"]`, '—');
      for (let k = 0; k < spec.stepCount; k++) { setText(`[data-s-expr="${k}"]`, ''); setText(`[data-s-result="${k}"]`, ''); }
      return;
    }
    const r = out;
    card.classList.add(r.status);
    setText('[data-r="badge"]', r.status === 'pass' ? 'PASS' : r.status === 'warn' ? 'CHECK' : r.status === 'fail' ? 'FAIL' : 'RESULT');
    setText('[data-r="verdict"]', r.verdict);
    setText('[data-r="hero-value"]', r.hero.value);
    $('[data-r="hero"]')?.classList.toggle('long', r.hero.value.length > 14);
    setText('[data-r="hero-unit"]', r.hero.unit);
    setText('[data-r="detail"]', r.detail);
    if (r.side) {
      setText('[data-r="side-label"]', r.side.label);
      setText('[data-r="side-value"]', r.side.value);
      setText('[data-r="side-sub"]', r.side.sub);
    }
    if (r.meter) {
      setText('[data-r="meter-label"]', r.meter.label);
      setText('[data-r="meter-pct"]', `${Math.round(r.meter.ratio * 100)} %`);
      setText('[data-r="meter-text"]', r.meter.text);
      const mf = $('[data-r="meter-fill"]'); if (mf) mf.style.width = `${Math.min(100, Math.max(0, r.meter.ratio * 100))}%`;
    }
    if (dg && spec.diagram) dg.innerHTML = spec.diagram(values, r);
    for (let k = 0; k < spec.valueCount; k++) {
      const x = r.values[k], cell = $(`[data-v-cell="${k}"]`), head = $(`[data-g-head="${k}"]`);
      if (cell) cell.hidden = !x;
      const g = x?.group && x.group !== r.values[k - 1]?.group ? x.group : '';
      if (head) { head.hidden = !g; head.textContent = g; }
      if (!x) continue;
      setText(`[data-v-label="${k}"]`, x.label); setText(`[data-v-value="${k}"]`, x.value); setText(`[data-v-unit="${k}"]`, x.unit);
    }
    for (let k = 0; k < spec.stepCount; k++) {
      const st = r.steps[k], row = $(`[data-s-row="${k}"]`);
      if (row) row.hidden = !st;
      if (st) { setText(`[data-s-expr="${k}"]`, st.expr); setText(`[data-s-result="${k}"]`, st.result); }
    }
    document.dispatchEvent(new CustomEvent('calc:result', { detail: { key: spec.key, values, result: r } }));
  }

  // Remember recently used calculators for the home page (per browser; storage may be unavailable)
  try {
    const KEY = 'ap-recent', me = { key: spec.key, title: spec.title, href: location.pathname };
    const list = JSON.parse(localStorage.getItem(KEY) || '[]') as typeof me[];
    localStorage.setItem(KEY, JSON.stringify([me, ...list.filter((x) => x && x.key !== me.key)].slice(0, 6)));
  } catch { /* private mode or storage blocked */ }

  root.addEventListener('input', render);
  root.addEventListener('change', render);
  render();

  // Phones: enlarge the diagram to its drawing size (scroll sideways)
  root.querySelector<HTMLButtonElement>('[data-zoom]')?.addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLButtonElement, fig = btn.closest('figure')!;
    const on = fig.classList.toggle('zoomed');
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? 'Fit to screen' : 'Enlarge diagram';
  });

  // Page actions
  document.querySelector('[data-action="print"]')?.addEventListener('click', () => {
    // put the exact inputs on the printout so it can be reproduced
    const u = new URL(location.href); u.search = '';
    for (const [k, x] of Object.entries(read())) if (x !== null) u.searchParams.set(k, typeof x === 'boolean' ? (x ? '1' : '0') : String(x));
    const src = document.querySelector<HTMLElement>('[data-print-src]');
    if (src) src.textContent = `Calculated with AISPulse on ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} · ${u.toString()}`;
    print();
  });
  document.querySelector('[data-action="copy-link"]')?.addEventListener('click', async (e) => {
    const v = read(); const u = new URL(location.href); u.search = '';
    for (const [k, x] of Object.entries(v)) if (x !== null) u.searchParams.set(k, typeof x === 'boolean' ? (x ? '1' : '0') : String(x));
    const btn = e.currentTarget as HTMLButtonElement;
    try { await navigator.clipboard.writeText(u.toString()); btn.textContent = 'Link copied'; }
    catch { history.replaceState(null, '', u); btn.textContent = 'Link in address bar'; }
    setTimeout(() => { btn.textContent = 'Copy link'; }, 2000);
  });
}
