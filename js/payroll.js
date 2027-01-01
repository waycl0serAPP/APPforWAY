// Расчёт зарплаты. Чистые функции: без интерфейса и хранилища.
// data = { settings, months: { 'ГГГГ-ММ': { days: { 'ДД': { s, a } }, norm, bonus, job2 } } }
import { addDays, addMonths, dayNumber, fromDayNumber, monthDays, weekday, ymOf } from './dates.js';
import { holidayName } from './holidays.js';
import { planned, SHIFT_TIMES } from './rotation.js';

export const DEFAULT_SETTINGS = {
  rates: [],          // [{ from: 'ГГГГ-ММ-ДД', rate }]
  nightK: 1.25,       // минимум по закону; своё значение вводится в настройках
  bonusPct: 0,
  pensionPct: 2,
  unempPct: 1.6,
  taxPct: 22,
  taxFree: 700,
  job2: 0,
  vacDay: 0,
  sickDay: 0,
  payOT: true,
  savePct: 45,        // сколько процентов дохода откладывать
  saveBase: null,     // сбережения до первой записи «Отложил», €
};

const DAY_MIN = 1440;
export const cents = (x) => Math.round(x * 100 + 1e-6) / 100;
export const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

export function dayMark(data, iso) {
  return data.months[ymOf(iso)]?.days?.[iso.slice(8)] || {};
}
// Что в этот день на самом деле: off | day | night | sick | vac | skip
export const kindOf = (data, iso) => dayMark(data, iso).s || planned(iso);

// Начало и конец смены в минутах от полуночи дня, к которому она относится
export function interval(kind, times) {
  if (kind !== 'day' && kind !== 'night') return null;
  const [a, b] = (times || SHIFT_TIMES[kind]).map(toMin);
  // начало ночной смены до полудня — это уже следующие сутки
  const start = kind === 'night' && a < 720 ? a + DAY_MIN : a;
  let end = b;
  while (end <= start) end += DAY_MIN;
  return [start, end];
}

const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));

// Разложить смену по календарным суткам
export function pieces(iso, span) {
  if (!span) return [];
  const out = [];
  for (let k = Math.floor(span[0] / DAY_MIN); k * DAY_MIN < span[1]; k++) {
    const a = Math.max(span[0] - k * DAY_MIN, 0), b = Math.min(span[1] - k * DAY_MIN, DAY_MIN);
    if (b <= a) continue;
    const date = addDays(iso, k);
    out.push({
      date,
      H: (b - a) / 60,
      N: (overlap(a, b, 0, 360) + overlap(a, b, 1320, 1440)) / 60,
      P: holidayName(date) ? (b - a) / 60 : 0,
    });
  }
  return out;
}

export function shiftHours(data, iso) {
  return pieces(iso, interval(kindOf(data, iso), dayMark(data, iso).a))
    .reduce((s, p) => ({ H: s.H + p.H, N: s.N + p.N, P: s.P + p.P }), { H: 0, N: 0, P: 0 });
}

// Отрезок смены, начатой в день iso, или null
export const spanOf = (data, iso) => interval(kindOf(data, iso), dayMark(data, iso).a);

// Сколько часов месяца ym уже отработано к минуте min дня iso
export function hoursDone(data, ym, iso, min) {
  const first = dayNumber(`${ym}-01`), now = dayNumber(iso);
  const last = Math.min(now, first + monthDays(ym).length - 1);
  const monthEnd = first + monthDays(ym).length;
  let done = 0;
  for (let n = first - 2; n <= last; n++) {
    const span = spanOf(data, fromDayNumber(n));
    if (!span) continue;
    const to = Math.min((now - n) * DAY_MIN + min, (monthEnd - n) * DAY_MIN);
    done += overlap(span[0], span[1], (first - n) * DAY_MIN, to);
  }
  return done / 60;
}

export function rateOn(settings, iso) {
  let best = null;
  for (const r of settings.rates) if (r.from <= iso && (!best || r.from > best.from)) best = r;
  return best ? best.rate : null;
}

export const calendarNorm = (ym) =>
  monthDays(ym).filter((d) => weekday(d) < 5 && !holidayName(d)).length * 8;

