import test from 'node:test';
import assert from 'node:assert/strict';
import { baseFor, guess, savingPlan, savingsTotal, summary, frequent } from '../js/expenses.js';
import { checkMonth } from '../js/storage.js';
const e = (t, c, g, id = t + c) => ({ id, d: '01', t, c, g });

test('категория по словам и по прошлому выбору', () => {
  assert.equal(guess('Купил кофе'), 'cafe');
  assert.equal(guess('Интернет'), 'net');
  assert.equal(guess('что-то'), 'other');
  assert.equal(guess(' КОФЕ', [e('кофе', 1, 'fun')]), 'fun');
});
test('словарь', () => {
  const want = {
    food: ['торт', 'Тортик на день рождения', 'молоко и хлеб', 'Rimi', 'сыр', 'вода'],
    cafe: ['кофе', 'обед в кафе', 'Wolt', 'бар'],
    home: ['аренда квартиры', 'Аренда', 'коммуналка', 'за квартиру'],
    net: ['интернет', 'подписка Spotify'], smoke: ['пачка сигарет', 'сигареты'],
    sport: ['спортзал', 'абонемент в зал'], health: ['психолог', 'аптека'], care: ['стрижка', 'шампунь'],
    move: ['такси домой', 'бензин', 'Bolt'], study: ['урок вождения'], fun: ['кино', 'билет на концерт'],
    clothes: ['кроссовки', 'наушники'], save: ['отложил'], other: ['абракадабра', 'барабан', ''],
  };
  for (const [g, list] of Object.entries(want)) for (const t of list) assert.equal(guess(t), g, t);
});
test('учится на исправлениях, но «Другое» не запоминает', () => {
  assert.equal(guess('торт', [e('торт', 1, 'fun')]), 'fun');
  assert.equal(guess('торт', [e('торт', 1, 'other')]), 'food');
  assert.equal(guess('Хренотень новая', [e('хренотень', 1, 'home')]), 'home');
});
test('итоги: накопления отдельно от трат', () => {
  const s = summary([e('Кофе', 310, 'cafe'), e('кофе', 290, 'cafe'), e('Сыр', 10, 'food'), e('Копилка', 5000, 'save')]);
  assert.deepEqual([s.spent, s.saved], [610, 5000]);
  assert.deepEqual(s.groups.map((g) => [g.g, g.c]), [['cafe', 600], ['food', 10]]);
  assert.deepEqual(s.groups[0].items, [{ t: 'Кофе', c: 600, n: 2 }]);
  assert.equal(frequent([e('Сыр', 1, 'food'), e('Кофе', 2, 'cafe'), e('кофе', 3, 'cafe')])[0].c, 2);
});
test('проверка трат при импорте', () => {
  assert.ok(checkMonth({ exp: [e('Кофе', 310, 'cafe')] }, '2027-02'));
  for (const bad of [e('К', 1.5, 'cafe'), e('К', -1, 'cafe'), { ...e('К', 1, 'cafe'), d: '30' }, e('К', 1, 'нет')]) {
    assert.throws(() => checkMonth({ exp: [bad] }, '2027-02'));
  }
});
test('сбережения: сумма и план', () => {
  const months = { a: { exp: [e('Отложил', 10050, 'save'), e('Сыр', 300, 'food')] }, b: {} };
  const base = baseFor(1000, months);
  assert.equal(base, 899.5);
  assert.equal(savingsTotal(base, months), 1000);
  months.b.exp = [e('Отложил', 5000, 'save')];
  assert.equal(savingsTotal(base, months), 1050);
  assert.deepEqual(savingPlan(2000, 45, 30000), { goal: 900, left: 600, living: 1100 });
  assert.equal(savingPlan(2000, 10, 30000).left, 0);
});
