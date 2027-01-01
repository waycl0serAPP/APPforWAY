// Ставки и суммы в тестах выдуманные
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dayNumber, fromDayNumber, isDate, monthDays, today, weekday } from '../js/dates.js';
import { easter, holidayName } from '../js/holidays.js';
import { planned } from '../js/rotation.js';
import * as P from '../js/payroll.js';

const S = { ...P.DEFAULT_SETTINGS, nightK: 1.5, bonusPct: 5, rates: [{ from: '2026-01-01', rate: 20 }] };
const mk = (marks = {}, s = {}) => {
  const months = {};
  for (const [iso, v] of Object.entries(marks)) {
    (months[iso.slice(0, 7)] ??= { days: {} }).days[iso.slice(8)] = v;
  }
  return { settings: { ...S, ...s }, months };
};

test('даты', () => {
  for (let n = dayNumber('1999-12-01'); n < dayNumber('2101-01-01'); n++) {
    const iso = fromDayNumber(n);
    assert.equal(dayNumber(iso), n);
    assert.equal(iso, new Date(n * 864e5).toISOString().slice(0, 10));
  }
  assert.equal(addDays('2027-03-27', 2), '2027-03-29');
  assert.equal(weekday('2027-02-01'), 0);
  assert.equal(isDate('2027-02-29'), false);
  assert.equal(today(new Date('2027-01-01T22:30:00Z')), '2027-01-02');
  assert.equal(today(new Date('2027-07-01T21:30:00Z')), '2027-07-02');
});

test('праздники', () => {
  assert.deepEqual([2024, 2025, 2026, 2027, 2028].map(easter),
    ['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2028-04-16']);
  assert.equal(holidayName('2027-03-26'), 'Страстная пятница');
  assert.equal(holidayName('2027-05-16'), 'Троица');
  assert.equal(holidayName('2027-03-29'), null);
});

test('ротация', () => {
  const list = (ym, k) => monthDays(ym).filter((d) => planned(d) === k).map((d) => +d.slice(8));
  const want = {
    '2027-01': [[2, 3, 11, 12, 20, 21, 29, 30, 31], [6, 7, 15, 16, 17, 25, 26]],
    '2027-02': [[8, 9, 17, 18, 26, 27, 28], [3, 4, 12, 13, 14, 22, 23]],
    '2027-03': [[8, 9, 17, 18, 26, 27, 28], [3, 4, 12, 13, 14, 22, 23, 31]],
    '2027-04': [[5, 6, 14, 15, 23, 24, 25], [1, 9, 10, 11, 19, 20, 28, 29]],
  };
  for (const [ym, [d, n]] of Object.entries(want)) {
    assert.deepEqual(list(ym, 'day'), d);
    assert.deepEqual(list(ym, 'night'), n);
  }
});

test('часы месяцев', () => {
  const want = { '2027-01': [192, 56, 0], '2027-02': [168, 56, 7], '2027-03': [173, 58, 24], '2027-04': [187, 70, 0], '2026-07': [173, 58, 0] };
  for (const [ym, hnp] of Object.entries(want)) {
    const r = P.computeMonth(mk(), ym);
    assert.deepEqual([r.H, r.N, r.P], hnp, ym);
  }
  assert.equal(P.quarter(mk(), '2027-02').OT, 45);
});

test('разбор смены по времени', () => {
  const sum = (kind, a) => P.pieces('2027-03-10', P.interval(kind, a)).map((p) => [p.date.slice(8), p.H, p.N]);
  assert.deepEqual(sum('night'), [['10', 5, 2], ['11', 7, 6]]);
  assert.deepEqual(sum('day'), [['10', 12, 0]]);
  assert.deepEqual(sum('day', ['05:00', '23:00']), [['10', 18, 2]]);
  assert.deepEqual(sum('night', ['00:30', '07:00']), [['11', 6.5, 5.5]]); // пришёл после полуночи
});

test('деньги', () => {
  const r = P.computeMonth(mk(), '2027-02');
  assert.equal(r.base, 3360);
  assert.equal(r.night, 560);
  assert.equal(r.holiday, 140);
  assert.equal(r.bonus, 168);
  assert.equal(r.gross, 4228);
  assert.equal(r.pension, 84.56);
  assert.equal(r.unemp, 67.65);
  assert.equal(r.tax, 742.67);
  assert.equal(r.net, 3333.12);
  assert.equal(P.computeMonth(mk(), '2027-03').overtime, 450);
  assert.equal(P.computeMonth(mk({}, { payOT: false }), '2027-03').overtime, 0);
  assert.equal(P.computeMonth(mk({}, { rates: [] }), '2027-03').noRate, true);
});

test('новая ставка действует с полуночи, в том числе внутри ночной смены', () => {
  const r = P.computeMonth(mk({}, { rates: [{ from: '2026-01-01', rate: 20 }, { from: '2027-02-04', rate: 30 }] }), '2027-02');
  assert.equal(r.base, 5 * 20 + 163 * 30);
});

test('больничный: дни 1–3, 4–8, с 9-го; через границу месяца', () => {
  const marks = {};
  for (let i = 0; i < 12; i++) marks[addDays('2027-01-26', i)] = { s: 'sick' };
  const d = mk(marks, { sickDay: 10 });
  const jan = P.computeMonth(d, '2027-01'), feb = P.computeMonth(d, '2027-02');
  assert.deepEqual(jan.sickDays, { unpaid: 3, employer: 3, fund: 0 });
  assert.deepEqual(feb.sickDays, { unpaid: 0, employer: 2, fund: 4 });
  assert.equal(feb.fund, 40);
  assert.equal(feb.sick, 20);
  assert.equal(feb.pension, P.cents((feb.gross - 20) * 0.02));
  // пропущены ночь 26.01, дни 29–31.01, ночи 3 и 4.02
  const q = P.quarter(d, '2027-01');
  assert.equal(q.missed, 72);
  assert.equal(q.hours, 533 - 72);
  assert.equal(q.OT, 45);
});

test('отпуск уменьшает норму, пропуск — нет', () => {
  const vac = mk({ '2027-02-08': { s: 'vac' } }, { vacDay: 100 });
  const skip = mk({ '2027-02-08': { s: 'skip' } });
  assert.equal(P.quarter(vac, '2027-03').OT, 45);
  assert.equal(P.quarter(skip, '2027-03').OT, 33);
  assert.equal(P.computeMonth(vac, '2027-02').vacation, 100);
  assert.equal(P.computeMonth(P.withoutMarks(vac), '2027-02').gross, 4228);
});

test('пропущенная ночная в конце квартала делит часы нормы в полночь', () => {
  const d = mk({ '2027-03-31': { s: 'vac' } });
  assert.equal(P.quarter(d, '2027-03').missed, 5);
  assert.equal(P.quarter(d, '2027-04').missed, 7);
});

test('отработано к текущей минуте', () => {
  assert.equal(P.hoursDone(mk(), '2027-02', '2027-02-03', 20 * 60), 1);
  assert.equal(P.hoursDone(mk(), '2027-02', '2027-02-04', 3 * 60), 8);
  assert.equal(P.hoursDone(mk(), '2027-02', '2027-01-20', 0), 0);
  for (const ym of ['2027-02', '2027-03', '2027-04']) assert.equal(P.hoursDone(mk(), ym, '2027-06-01', 0), P.computeMonth(mk(), ym).H);
});
