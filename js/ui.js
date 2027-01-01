// Мелкие помощники интерфейса. Текст всегда вставляется как текст, не как HTML.
export const $ = (id) => document.getElementById(id);

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (['value', 'checked', 'readOnly'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

const PATHS = {
  sick: 'M12 4v16M4 12h16',
  vac: 'M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M12 1v3M12 20v3M1 12h3M20 12h3M4.2 4.2l2 2M17.8 17.8l2 2M19.8 4.2l-2 2M6.2 17.8l-2 2',
  skip: 'M5 12h14',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  money: 'M17 6.5A7 7 0 1 0 17 17.5M3 10.5h10M3 13.5h10',
  tasks: 'M3 6l2 2 3-3M3 13l2 2 3-3M11 7h10M11 14h10M11 20h10',
  spend: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  home: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
};
export function icon(name, width = 2) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const path = document.createElementNS(ns, 'path');
  for (const [k, v] of Object.entries({
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': width,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })) svg.setAttribute(k, v);
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

// Шкала из рисок: lit(i) даёт класс риски, mark — положение стрелки от 0 до 1
export function ruler(n, lit, mark) {
  return h('div', { class: 'ruler', 'aria-hidden': 'true' },
    Array.from({ length: n }, (_, i) => h('i', { class: lit(i) || '' })),
    mark !== null && mark !== undefined && h('b', { style: `left:${Math.min(1, Math.max(0, mark)) * 100}%` }));
}
// Круговая шкала, заполненная на долю frac
export function ring(frac, n = 60) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '-50 -50 100 100');
  svg.setAttribute('class', 'dial');
  svg.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < n; i++) {
    const on = i < Math.round(frac * n);
    const a = (i / n) * 2 * Math.PI;
    const l = document.createElementNS(ns, 'line');
    const [r1, r2] = [on ? 42 : 44, 49];
    l.setAttribute('x1', (Math.sin(a) * r1).toFixed(2)); l.setAttribute('y1', (-Math.cos(a) * r1).toFixed(2));
    l.setAttribute('x2', (Math.sin(a) * r2).toFixed(2)); l.setAttribute('y2', (-Math.cos(a) * r2).toFixed(2));
    if (on) l.setAttribute('class', 'on');
    svg.append(l);
  }
  return svg;
}

const f2 = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const f0 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
export const eur = (x) => `${f2.format(x)} €`;
export const eur0 = (x) => `${Math.round(x).toLocaleString('ru-RU')} €`;
export const num = (x) => f0.format(x);
export const signed = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + eur(Math.abs(x));
export function plural(n, one, few, many) {
  const a = n % 100, b = n % 10;
  return `${n} ${a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many}`;
}
// «1,25» и «1.25» → число; пусто → null; ошибка → NaN
export function parseNum(s) {
  const t = s.replace(/[\s€%]/g, '').replace(',', '.');
  if (!t) return null;
  return /^\d{1,6}(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

let timer;
export function toast(text, action, fn) {
  const t = $('toast');
  clearTimeout(timer);
  t.replaceChildren(h('span', null, text));
  if (action) t.append(h('button', { onclick: () => { t.hidden = true; fn(); } }, action));
  t.hidden = false;
  timer = setTimeout(() => { t.hidden = true; }, action ? 6000 : 3000);
}

export function ask(text, yes) {
  return new Promise((resolve) => {
    const d = h('dialog', { onclose: () => { resolve(d.returnValue === 'yes'); d.remove(); } },
      h('p', null, text),
      h('div', { class: 'btns' },
        h('button', { class: 'btn sec', onclick: () => d.close('no') }, 'Отмена'),
        h('button', { class: 'btn', onclick: () => d.close('yes') }, yes)));
    document.body.append(d);
    d.showModal();
  });
}
