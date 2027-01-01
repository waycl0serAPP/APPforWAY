import { addDays, addMonths, dayNumber, isDate, monthDays, nowMinutes, pad, today, weekday, ymOf } from './dates.js';
import { holidayName } from './holidays.js';
import { planned, SHIFT_TIMES } from './rotation.js';
import { calendarNorm, computeMonth, dayMark, hoursDone, kindOf, shiftHours, sickIndex, spanOf, withoutMarks } from './payroll.js';
import { baseFor, CATS, frequent, guess, SAVE, savingPlan, savingsTotal, summary } from './expenses.js';
import { parse } from './dictate.js';
import { isTime, localBackend, memoryBackend, Store, telegramBackend } from './storage.js';
import { $, ask, eur, eur0, h, icon, num, parseNum, plural, ring, ruler, signed, toast } from './ui.js';

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_G = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const WD_FULL = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
const KIND = { off: 'Выходной', day: 'Дневная', night: 'Ночная', sick: 'Больничный', vac: 'Отпуск', skip: 'Пропуск без оплаты' };
const dd = (iso) => Number(iso.slice(8));
const mm = (iso) => Number(iso.slice(5, 7)) - 1;
const dateText = (iso) => `${dd(iso)} ${MONTHS_G[mm(iso)]}`;
const shortDate = (iso) => `${WD[weekday(iso)]}, ${dateText(iso)}`;
const fullDate = (iso) => `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/* ---------- запуск ---------- */

const tg = window.Telegram?.WebApp;
const inTelegram = !!tg && tg.platform !== 'unknown';
const tgHas = (v) => inTelegram && tg.isVersionAtLeast(v);
let storageWarning = '';

function pickBackend() {
  if (tgHas('6.9')) return telegramBackend(tg.CloudStorage);
  if (inTelegram) storageWarning = 'Старая версия Telegram: данные останутся только на этом устройстве. Обнови Telegram.';
  try {
    localStorage.setItem('grafik-test', '1');
    localStorage.removeItem('grafik-test');
    return localBackend(localStorage);
  } catch {
    storageWarning = 'Браузер запретил хранение: после закрытия данные пропадут.';
    return memoryBackend();
  }
}

const store = new Store(pickBackend(), { onStatus: showStatus, onRemote: () => { if (ready && !typing()) render(); } });
const state = { tab: 'home', ym: ymOf(today()), day: null, edit: null, range: false, add: false, open: {}, draft: '' };
let ready = false;
let shownToday = today();
const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') && document.activeElement.type !== 'checkbox';
const data = () => store.data;

function showStatus() {
  const b = $('banner');
  b.replaceChildren();
  if (store.error) {
    b.append(h('span', null, `Не сохранено: ${store.error}`), h('button', { onclick: () => store.flush() }, 'Повторить'));
  } else if (storageWarning) b.append(h('span', null, storageWarning));
  b.hidden = !b.childNodes.length;
  if (tgHas('6.2')) store.pending.length ? tg.enableClosingConfirmation() : tg.disableClosingConfirmation();
}
window.addEventListener('beforeunload', (e) => { if (store.pending.length) e.preventDefault(); });

async function boot() {
  try {
    await store.load();
    ready = true;
    showStatus();
    render();
  } catch (e) {
    $('main').replaceChildren(
      h('h1', null, 'Не удалось загрузить данные'),
      h('p', null, e.message),
      h('p', { class: 'muted' }, 'Сами данные не изменены.'),
      h('button', { class: 'btn', onclick: boot }, 'Повторить'));
  }
}

// Вернулись в приложение: подтянуть изменения с другого устройства и новую дату
async function refresh() {
  if (!ready || document.hidden) return;
  const now = today();
  if (now !== shownToday) {
    shownToday = now;
    if (!typing()) render();
  }
  if (store.pending.length) { store.flush(); return; }
  try { await store.load(); } catch (e) { toast(`Не удалось обновить: ${e.message}`); }
}
document.addEventListener('visibilitychange', refresh);
// Стрелка времени на главном экране
setInterval(() => { if (ready && !document.hidden && atHome()) render(); }, 60000);

/* ---------- изменения ---------- */

const setDay = (iso, mark) => store.month(ymOf(iso), (m) => {
  if (mark) m.days[iso.slice(8)] = { ...mark }; else delete m.days[iso.slice(8)];
});
const putTask = (iso, task) => store.month(ymOf(iso), (m) => {
  const t = { ...task, d: iso.slice(8) };
  const i = m.tasks.findIndex((x) => x.id === t.id);
  if (i < 0) m.tasks.push(t); else m.tasks[i] = t;
});
const dropTask = (ym, id) => store.month(ym, (m) => { m.tasks = m.tasks.filter((t) => t.id !== id); });
const putExp = (iso, e) => store.month(ymOf(iso), (m) => {
  const v = { ...e, d: iso.slice(8) };
  m.exp ??= [];
  const i = m.exp.findIndex((x) => x.id === v.id);
  if (i < 0) m.exp.push(v); else m.exp[i] = v;
});
const dropExp = (ym, id) => store.month(ym, (m) => { m.exp = (m.exp || []).filter((e) => e.id !== id); });
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const setMonthField = (ym, k, v) => store.month(ym, (m) => { if (v === null) delete m[k]; else m[k] = v; });

const byTime = (a, b) => (a.iso + (a.h || '99') < b.iso + (b.h || '99') ? -1 : 1);
const allTasks = () => Object.entries(data().months)
  .flatMap(([ym, m]) => m.tasks.map((t) => ({ ...t, iso: `${ym}-${t.d}` }))).sort(byTime);
const tasksOn = (iso) => (data().months[ymOf(iso)]?.tasks || [])
  .filter((t) => t.d === iso.slice(8)).map((t) => ({ ...t, iso })).sort(byTime);
const bare = ({ iso, d, ...t }) => t;

/* ---------- общие части ---------- */

function go(patch) {
  Object.assign(state, { edit: null, range: false, add: false }, patch);
  render();
  window.scrollTo(0, 0);
}

function monthHead() {
  const [y, m] = state.ym.split('-');
  return h('div', { class: 'head arrows' },
    h('h1', null, MONTHS[m - 1], ' ', h('small', null, y)),
    h('button', { class: 'link', onclick: () => go({ ym: ymOf(today()) }) }, 'Сегодня'),
    h('button', { class: 'arrow', 'aria-label': 'Предыдущий месяц', onclick: () => go({ ym: addMonths(state.ym, -1) }) }, '‹'),
    h('button', { class: 'arrow', 'aria-label': 'Следующий месяц', onclick: () => go({ ym: addMonths(state.ym, 1) }) }, '›'));
}

function onSwipe(el, fn) {
  let x = null, y;
  el.addEventListener('touchstart', (e) => {
    x = e.touches.length === 1 ? e.touches[0].clientX : null;
    y = e.touches[0].clientY;
  }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (x === null) return;
    const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) fn(dx < 0 ? 1 : -1);
  }, { passive: true });
}

const row = (label, value, note, cls) => h('div', { class: `row ${cls || ''}` },
  h('div', null, label, note && h('small', null, note)), h('div', { class: 'num' }, value));

// Числовое поле: сохраняется при выходе из него
function numRow(label, note, value, placeholder, save, { empty = false, max = 999999 } = {}) {
  const input = h('input', {
    class: 'n', inputmode: 'decimal', value: value === null || value === undefined ? '' : String(value).replace('.', ','),
    placeholder, 'aria-label': label,
    onchange: () => {
      const v = parseNum(input.value);
      const wrong = Number.isNaN(v) || (v === null && !empty) || v > max;
      input.classList.toggle('bad', wrong);
      if (wrong) toast(`${label}: нужно число от 0 до ${num(max)}`); else save(v);
    },
  });
  return h('label', { class: 'row' }, h('div', null, label, note && h('small', null, note)), input);
}

// Сворачиваемый блок; помнит, открыт ли он
const fold = (id, title, ...kids) => h('details', {
  class: 'fold', open: !!state.open[id], ontoggle: (e) => { state.open[id] = e.currentTarget.open; },
}, h('summary', null, title), kids);

/* ---------- главный экран ---------- */

const clock = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;

// Идёт ли смена сейчас и когда следующая
function shiftNow() {
  const now = today(), min = nowMinutes();
  let current = null, next = null;
  for (let i = -2; i < 60 && !next; i++) {
    const iso = addDays(now, i), span = spanOf(data(), iso);
    if (!span) continue;
    const a = span[0] + i * 1440, b = span[1] + i * 1440;
    if (a <= min && min < b) current = { kind: kindOf(data(), iso), end: b };
    if (a > min) next = { kind: kindOf(data(), iso), iso: addDays(now, Math.floor(a / 1440)), start: a, inDays: Math.floor(a / 1440) };
  }
  return { now, min, current, next };
}

const incomeOf = (r) => {
  const fact = data().months[r.ym]?.fact;
  return fact !== undefined ? fact + r.job2 : r.noRate ? null : r.total;
};

function tile(name, color, [a, b], open, ...body) {
  return h('button', { class: `tile ${name} ${color}`, 'data-go': name, onclick: open },
    h('span', { class: 'lab' }, h('strong', null, a), b && h('span', null, b)), body);
}

function viewHome() {
  const { now, min, current, next } = shiftNow();
  const ym = ymOf(now);
  const k = current ? current.kind : kindOf(data(), now);
  const r = computeMonth(data(), ym);
  const month = MONTHS[mm(now)];

  // 24 часа сегодняшнего дня, риска = полчаса
  const spans = [-2, -1, 0].map((i) => {
    const s = spanOf(data(), addDays(now, i));
    return s && { k: kindOf(data(), addDays(now, i)), a: s[0] + i * 1440, b: s[1] + i * 1440 };
  }).filter(Boolean);
  const nextText = next && `${next.inDays === 0 ? 'сегодня' : next.inDays === 1 ? 'завтра' : shortDate(next.iso)} в ${clock(next.start)}, ${KIND[next.kind].toLowerCase()}`;
  const title = current ? `${KIND[k]} смена` : k === 'day' || k === 'night' ? `${KIND[k]} ${next?.inDays === 0 ? `в ${clock(next.start)}` : 'отработана'}` : KIND[k];

  const first = weekday(`${ym}-01`);
  const mini = h('span', { class: 'mini', 'aria-hidden': 'true' },
    Array.from({ length: first }, () => h('i')),
    monthDays(ym).map((d) => h('i', { class: `m-${kindOf(data(), d)} ${d === now ? 'now' : ''} ${d < now ? 'past' : ''}` })));

  const sum = summary(expOf(ym));
  const income = incomeOf(r);
  const plan45 = income === null ? null : savingPlan(income, data().settings.savePct, sum.saved);
  const used = income > 0 ? (sum.spent + sum.saved) / 100 / income : null;

  const all = allTasks();
  const todo = all.filter((t) => !t.e && !t.x && t.iso <= now);
  const late = todo.filter((t) => t.iso < now).length;
  const dots = all.filter((t) => !t.e && (t.iso === now || (t.iso < now && !t.x))).slice(0, 14);
  const soon = all.filter((t) => t.e && (t.iso > now || (t.iso === now && (!t.h || t.h >= clock(min)))));
  const plan = soon[0];
  const planDay = plan && (plan.iso === now ? 'Сегодня' : plan.iso === addDays(now, 1) ? 'Завтра' : shortDate(plan.iso));

  return [
    h('div', { class: 'head' }, h('h1', null, `${dd(now)} ${MONTHS_G[mm(now)]}`, ' ', h('small', null, WD_FULL[weekday(now)]))),
    h('div', { class: 'tiles' },
      tile('today', `s-${k}`, ['Сегодня', holidayName(now) || (current ? `на работе до ${clock(current.end)}` : 'не на смене')], () => go({ day: now }),
        h('span', { class: 'big' }, title),
        ruler(48, (i) => { const s = spans.find((x) => x.a < (i + 1) * 30 && x.b > i * 30); return s && `r-${s.k}`; }, min / 1440),
        h('span', { class: 'hours', 'aria-hidden': 'true' }, ['0', '6', '12', '18', '24'].map((x) => h('span', null, x))),
        h('span', { class: 'foot' }, nextText ? `Следующая смена: ${nextText}` : 'Смен впереди нет')),
      tile('calendar', 'c-cal', ['График', month], () => go({ tab: 'calendar', ym }), mini),
      tile('salary', 'c-pay', ['Зарплата', 'на руки'], () => go({ tab: 'salary', ym }),
        h('span', { class: 'dialbox' }, ring(r.H ? hoursDone(data(), ym, now, min) / r.H : 0),
          h('span', { class: 'big' }, r.noRate ? '—' : eur0(r.net))),
        r.noRate && h('span', { class: 'foot' }, 'Укажи ставку')),
      tile('spend', 'c-spend', ['Траты', month], () => go({ tab: 'spend', ym }),
        h('span', { class: 'big' }, eur0(sum.spent / 100)),
        ruler(28, (i) => (used !== null && i < used * 28 ? 'on' : ''), used),
        h('span', { class: 'foot' }, income === null ? 'Записать трату' : `Осталось ≈ ${eur0(income - (sum.spent + sum.saved) / 100)}`)),
      tile('tasks', 'c-tasks', ['Задачи', 'на сегодня'], () => go({ tab: 'tasks' }),
        h('span', { class: 'big' }, todo.length),
        h('span', { class: 'beads', 'aria-hidden': 'true' }, dots.length ? dots.map((t) => h('i', { class: t.x ? 'on' : '' })) : h('i', { class: 'on' })),
        late > 0 && h('span', { class: 'foot' }, `Просрочено: ${late}`)),
      tile('saving', 'c-save wide', ['Сбережения', plan45 && `отложено ${eur0(sum.saved / 100)} из ${eur0(plan45.goal)}`], () => go({ tab: 'saving', ym }),
        h('span', { class: 'big' }, data().settings.saveBase === null && !sum.saved ? 'Указать сумму' : eur0(savingsTotal(data().settings.saveBase, data().months))),
        plan45 && ruler(56, (i) => (plan45.goal > 0 && i < sum.saved / 100 / plan45.goal * 56 ? 'on' : ''), plan45.goal > 0 ? sum.saved / 100 / plan45.goal : 0)),
      tile('plans', 'c-plans wide', ['Ближайший план', planDay || 'пока пусто'], () => (plan ? go({ day: plan.iso }) : addPlan()),
        h('span', { class: 'big mid' }, plan ? [plan.h && h('span', { class: 'time' }, plan.h), plan.t] : 'Добавить план'),
        soon.length > 1 && h('span', { class: 'foot' }, `И ещё ${soon.length - 1}`)),
      tile('job2', 'c-job short', ['Вторая работа', 'возможный доход'], () => go(r.job2 > 0 ? { tab: 'salary', ym } : { tab: 'settings' }),
        h('span', { class: 'big mid' }, r.job2 > 0 ? `+${eur0(r.job2)}` : 'Указать')),
      tile('settings', 'c-set short', ['Настройки', 'ставка и копия'], () => go({ tab: 'settings' }),
        h('span', { class: 'corner' }, icon('settings', 1.5)))),
  ];
}

function focusForm() {
  const input = document.querySelector('#main form input');
  input?.closest('.card').scrollIntoView({ block: 'center' });
  input?.focus({ preventScroll: true });
}
const addPlan = () => { go({ tab: 'calendar', day: null, ym: state.tab === 'calendar' ? state.ym : ymOf(today()), add: true }); focusForm(); };
const addSpend = () => { go({ tab: 'spend', day: null, ym: ymOf(today()) }); focusForm(); };

/* ---------- надиктовать ---------- */

function viewVoice() {
  const preview = h('div');
  let found = [];
  const area = h('textarea', {
    id: 'voice', value: state.draft, maxlength: 3000, 'aria-label': 'Что внести в календарь',
    placeholder: '5 числа вождение в 15:00, потом 10 психолог в 18:00',
    oninput: () => { state.draft = area.value; draw(); },
  });
  const save = () => {
    const items = found.map((x) => ({ iso: x.iso, id: newId(), t: x.t.slice(0, 500), h: x.h, e: 1 }));
    const yms = [...new Set(items.map((x) => ymOf(x.iso)))].sort();
    for (const ym of yms) {
      const own = items.filter((x) => ymOf(x.iso) === ym).map((x) => ({ ...bare(x), d: x.iso.slice(8) }));
      store.month(ym, (m) => { for (const t of own) if (!m.tasks.some((y) => y.id === t.id)) m.tasks.push({ ...t }); });
    }
    document.activeElement?.blur();
    const text = state.draft;
    state.draft = '';
    go({ tab: 'calendar', ym: yms[0] });
    toast(`Добавлено: ${plural(items.length, 'план', 'плана', 'планов')}`, 'Отменить', () => {
      for (const x of items) dropTask(ymOf(x.iso), x.id);
      state.draft = text;
      go({ tab: 'voice' });
    });
  };
  function draw() {
    found = parse(area.value, today());
    preview.replaceChildren(...(found.length ? [
      h('h2', null, 'Вот что я понял'),
      h('div', { class: 'card' }, found.map((x) => h('div', { class: 'row' },
        h('div', null, x.t, h('small', null, `${shortDate(x.iso)}${x.iso.slice(0, 4) === today().slice(0, 4) ? '' : ` ${x.iso.slice(0, 4)}`}${x.h ? ` в ${x.h}` : ''}`)),
        h('b', { class: 'bar' })))),
      h('button', { class: 'btn full', onclick: save }, `Добавить в календарь (${found.length})`),
      h('p', { class: 'small muted' }, 'Если понял не так, поправь текст выше.'),
    ] : []));
  }
  draw();
  return [
    h('div', { class: 'head' }, h('h1', null, 'Надиктовать')),
    h('div', { class: 'card pad glow c-plans' },
      h('p', { class: 'hint' }, 'Нажми на микрофон на клавиатуре и говори'),
      h('p', { class: 'small' }, 'Называй дату, время и что будет. Можно несколько планов подряд. На Windows: клавиши Win + H.')),
    h('div', { style: 'margin-top:12px' }, area),
    area.value && h('button', { class: 'link', onclick: () => { state.draft = ''; render(); $('voice').focus(); } }, 'Очистить'),
    preview,
  ];
}
const openVoice = () => { go({ tab: 'voice', day: null }); $('voice').focus(); };

/* ---------- календарь ---------- */

function viewCalendar() {
  const now = today();
  if (state.add) {
    return [
      h('div', { class: 'head' }, h('h1', null, 'Добавить в календарь')),
      h('div', { class: 'card' }, taskForm(state.ym === ymOf(now) ? now : `${state.ym}-01`, null, true)),
    ];
  }
  const days = monthDays(state.ym);
  const cells = Array.from({ length: weekday(days[0]) }, () => h('div', { class: 'cell' }));
  for (const iso of days) {
    const k = kindOf(data(), iso);
    const tasks = tasksOn(iso);
    const hol = holidayName(iso);
    cells.push(h('button', {
      class: `cell k-${k} ${weekday(iso) > 4 ? 'we' : ''} ${iso === now ? 'today' : ''}`,
      'aria-label': [dateText(iso), KIND[k], hol, ...tasks.map((t) => t.t)].filter(Boolean).join(', '),
      onclick: () => go({ day: iso }),
    },
    h('span', { class: 'ring' }, dd(iso),
      ['sick', 'vac', 'skip'].includes(k) && h('span', { class: `badge b-${k}` }, icon(k, 3.5))),
    labels(hol, tasks)));
  }
  const cal = h('div', { class: 'cal' },
    h('div', { class: 'week' }, WD.map((w) => h('div', { class: 'wd' }, w))),
    h('div', { class: 'week days' }, cells));
  onSwipe(cal, (n) => go({ ym: addMonths(state.ym, n) }));

  const lg = (k, name) => h('span', null,
    h('i', { style: `border-color:var(--${k});${PALE.includes(k) ? `background:var(--${k})` : ''}` }, PALE.includes(k) && icon(k, 4)), name);
  const kinds = new Set(days.map((d) => kindOf(data(), d)));
  return [
    monthHead(), cal,
    h('div', { class: 'legend' }, lg('day', 'дневная'), lg('night', 'ночная'),
      kinds.has('sick') && lg('sick', 'больничный'), kinds.has('vac') && lg('vac', 'отпуск'), kinds.has('skip') && lg('skip', 'пропуск')),
  ];
}
// Подписи внутри дня: праздник, планы, задачи. Не больше двух строк
function labels(hol, tasks) {
  const all = [
    hol && h('span', { class: 'ev hol' }, 'праздник'),
    ...tasks.map((t) => h('span', { class: `ev ${t.e ? 'plan' : 'task'} ${t.x ? 'done' : ''}` }, t.t)),
  ].filter(Boolean);
  return all.length > 2 ? [all[0], h('span', { class: 'ev more' }, `+${all.length - 1}`)] : all;
}
const PALE = ['sick', 'vac', 'skip'];

/* ---------- день ---------- */

function hint(iso) {
  const k = kindOf(data(), iso);
  const after = kindOf(data(), addDays(iso, -1)) === 'night';
  const time = (dayMark(data(), iso).a || SHIFT_TIMES[k] || []).join('–');
  const rest = after ? 'Утром и днём отсыпаюсь после ночной' : '';
  if (k === 'night') return rest ? `${rest}, вечером снова ночная (${time})` : `Днём свободен, вечером ночная (${time})`;
  if (k === 'day') return `Работаю ${time}${after ? ', сразу после ночной' : ''}`;
  if (k === 'off') return rest ? `${rest}, вечером свободен` : 'Свободен весь день';
  const base = k === 'sick' ? `Больничный, день ${sickIndex(data(), iso)}` : KIND[k];
  return rest ? `${base}. ${rest}` : base;
}

function viewDay() {
  const iso = state.day;
  const mark = dayMark(data(), iso);
  const k = kindOf(data(), iso);
  const hol = holidayName(iso);
  const chip = (s, name) => h('button', {
    class: 'chip', 'aria-pressed': String((mark.s || '') === s),
    onclick: () => {
      if ((mark.s || '') === s) return;
      setDay(iso, s && { s });
      render();
    },
  }, PALE.includes(s) && h('span', { class: `badge b-${s}`, style: 'position:static' }, icon(s, 3.5)), name);

  const out = [
    h('div', { class: 'head' },
      h('button', { class: 'link back', onclick: () => go({ day: null }) }, '‹ Назад'), h('span', { style: 'flex:1' }),
      h('button', { class: 'arrow', 'aria-label': 'Предыдущий день', onclick: () => openDay(addDays(iso, -1)) }, '‹'),
      h('button', { class: 'arrow', 'aria-label': 'Следующий день', onclick: () => openDay(addDays(iso, 1)) }, '›')),
    h('h1', null, dateText(iso), ' ', h('small', null, WD_FULL[weekday(iso)])),
    hol && h('p', { class: 'small warn' }, `Государственный праздник: ${hol}`),
    h('div', { class: `card pad glow s-${k}`, style: 'margin-top:12px' }, h('p', { class: 'hint' }, hint(iso))),
    h('h2', null, 'Статус'),
    h('div', { class: 'chips' },
      chip('', `По графику: ${KIND[planned(iso)].toLowerCase()}`),
      ['off', 'day', 'night', 'sick', 'vac', 'skip'].map((s) => chip(s, KIND[s]))),
    state.range ? rangeForm(iso) : h('button', { class: 'link', onclick: () => { state.range = true; render(); } }, 'Больничный или отпуск на период…'),
  ];

  if (k === 'day' || k === 'night') {
    const [a, b] = mark.a || SHIFT_TIMES[k];
    const from = h('input', { type: 'time', value: a, required: true });
    const to = h('input', { type: 'time', value: b, required: true });
    const hrs = shiftHours(data(), iso);
    out.push(h('div', { class: 'card', style: 'margin-top:12px' }, fold('hours', 'Изменить отработанные часы',
      h('form', {
        novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          if (!isTime(from.value) || !isTime(to.value)) return toast('Укажи начало и конец смены');
          if (from.value === to.value) return toast('Начало и конец совпадают');
          const same = from.value === SHIFT_TIMES[k][0] && to.value === SHIFT_TIMES[k][1];
          const next = { ...(mark.s && { s: mark.s }), ...(!same && { a: [from.value, to.value] }) };
          setDay(iso, Object.keys(next).length ? next : null);
          document.activeElement?.blur();
          render();
          toast('Часы обновлены');
        },
      },
      h('div', null, `${num(hrs.H)} ч`, h('span', { class: 'muted' }, `, из них ночных ${num(hrs.N)}`, hrs.P > 0 && `, праздничных ${num(hrs.P)}`)),
      h('div', { class: 'f2' }, h('label', { class: 'l' }, 'Начало', from), h('label', { class: 'l' }, 'Конец', to)),
      h('div', { class: 'btns' },
        h('button', { class: 'btn sec' }, 'Сохранить часы'),
        mark.a && h('button', { class: 'btn sec', type: 'button', onclick: () => { setDay(iso, mark.s && { s: mark.s }); render(); } }, 'Вернуть обычные'))))));
  }
  out.push(h('h2', null, 'Планы и задачи'),
    h('div', { class: 'card' }, tasksOn(iso).map((t) => taskRow(t)), taskForm(iso)));
  return out;
}
const openDay = (iso) => go({ day: iso, ym: ymOf(iso) });

function rangeForm(iso) {
  const kind = h('select', null, h('option', { value: 'sick' }, 'Больничный'), h('option', { value: 'vac' }, 'Отпуск'), h('option', { value: '' }, 'Убрать отметки'));
  const from = h('input', { type: 'date', value: iso });
  const to = h('input', { type: 'date', value: iso });
  return h('form', {
    class: 'card', style: 'margin-top:12px', novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      if (!isDate(from.value) || !isDate(to.value)) return toast('Укажи обе даты');
      const n = dayNumber(to.value) - dayNumber(from.value) + 1;
      if (n < 1) return toast('Конец раньше начала');
      if (n > 366) return toast('Период длиннее года: проверь даты');
      const a = from.value, b = to.value, s = kind.value;
      for (let ym = ymOf(a); ym <= ymOf(b); ym = addMonths(ym, 1)) {
        const list = monthDays(ym).filter((d) => d >= a && d <= b).map((d) => d.slice(8));
        store.month(ym, (m) => { for (const d of list) if (s) m.days[d] = { s }; else delete m.days[d]; });
      }
      go({});
      toast(`${s ? KIND[s] : 'Отметки убраны'}: ${plural(n, 'день', 'дня', 'дней')}`);
    },
  },
  h('label', { class: 'l' }, 'Что поставить', kind),
  h('div', { class: 'f2' }, h('label', { class: 'l' }, 'С', from), h('label', { class: 'l' }, 'По', to)),
  h('p', { class: 'small muted' }, 'Отмечай все календарные дни подряд, включая выходные.'),
  h('div', { class: 'btns' },
    h('button', { class: 'btn sec', type: 'button', onclick: () => { state.range = false; render(); } }, 'Отмена'),
    h('button', { class: 'btn' }, 'Поставить')));
}

/* ---------- задачи ---------- */

function taskRow(t, showDate) {
  if (state.edit === t.id) return taskForm(t.iso, t);
  const sub = [showDate && shortDate(t.iso), t.h].filter(Boolean).join(', ');
  return h('div', { class: `row task ${t.x ? 'done' : ''}` },
    t.e ? h('span', { class: 'mark', 'aria-label': 'План' }, h('b', { class: 'bar' })) : h('input', {
      type: 'checkbox', checked: !!t.x, 'aria-label': `Сделано: ${t.t}`,
      onchange: (e) => { putTask(t.iso, { ...bare(t), x: e.target.checked ? 1 : undefined }); render(); },
    }),
    h('button', { onclick: () => { state.edit = t.id; render(); } }, h('span', { class: 't' }, t.t), sub && h('small', null, sub)));
}

// Переключатель «План / Задача»
function kindSwitch(value, onpick) {
  const box = h('div', { class: 'seg', role: 'group', 'aria-label': 'Что добавить' });
  const draw = (v) => box.replaceChildren(...[[true, 'План'], [false, 'Задача']].map(([k, name]) =>
    h('button', { type: 'button', 'aria-pressed': String(v === k), onclick: () => { draw(k); onpick(k); } }, name)));
  draw(value);
  return box;
}

function taskForm(iso, t, inCalendar) {
  let plan = t ? !!t.e : !!state.day || !!inCalendar;
  const busy = h('p', { class: 'small muted' });
  const showBusy = () => { busy.textContent = isDate(date.value) ? `${shortDate(date.value)}: ${hint(date.value)}` : ''; };
  const holder = () => { text.placeholder = plan ? 'Например: вождение, встреча' : 'Что нужно сделать'; };
  const text = h('input', { class: 'wide', value: t?.t || '', maxlength: 500, 'aria-label': 'Текст задачи', enterkeyhint: 'done' });
  const date = h('input', { type: 'date', value: iso, onchange: () => showBusy() });
  const time = h('input', { type: 'time', value: t?.h || '' });
  const pickDate = t || !state.day;
  holder();
  showBusy();
  return h('form', {
    novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      const v = text.value.trim();
      if (!v) return toast(plan ? 'Напиши, что запланировано' : 'Напиши текст задачи');
      if (!isDate(date.value)) return toast('Укажи дату');
      if (time.validity.badInput) return toast('Время введено не полностью');
      const next = { ...(t && bare(t)), id: t?.id || newId(), t: v, h: time.value || undefined, e: plan ? 1 : undefined };
      putTask(date.value, next); // сначала добавить, потом убрать: при сбое задача не пропадёт
      if (t && ymOf(t.iso) !== ymOf(date.value)) dropTask(ymOf(t.iso), t.id);
      if (!t) toast(`Добавлено на ${dateText(date.value)}`);
      if (inCalendar) Object.assign(state, { add: false, ym: ymOf(date.value) });
      if (t && t.iso !== date.value) toast(`Перенесено на ${dateText(date.value)}`);
      document.activeElement?.blur();
      state.edit = null;
      render();
    },
  },
  kindSwitch(plan, (v) => { plan = v; holder(); }), text,
  h('div', { class: 'f2' },
    pickDate && h('label', { class: 'l' }, 'День', date),
    h('label', { class: 'l' }, 'Время, если нужно', time)),
  pickDate && busy,
  h('div', { class: 'btns' },
    t && h('button', {
      class: 'btn red', type: 'button',
      onclick: () => {
        dropTask(ymOf(t.iso), t.id);
        state.edit = null;
        render();
        toast(t.e ? 'План удалён' : 'Задача удалена', 'Вернуть', () => { putTask(t.iso, bare(t)); render(); });
      },
    }, 'Удалить'),
    (t || inCalendar) && h('button', { class: 'btn sec', type: 'button', onclick: () => { Object.assign(state, { edit: null, add: false }); render(); } }, 'Отмена'),
    h('button', { class: t ? 'btn' : 'btn sec' }, t ? 'Сохранить' : 'Добавить')));
}

function viewTasks() {
  const now = today(), end = addDays(now, 7);
  const all = allTasks();
  const section = (title, list, showDate, none) => (list.length || none) && [
    h('h2', null, title),
    h('div', { class: 'card' }, list.length ? list.map((t) => taskRow(t, showDate)) : h('div', { class: 'row muted' }, none)),
  ];
  return [
    h('div', { class: 'head' }, h('h1', null, 'Планы и задачи')),
    h('div', { class: 'card' }, taskForm(now)),
    section('Просроченные', all.filter((t) => t.iso < now && !t.x && !t.e), true),
    section(`Сегодня, ${shortDate(now)}`, all.filter((t) => t.iso === now), false, 'На сегодня ничего нет'),
    section('Следующие 7 дней', all.filter((t) => t.iso > now && t.iso <= end), true, 'На неделю ничего нет'),
  ];
}

/* ---------- зарплата ---------- */

function salaryResults() {
  const r = computeMonth(data(), state.ym);
  const plan = computeMonth(withoutMarks(data()), state.ym);
  const own = data().months[state.ym] || {};
  const s = data().settings;
  if (r.noRate) {
    return h('div', { class: 'card pad' }, h('p', { class: 'warn' }, 'На часть этого месяца нет часовой ставки, поэтому прогноза нет.'),
      h('button', { class: 'btn', onclick: () => go({ tab: 'settings' }) }, 'Открыть настройки'));
  }
  const rate = r.rates.length === 1 ? eur(r.rates[0]) : 'ставка менялась в этом месяце';
  const diff = r.net - plan.net;
  const q = r.quarter;
  const note = (days, pay, name) => `${plural(days, 'день', 'дня', 'дней')} × ${eur(pay)}, приблизительно${pay ? '' : `. Укажи ${name} в настройках`}`;
  const sd = r.sickDays;
  const fact = own.fact;
  return [
    h('div', { class: 'card pad glow' },
      h('div', { class: 'muted small' }, r.job2 > 0 ? 'Итого со второй работой' : 'На руки'),
      h('div', { class: 'sum num' }, `≈ ${eur(r.total)}`)),
    h('div', { class: 'card' },
      row('Основная работа', eur(r.net), 'на руки'),
      r.job2 > 0 && row('Вторая работа', eur(r.job2), 'возможный доход, без учёта налогов'),
      Math.abs(diff) > 0.004 && row('Из-за больничных, отпуска и правок', h('span', { class: diff > 0 ? 'pos' : 'neg' }, signed(diff)))),
    fact !== undefined && h('div', { class: 'card' },
      row('Пришло по расчётному листу', eur(fact)),
      row('Отличие от прогноза', signed(fact - r.net), 'без второй работы', 'strong')),
    h('div', { class: 'card' }, fold('calc', 'Подробный расчёт',
      row('База', eur(r.base), `${num(r.H)} ч, ${rate}`),
      row('Ночные', eur(r.night), `${num(r.N)} ч с 22:00 до 6:00, доплата ${num((s.nightK - 1) * 100)} %`),
      row('Праздничные', eur(r.holiday), `${num(r.P)} ч, доплата до двойной оплаты`),
      row('Бонус', eur(r.bonus), `${num(r.bonusPct)} % от базы`),
      r.isQuarterEnd && row('Переработка', eur(r.overtime), s.payOT ? `${num(q.OT)} ч × ${eur(r.otRate)} × 0,5` : 'выплата деньгами выключена в настройках'),
      r.vacDays > 0 && row('Отпуск', `≈ ${eur(r.vacation)}`, note(r.vacDays, s.vacDay, 'оплату дня отпуска')),
      sd.unpaid > 0 && row('Больничный, дни 1–3', eur(0), `${plural(sd.unpaid, 'день', 'дня', 'дней')} без оплаты`),
      sd.employer > 0 && row('Больничный, дни 4–8', `≈ ${eur(r.sick)}`, note(sd.employer, s.sickDay, 'оплату дня больничного')),
      row('Пенсионный взнос', `−${eur(r.pension)}`, `${num(s.pensionPct)} %`),
      row('Страхование от безработицы', `−${eur(r.unemp)}`, `${num(s.unempPct)} %`),
      row('Подоходный налог', `−${eur(r.tax)}`, `${num(s.taxPct)} % сверх ${num(s.taxFree)} €`),
      row('Брутто', eur(r.gross)), row('На руки', eur(r.net), null, 'strong'),
      sd.fund > 0 && row('Tervisekassa, с 9-го дня', `≈ ${eur(r.fund)}`, `Вне зарплаты и не входит в итог. ${note(sd.fund, s.sickDay, 'оплату дня больничного')}`),
      h('div', { class: 'sub-h' }, 'Сравнение с графиком'),
      row('По графику без изменений', eur(plan.net)), row('С моими отметками', eur(r.net)),
      row('Разница', signed(diff), null, 'strong'),
      h('div', { class: 'sub-h' }, 'Переработка за квартал'),
      row('Часы', `${num(q.hours)} ч`),
      row('Норма', `${num(q.norm - q.missed)} ч`, q.missed > 0 && `${num(q.norm)} минус ${num(q.missed)} за больничный и отпуск`),
      row('Переработка', `${num(q.OT)} ч`, s.payOT && `доплата в последнем месяце: ${MONTHS[mm(q.last)].toLowerCase()}`))),
  ];
}

function viewSalary() {
  const ym = state.ym;
  const own = data().months[ym] || {};
  const s = data().settings;
  // поля и результаты раздельно, чтобы пересчёт не сбивал ввод
  const results = h('div', null, salaryResults());
  const save = (k) => (v) => { setMonthField(ym, k, v); results.replaceChildren(h('div', null, salaryResults())); };
  return [
    monthHead(), results,
    h('div', { class: 'card', style: 'margin-top:12px' }, fold('month', 'Поправить этот месяц',
      numRow('Фактически на руки', 'из расчётного листа, €', own.fact, '—', save('fact'), { empty: true }),
      numRow('Вторая работа', 'пусто — сумма из настроек, €', own.job2, num(s.job2), save('job2'), { empty: true }),
      numRow('Бонус', 'пусто — процент из настроек, %', own.bonus, num(s.bonusPct), save('bonus'), { empty: true, max: 1000 }),
      numRow('Норма часов', 'пусто — по календарю', own.norm, num(calendarNorm(ym)), save('norm'), { empty: true, max: 744 }))),
  ];
}

/* ---------- траты ---------- */

const money = (c) => eur(c / 100);
const expOf = (ym) => (data().months[ym]?.exp || []).map((e) => ({ ...e, iso: `${ym}-${e.d}` }));
// Сначала новые: по дню, внутри дня по времени записи
const newest = (a, b) => (a.iso === b.iso ? (a.id < b.id ? 1 : -1) : a.iso < b.iso ? 1 : -1);

function viewSpend() {
  const ym = state.ym;
  const list = expOf(ym).sort(newest);
  const history = Object.keys(data().months).flatMap(expOf).sort(newest);
  const sum = summary(list);
  const lost = list.filter((e) => e.g === 'other').map((e) => ({ id: e.id, to: guess(e.t, history) })).filter((x) => x.to !== 'other');
  const r = computeMonth(data(), ym);
  const income = incomeOf(r);
  const left = income === null ? null : income - (sum.spent + sum.saved) / 100;
  const group = (g, total) => h('details', null,
    h('summary', null,
      h('div', { class: 'sp' }, h('span', null, CATS[g.g][0]), h('span', { class: 'num' }, money(g.c))),
      total && h('div', { class: 'meter' }, h('i', { style: `width:${g.c / total * 100}%` }))),
    g.items.map((i) => h('div', { class: 'sp sub' }, h('span', null, i.t, i.n > 1 && ` × ${i.n}`), h('span', { class: 'num' }, money(i.c)))));
  const days = [...new Set(list.map((e) => e.iso))];
  return [
    monthHead(),
    h('div', { class: 'card pad glow' },
      h('div', { class: 'muted small' }, 'Потрачено за месяц'),
      h('div', { class: 'sum num' }, money(sum.spent)),
      left !== null && h('div', { class: 'small' }, `Осталось ≈ ${eur(left)}`)),
    h('h2', null, 'Записать трату'),
    h('div', { class: 'card' }, expForm(history)),
    lost.length > 0 && h('button', {
      class: 'btn sec full',
      onclick: () => {
        store.month(ym, (m) => { for (const x of m.exp || []) { const f = lost.find((y) => y.id === x.id); if (f && x.g === 'other') x.g = f.to; } });
        render();
        toast('Разложил по категориям');
      },
    }, `Разложить «Другое» по категориям (${lost.length})`),
    sum.groups.length > 0 && [h('h2', null, 'Куда уходят деньги'), h('div', { class: 'card' }, sum.groups.map((g) => group(g, sum.spent)))],
    sum.savings && [h('h2', null, 'Накопления'), h('div', { class: 'card' }, group(sum.savings))],
    days.length > 0 && h('h2', null, 'Все записи'),
    days.map((iso) => h('div', { class: 'card' },
      h('div', { class: 'dayhead' }, shortDate(iso)),
      list.filter((e) => e.iso === iso).map((e) => (state.edit === e.id ? expForm(history, e)
        : h('button', { class: 'row exp', onclick: () => { state.edit = e.id; render(); } },
          h('div', null, e.t, h('small', null, CATS[e.g][0])), h('div', { class: 'num' }, money(e.c))))))),
  ];
}

function expForm(history, e) {
  let chosen = !!e; // категорию выбрали руками — больше не угадываем
  const now = today();
  const text = h('input', {
    value: e?.t || '', placeholder: 'Например: кофе', maxlength: 100, enterkeyhint: 'next',
    oninput: () => { if (!chosen) { cat.value = guess(text.value, history); showCat(); } },
  });
  const sum = h('input', { inputmode: 'decimal', value: e ? String(e.c / 100).replace('.', ',') : '', placeholder: '0,00', enterkeyhint: 'done' });
  const cat = h('select', { onchange: () => { chosen = true; } }, Object.entries(CATS).map(([g, [name]]) => h('option', { value: g }, name)));
  cat.value = e?.g || 'other';
  // Категория определяется сама; список открывается, только если нужно исправить
  const catName = h('strong');
  const catLine = h('div', { class: 'auto' }, h('span', null, 'Категория: ', catName),
    h('button', { class: 'link', type: 'button', onclick: () => { catLine.hidden = true; catBox.hidden = false; cat.focus(); } }, 'Изменить'));
  const catBox = h('label', { class: 'l', hidden: true, style: 'margin-top:8px' }, 'Категория', cat);
  const showCat = () => { catName.textContent = text.value.trim() || e ? CATS[cat.value][0] : 'определю сам'; };
  showCat();
  const date = h('input', { type: 'date', value: e?.iso || (state.ym === ymOf(now) ? now : `${state.ym}-01`) });
  const quick = e ? [] : frequent(history);
  return h('form', {
    novalidate: true,
    onsubmit: (ev) => {
      ev.preventDefault();
      const t = text.value.trim(), v = parseNum(sum.value), c = Math.round(v * 100);
      if (!t) return toast('Напиши, на что потратил');
      if (!(c > 0)) return toast('Укажи сумму, например 3,50');
      if (!isDate(date.value)) return toast('Укажи дату');
      putExp(date.value, { id: e?.id || newId(), t, c, g: cat.value });
      if (e && ymOf(e.iso) !== ymOf(date.value)) dropExp(ymOf(e.iso), e.id);
      document.activeElement?.blur();
      state.edit = null;
      render();
      toast(`${cat.value === SAVE ? 'Отложено' : 'Записано'}: ${t}, ${money(c)}${ymOf(date.value) === state.ym ? '' : `, ${dateText(date.value)}`}`);
    },
  },
  quick.length > 0 && h('div', { class: 'quick' }, quick.map((q) => h('button', {
    type: 'button',
    onclick: () => { text.value = q.t; sum.value = String(q.c / 100).replace('.', ','); cat.value = q.g; chosen = true; showCat(); },
  }, q.t))),
  h('div', { class: 'f2', style: 'margin-top:0' },
    h('label', { class: 'l', style: 'flex:2' }, 'Что', text), h('label', { class: 'l' }, 'Сколько, €', sum)),
  h('div', { class: 'f2' }, h('label', { class: 'l' }, 'Когда', date)), catLine, catBox,
  h('div', { class: 'btns' },
    e && h('button', {
      class: 'btn red', type: 'button',
      onclick: () => {
        const { iso, d, ...rest } = e;
        dropExp(ymOf(iso), e.id);
        state.edit = null;
        render();
        toast('Запись удалена', 'Вернуть', () => { putExp(iso, rest); render(); });
      },
    }, 'Удалить'),
    e && h('button', { class: 'btn sec', type: 'button', onclick: () => { state.edit = null; render(); } }, 'Отмена'),
    h('button', { class: 'btn' }, e ? 'Сохранить' : 'Записать')));
}

/* ---------- сбережения ---------- */

function viewSaving() {
  const ym = state.ym, now = today();
  const s = data().settings;
  const top = h('div'), bottom = h('div');
  const amount = h('input', { inputmode: 'decimal', placeholder: '0,00', enterkeyhint: 'done', 'aria-label': 'Сколько отложил, €' });

  function draw() {
    const list = expOf(ym).filter((e) => e.g === SAVE).sort(newest);
    const saved = list.reduce((a, e) => a + e.c, 0);
    const income = incomeOf(computeMonth(data(), ym));
    const p = income === null ? null : savingPlan(income, data().settings.savePct, saved);
    top.replaceChildren(
      h('div', { class: 'card pad glow' },
        h('div', { class: 'muted small' }, 'Всего в сбережениях'),
        h('div', { class: 'sum num' }, eur(savingsTotal(data().settings.saveBase, data().months)))),
      p ? h('div', { class: 'card' },
        h('div', { class: 'pad' },
          h('div', { class: 'sp' }, h('span', null, 'Отложено в этом месяце'), h('span', { class: 'num' }, `${eur0(saved / 100)} из ${eur0(p.goal)}`)),
          h('div', { class: 'meter' }, h('i', { style: `width:${p.goal > 0 ? Math.min(100, saved / 100 / p.goal * 100) : 0}%` }))),
        row(p.left > 0 ? 'Осталось отложить' : 'План выполнен', p.left > 0 ? eur(p.left) : '✓', null, 'strong'),
        row('Остаётся на жизнь', `≈ ${eur(p.living)}`, `доход за месяц ≈ ${eur(income)}`))
        : h('div', { class: 'card pad warn' }, 'Укажи часовую ставку в настройках, и я посчитаю, сколько откладывать.'));
    bottom.replaceChildren(...(list.length ? [h('h2', null, 'Записи за месяц'),
      h('div', { class: 'card' }, list.map((e) => (state.edit === e.id ? expForm(list, e)
        : h('button', { class: 'row exp', onclick: () => { state.edit = e.id; render(); } },
          h('div', null, e.t, h('small', null, shortDate(e.iso))), h('div', { class: 'num' }, money(e.c))))))] : []));
    amount.value = p && p.left > 0 ? String(p.left).replace('.', ',') : '';
  }
  draw();

  return [
    monthHead(), top,
    h('div', { class: 'card', style: 'margin-top:12px' },
      numRow('Откладывать, % дохода', 'можно менять в любой момент', s.savePct, '45', (v) => { store.settings((x) => { x.savePct = v; }); draw(); }, { max: 100 })),
    h('h2', null, 'Записать, сколько отложил'),
    h('form', {
      class: 'card', novalidate: true,
      onsubmit: (ev) => {
        ev.preventDefault();
        const c = Math.round(parseNum(amount.value) * 100);
        if (!(c > 0)) return toast('Укажи сумму, например 300');
        const iso = ym === ymOf(now) ? now : `${ym}-01`, id = newId();
        putExp(iso, { id, t: 'Отложил', c, g: SAVE });
        document.activeElement?.blur();
        render();
        toast(`Отложено ${money(c)}`, 'Отменить', () => { dropExp(ym, id); render(); });
      },
    },
    h('div', { class: 'f2', style: 'margin-top:0' }, amount, h('button', { class: 'btn' }, 'Отложить')),
    h('p', { class: 'small muted' }, 'Сумма по плану уже вписана, можно поставить свою.')),
    bottom,
    h('div', { class: 'card', style: 'margin-top:24px' },
      numRow('Сейчас в сбережениях, €', 'впиши один раз, дальше посчитаю сам',
        s.saveBase === null ? null : savingsTotal(s.saveBase, data().months), '0',
        (v) => { const b = baseFor(v, data().months); store.settings((x) => { x.saveBase = b; }); draw(); }, { max: 9999999 })),
  ];
}

/* ---------- настройки ---------- */

function viewSettings() {
  const s = data().settings;
  const set = (k) => (v) => store.settings((x) => { x[k] = v; });
  const f = (k, label, note, max) => numRow(label, note, s[k], '0', set(k), { max });
  const from = h('input', { type: 'date', value: today() });
  const rate = h('input', { inputmode: 'decimal', placeholder: '0,00' });
  const pay = h('input', { type: 'checkbox', checked: s.payOT, onchange: () => set('payOT')(pay.checked) });
  return [
    h('div', { class: 'head' }, h('h1', null, 'Настройки')),
    h('h2', null, 'Часовая ставка, € брутто'),
    h('div', { class: 'card' },
      [...s.rates].sort((a, b) => (a.from < b.from ? -1 : 1)).map((r) => h('div', { class: 'row' },
        h('div', null, eur(r.rate), h('small', null, `с ${fullDate(r.from)}`)),
        h('button', {
          class: 'link', 'aria-label': `Удалить ставку с ${fullDate(r.from)}`,
          onclick: () => {
            const put = (on) => { store.settings((x) => { x.rates = x.rates.filter((q) => q.from !== r.from); if (on) x.rates.push({ ...r }); }); render(); };
            put(false);
            toast('Ставка удалена', 'Вернуть', () => put(true));
          },
        }, 'Удалить'))),
      h('form', {
        novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          const v = parseNum(rate.value), d = from.value;
          if (!v) return toast('Укажи ставку, например 12,34');
          if (!isDate(d)) return toast('Укажи дату начала');
          store.settings((x) => { x.rates = [...x.rates.filter((q) => q.from !== d), { from: d, rate: v }]; });
          document.activeElement?.blur();
          render();
        },
      },
      h('div', { class: 'f2', style: 'margin-top:0' }, h('label', { class: 'l' }, 'Действует с', from), h('label', { class: 'l' }, 'Ставка', rate)),
      h('div', { class: 'btns' }, h('button', { class: 'btn sec' }, 'Добавить ставку')))),
    h('h2', null, 'Доплаты'),
    h('div', { class: 'card' },
      f('nightK', 'Ночной коэффициент', 'например 1,25 — доплата 25 %', 10),
      f('bonusPct', 'Бонус, %', 'от базы; для отдельного месяца — на экране «Зарплата»', 1000),
      h('label', { class: 'row' }, h('div', null, 'Выплачивать переработку деньгами', h('small', null, 'в последнем месяце квартала')), pay)),
    h('h2', null, 'Другие выплаты, €'),
    h('div', { class: 'card' },
      f('job2', 'Вторая работа в месяц', 'возможный доход; прибавляется как есть, без учёта налогов'),
      f('vacDay', 'День отпуска', 'за календарный день, брутто'),
      f('sickDay', 'День больничного', 'за календарный день с 4-го дня, брутто')),
    h('div', { class: 'card', style: 'margin-top:24px' }, fold('tax', 'Налоги и взносы',
      f('pensionPct', 'Пенсионный взнос, %', null, 100), f('unempPct', 'Страхование от безработицы, %', null, 100),
      f('taxPct', 'Подоходный налог, %', null, 100), f('taxFree', 'Необлагаемый минимум, € в месяц'))),
    h('h2', null, 'Резервная копия'),
    backupCard(),
    h('p', { class: 'small muted' }, `Данные хранятся ${{ telegram: 'в облаке Telegram и видны на всех твоих устройствах', local: 'только в этом браузере', memory: 'только до закрытия страницы' }[store.be.name]}.`),
  ];
}

function backupCard() {
  const area = h('textarea', { 'aria-label': 'Текст резервной копии', placeholder: 'Сюда можно вставить текст копии', spellcheck: 'false' });
  const name = `grafik-${today()}.json`;
  const file = h('input', {
    type: 'file', accept: '.json,application/json,text/plain', hidden: true,
    onchange: async () => { if (file.files[0]) load(await file.files[0].text()); file.value = ''; },
  });
  async function load(text) {
    let next;
    try { next = Store.parse(text); } catch (e) { return toast(e.message); }
    const n = Object.keys(next.months).length;
    if (!(await ask(`Заменить все текущие данные копией? В ней ${plural(n, 'месяц', 'месяца', 'месяцев')} с отметками и настройки. Отменить это нельзя.`, 'Заменить'))) return;
    try {
      await store.replaceAll(next);
      render();
      toast('Данные загружены');
    } catch (e) {
      await ask(`Импорт прервался: ${e.message}. Часть данных могла уже замениться. Проверь интернет и загрузи ту же копию ещё раз.`, 'Понятно');
    }
  }
  return h('div', { class: 'card pad' },
    h('div', { class: 'btns', style: 'margin-top:0' },
      h('button', {
        class: 'btn sec',
        onclick: async () => {
          area.value = store.exportText();
          try {
            await navigator.clipboard.writeText(area.value);
            toast('Скопировано. Вставь в «Избранное» Telegram или в заметки');
          } catch { area.focus(); area.select(); toast('Скопируй выделенный текст вручную'); }
        },
      }, 'Скопировать копию'),
      // в приложении Telegram на телефоне скачивание из страницы не работает
      !(inTelegram && /android|ios/.test(tg.platform)) && h('button', {
        class: 'btn sec',
        onclick: () => {
          const url = URL.createObjectURL(new Blob([store.exportText()], { type: 'application/json' }));
          h('a', { href: url, download: name }).click();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
        },
      }, 'Скачать файл')),
    h('div', { style: 'margin-top:10px' }, area), file,
    h('div', { class: 'btns' },
      h('button', { class: 'btn sec', onclick: () => (area.value.trim() ? load(area.value) : toast('Сначала вставь текст копии')) }, 'Загрузить из текста'),
      h('button', { class: 'btn sec', onclick: () => file.click() }, 'Загрузить из файла')));
}

/* ---------- отрисовка ---------- */

const VIEWS = { home: viewHome, calendar: viewCalendar, spend: viewSpend, salary: viewSalary, tasks: viewTasks, settings: viewSettings, voice: viewVoice, saving: viewSaving };
const GLOW = { spend: 'c-spend', salary: 'c-pay', tasks: 'c-tasks', saving: 'c-save' };
const atHome = () => state.tab === 'home' && !state.day;
const back = () => go(state.day ? { day: null } : { tab: 'home' });

function render() {
  const view = state.day ? viewDay : VIEWS[state.tab];
  $('main').className = GLOW[state.tab] || '';
  $('main').replaceChildren(...view().flat(9).filter(Boolean));
  $('tabs').replaceChildren(
    h('button', { class: 'round', 'aria-label': 'Главный экран', 'aria-current': atHome() ? 'page' : null, onclick: () => go({ tab: 'home', day: null }) }, icon('home')),
    h('button', { class: 'pill', onclick: addPlan }, '+ План'),
    h('button', { class: 'pill white', onclick: addSpend }, '+ Трата'),
    h('button', { class: 'round', 'aria-label': 'Надиктовать планы', onclick: openVoice }, icon('mic')));
  if (tgHas('6.1')) !atHome() ? tg.BackButton.show() : tg.BackButton.hide();
}

document.addEventListener('keydown', (e) => {
  if (!ready || typing() || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog')) return;
  if (e.key === 'Escape' && !atHome()) return back();
  const n = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!n) return;
  if (state.day) openDay(addDays(state.day, n));
  else if (['calendar', 'salary', 'spend', 'saving'].includes(state.tab)) go({ ym: addMonths(state.ym, n) });
});

if (inTelegram) {
  tg.ready();
  tg.expand();
  if (tgHas('6.1')) {
    tg.setHeaderColor(tgHas('6.9') ? '#000000' : 'bg_color');
    tg.setBackgroundColor('#000000');
    tg.BackButton.onClick(back);
  }
  if (tgHas('7.7')) tg.disableVerticalSwipes();
  if (tgHas('7.10')) tg.setBottomBarColor('#000000');
  if (tgHas('8.0')) tg.onEvent('activated', refresh);
}
boot();