// Отработанные часы месяца и часы смен, пропущенных из-за больничного и отпуска.
// Захватываем два предыдущих дня: их смена может закончиться в этом месяце.
function collect(data, ym) {
  const worked = [];
  let missed = 0;
  const first = dayNumber(`${ym}-01`), last = first + monthDays(ym).length;
  for (let n = first - 2; n < last; n++) {
    const iso = fromDayNumber(n);
    const kind = kindOf(data, iso);
    if (kind === 'sick' || kind === 'vac') {
      for (const p of pieces(iso, interval(planned(iso)))) if (ymOf(p.date) === ym) missed += p.H;
    } else {
      for (const p of pieces(iso, interval(kind, dayMark(data, iso).a))) if (ymOf(p.date) === ym) worked.push(p);
    }
  }
  return { worked, missed };
}

// Номер дня непрерывного больничного (1, 2, 3…), в том числе начатого в прошлом месяце
export function sickIndex(data, iso) {
  let n = 0;
  while (kindOf(data, iso) === 'sick') { n++; iso = addDays(iso, -1); }
  return n;
}

export const quarterMonths = (ym) => {
  const first = addMonths(ym, -((Number(ym.slice(5)) - 1) % 3));
  return [first, addMonths(first, 1), addMonths(first, 2)];
};

export function quarter(data, ym) {
  const months = quarterMonths(ym);
  let hours = 0, norm = 0, missed = 0;
  for (const m of months) {
    const c = collect(data, m);
    hours += c.worked.reduce((s, p) => s + p.H, 0);
    missed += c.missed;
    norm += data.months[m]?.norm ?? calendarNorm(m);
  }
  return { months, last: months[2], hours, norm, missed, OT: Math.max(0, hours - (norm - missed)) };
}

// Деньги из готовых часов. Строки округляются до цента, как в расчётном листе.
export function money({ base, night, holiday, bonusPct = 0, overtime = 0, vacation = 0, sick = 0 }, s) {
  const r = {
    base: cents(base), night: cents(night), holiday: cents(holiday),
    bonus: cents(base * bonusPct / 100), overtime: cents(overtime),
    vacation: cents(vacation), sick: cents(sick),
  };
  r.gross = cents(r.base + r.night + r.holiday + r.bonus + r.overtime + r.vacation + r.sick);
  const contrib = r.gross - r.sick;
  r.pension = cents(contrib * s.pensionPct / 100);
  r.unemp = cents(contrib * s.unempPct / 100);
  r.tax = cents(Math.max(0, r.gross - r.pension - r.unemp - s.taxFree) * s.taxPct / 100);
  r.net = cents(r.gross - r.pension - r.unemp - r.tax);
  return r;
}

export function computeMonth(data, ym) {
  const s = data.settings;
  const own = data.months[ym] || {};
  const { worked } = collect(data, ym);
  const t = { H: 0, N: 0, P: 0 };
  let base = 0, night = 0, holiday = 0, noRate = false;
  const rates = new Set();
  for (const p of worked) {
    const rate = rateOn(s, p.date);
    if (rate === null) noRate = true; else rates.add(rate);
    t.H += p.H; t.N += p.N; t.P += p.P;
    base += p.H * (rate || 0);
    night += p.N * (rate || 0) * (s.nightK - 1);
    holiday += p.P * (rate || 0);
  }
  const q = quarter(data, ym);
  const isQuarterEnd = q.last === ym;
  const days = monthDays(ym);
  const otRate = rateOn(s, days[days.length - 1]);
  const overtime = isQuarterEnd && s.payOT ? q.OT * (otRate || 0) * 0.5 : 0;

  const sick = { unpaid: 0, employer: 0, fund: 0 };
  let vacDays = 0;
  for (const d of days) {
    const k = kindOf(data, d);
    if (k === 'vac') vacDays++;
    if (k === 'sick') {
      const i = sickIndex(data, d);
      if (i <= 3) sick.unpaid++; else if (i <= 8) sick.employer++; else sick.fund++;
    }
  }
  const bonusPct = own.bonus ?? s.bonusPct;
  const m = money({
    base, night, holiday, bonusPct, overtime,
    vacation: vacDays * s.vacDay, sick: sick.employer * s.sickDay,
  }, s);
  const job2 = own.job2 ?? s.job2;
  return {
    ym, ...t, ...m, rates: [...rates], noRate, bonusPct, otRate, quarter: q, isQuarterEnd,
    vacDays, sickDays: sick, fund: cents(sick.fund * s.sickDay),
    job2, total: cents(m.net + job2),
  };
}

// Тот же месяц «по графику без изменений»: без отметок дней, но с теми же настройками
export function withoutMarks(data) {
  const months = {};
  for (const [k, m] of Object.entries(data.months)) months[k] = { ...m, days: {} };
  return { ...data, months };
}
